/**
 * If @trident/debate-engine dist is missing or older than src, run tsc.
 * The API resolves the package via package.json "main" -> dist (not TS source).
 */
import { execSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const engineRoot = join(root, "packages", "debate-engine");
const srcDir = join(engineRoot, "src");
const distIndex = join(engineRoot, "dist", "index.js");

function newestMtime(dir, exts) {
  let max = 0;
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, name.name);
    if (name.isDirectory()) {
      max = Math.max(max, newestMtime(p, exts));
    } else if (exts.some((e) => name.name.endsWith(e))) {
      max = Math.max(max, statSync(p).mtimeMs);
    }
  }
  return max;
}

const srcMtime = newestMtime(srcDir, [".ts"]);
const distMtime = existsSync(distIndex) ? statSync(distIndex).mtimeMs : 0;

if (!distMtime || srcMtime > distMtime) {
  console.log("[ensure-debate-engine-dist] Rebuilding @trident/debate-engine (dist stale or missing)…");
  execSync("pnpm --filter @trident/debate-engine run build", {
    cwd: root,
    stdio: "inherit"
  });
}
