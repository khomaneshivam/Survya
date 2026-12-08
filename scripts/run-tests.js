#!/usr/bin/env node
/**
 * Portable Test Runner for SARVYA
 * Sets offline-safe test environment defaults before discovery and executes
 * node --test --test-concurrency=1 across Windows, macOS, Linux, and GitHub Actions.
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const currentFilename = fileURLToPath(import.meta.url);
const currentDirname = path.dirname(currentFilename);

const rootDir = path.resolve(currentDirname, "..");
const testsDir = path.join(rootDir, "tests");

const cliTargets = process.argv.slice(2).filter(Boolean);
const testFiles = cliTargets.length > 0
  ? cliTargets
  : fs
      .readdirSync(testsDir)
      .filter((name) => name.endsWith(".test.js"))
      .sort()
      .map((name) => path.join("tests", name));

if (testFiles.length === 0) {
  console.error("No test files found in tests/*.test.js");
  process.exit(1);
}

const env = {
  ...process.env,
  NODE_ENV: "test",
  DISABLE_SCHEDULER: process.env.DISABLE_SCHEDULER || "true",
  META_API_URL: process.env.META_API_URL || "http://127.0.0.1:9"
};

const result = spawnSync(
  process.execPath,
  ["--test", "--test-concurrency=1", ...testFiles],
  {
    cwd: rootDir,
    env,
    stdio: "inherit"
  }
);

if (result.error) {
  console.error("Failed to execute test runner:", result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 1);
