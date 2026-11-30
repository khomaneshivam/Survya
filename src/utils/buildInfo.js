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
  let pkgMtime = null;
  try {
    const pkgPath = path.join(__dirname, "../../package.json");
    const pkgContent = fs.readFileSync(pkgPath, "utf8");
    const pkg = JSON.parse(pkgContent);
    if (pkg.version) pkgVersion = pkg.version;
    const stat = fs.statSync(pkgPath);
    pkgMtime = stat.mtime.toISOString();
  } catch (_) {}

  // 1. Determine Commit SHA
  let commitSha = process.env.BUILD_COMMIT_SHA || process.env.COMMIT_SHA || process.env.GITHUB_SHA || null;
  if (!commitSha) {
    try {
      const gitHeadPath = path.join(__dirname, "../../.git/HEAD");
      if (fs.existsSync(gitHeadPath)) {
        const headContent = fs.readFileSync(gitHeadPath, "utf8").trim();
        if (headContent.startsWith("ref: ")) {
          const refRelative = headContent.slice(5).trim();
          const refPath = path.join(__dirname, "../../.git", refRelative);
          if (fs.existsSync(refPath)) {
            commitSha = fs.readFileSync(refPath, "utf8").trim();
          }
        } else if (headContent.length >= 7) {
          commitSha = headContent;
        }
      }
    } catch (_) {}
  }
  commitSha = commitSha || "unknown";

  // 2. Determine Static Build Time
  const builtAt = process.env.BUILD_TIME || pkgMtime || "unknown";
  const buildEnv = process.env.NODE_ENV || "development";
  const nodeVersion = process.version;

  cachedBuildInfo = {
    name: "SURVYA",
    version: pkgVersion,
    commitSha: commitSha !== "unknown" ? commitSha.slice(0, 7) : "unknown",
    fullCommitSha: commitSha,
    environment: buildEnv,
    nodeVersion,
    platform: process.platform,
    arch: process.arch,
    builtAt
  };

  return cachedBuildInfo;
}

module.exports = { getBuildInfo };
