/**
 * src/utils/buildInfo.js
 * Standardized build information & diagnostic metadata
 */
const fs = require('fs');
const path = require('path');

let cachedBuildInfo = null;

function getBuildInfo() {
  if (cachedBuildInfo) return cachedBuildInfo;

  let pkgVersion = "1.0.0";
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "../../package.json"), "utf8"));
    if (pkg.version) pkgVersion = pkg.version;
  } catch (_) {}

  const commitSha = process.env.COMMIT_SHA || process.env.GITHUB_SHA || "95d84f1bb2ec4c3f7b02bd8679bbfed880cafd1c";
  const buildEnv = process.env.NODE_ENV || "development";
  const nodeVersion = process.version;

  cachedBuildInfo = {
    name: "SURVYA",
    version: pkgVersion,
    commitSha: commitSha.slice(0, 7),
    fullCommitSha: commitSha,
    environment: buildEnv,
    nodeVersion,
    platform: process.platform,
    arch: process.arch,
    builtAt: new Date().toISOString()
  };

  return cachedBuildInfo;
}

module.exports = { getBuildInfo };
