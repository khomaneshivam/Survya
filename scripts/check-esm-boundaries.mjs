/**
 * Static ES6 Module & Modular Monolith Boundary Checker (`node scripts/check-esm-boundaries.mjs`)
 * Verifies:
 *  1. Zero CommonJS patterns (`require(...)`, `module.exports`, `exports.*`, `__dirname`, `__filename`) in `src/`, `server.js`, `worker.js`, `scripts/`.
 *  2. Zero relative imports missing explicit `.js` / `.mjs` / `.cjs` extensions.
 *  3. Zero deep cross-module relative imports bypassing `src/modules/<module>/index.js` or `src/shared/index.js`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const SCAN_DIRS = [
  path.join(ROOT, "src"),
  path.join(ROOT, "scripts"),
  path.join(ROOT, "tests")
];
const SCAN_ROOT_FILES = [
  path.join(ROOT, "server.js"),
  path.join(ROOT, "worker.js")
];

const IGNORE_DIRS = new Set(["node_modules", ".git", "dist", "data", "public"]);

function collectJsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectJsFiles(full, out);
    } else if (entry.isFile() && /\.(js|mjs)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const files = [...SCAN_ROOT_FILES.filter((f) => fs.existsSync(f))];
for (const d of SCAN_DIRS) collectJsFiles(d, files);

const errors = [];
const CJS_REGEX = /\brequire\s*\(|\bmodule\.exports\b|\b__dirname\b|\b__filename\b/;
const RELATIVE_IMPORT_REGEX = /^\s*(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?["'](\.[^"']+)["']/gm;

for (const file of files) {
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  // Ignore lines checking for require/CJS inside this static checker itself
  if (rel === "scripts/check-esm-boundaries.mjs") continue;

  const content = fs.readFileSync(file, "utf8");
  const lines = content.split(/\r?\n/);

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;
    if (CJS_REGEX.test(line)) {
      errors.push(`[CJS] ${rel}:${idx + 1} -> ${trimmed}`);
    }
  });

  let match;
  RELATIVE_IMPORT_REGEX.lastIndex = 0;
  while ((match = RELATIVE_IMPORT_REGEX.exec(content)) !== null) {
    const spec = match[1];
    if (!/\.(js|mjs|cjs|json)$/.test(spec)) {
      errors.push(`[EXT] ${rel} -> relative import missing extension: "${spec}"`);
    }

    // Strict module boundary checks for code under src/
    if (rel.startsWith("src/modules/") || rel.startsWith("src/routes/") || rel.startsWith("src/shared/")) {
      const targetRel = path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));
      if (rel.startsWith("src/shared/") && targetRel.startsWith("src/modules/")) {
        errors.push(`[BOUNDARY] ${rel} imports domain module ${targetRel}`);
      }
      if (rel.startsWith("src/modules/")) {
        const myMod = rel.split("/")[2];
        if (targetRel.startsWith("src/modules/")) {
          const targetMod = targetRel.split("/")[2];
          if (targetMod !== myMod && targetRel !== `src/modules/${targetMod}/index.js`) {
            errors.push(`[BOUNDARY] ${rel} deep-imports ${targetRel} (must use src/modules/${targetMod}/index.js)`);
          }
        } else if (targetRel.startsWith("src/shared/") && targetRel !== "src/shared/index.js") {
          errors.push(`[BOUNDARY] ${rel} deep-imports ${targetRel} (must use src/shared/index.js)`);
        }
      }
      if (rel === "src/routes/apiRoutes.js") {
        if (targetRel.startsWith("src/modules/")) {
          const targetMod = targetRel.split("/")[2];
          if (targetRel !== `src/modules/${targetMod}/index.js`) {
            errors.push(`[BOUNDARY] ${rel} deep-imports ${targetRel} (must use src/modules/${targetMod}/index.js)`);
          }
        } else if (targetRel.startsWith("src/shared/") && targetRel !== "src/shared/index.js") {
          errors.push(`[BOUNDARY] ${rel} deep-imports ${targetRel} (must use src/shared/index.js)`);
        }
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`❌ ESM & Modular Boundary check failed with ${errors.length} violation(s):\n`);
  for (const err of errors) console.error("  " + err);
  process.exit(1);
}

console.log(`✅ ESM & Modular Boundary check passed across ${files.length} file(s).`);
