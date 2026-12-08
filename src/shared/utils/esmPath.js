import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Absolute root directory of the backend repository (d:\whatsapp_bulk).
 */
export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

/**
 * Resolve __filename equivalent in ES modules.
 */
export function getFilename(importMetaUrl) {
  return fileURLToPath(importMetaUrl);
}

/**
 * Resolve __dirname equivalent in ES modules.
 */
export function getDirname(importMetaUrl) {
  return path.dirname(fileURLToPath(importMetaUrl));
}

/**
 * Resolve a path relative to the backend project root.
 */
export function resolveFromRoot(...segments) {
  return path.resolve(PROJECT_ROOT, ...segments);
}

/**
 * Read and parse a JSON file relative to the calling module cleanly without experimental import attributes.
 */
export function readJsonRelative(importMetaUrl, relativePath) {
  const baseDir = path.dirname(fileURLToPath(importMetaUrl));
  const target = path.resolve(baseDir, relativePath);
  const raw = fs.readFileSync(target, "utf8");
  return JSON.parse(raw);
}

