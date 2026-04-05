/**
 * Resolve Vite CLI for pnpm workspaces (hoisted / .pnpm layouts) and spawn it.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const uiRoot = dirname(dirname(fileURLToPath(import.meta.url)));

export function resolveViteJs() {
  try {
    const req = createRequire(join(uiRoot, "package.json"));
    const pkgJson = req.resolve("vite/package.json");
    const viteJs = join(dirname(pkgJson), "bin", "vite.js");
    if (existsSync(viteJs)) {
      return viteJs;
    }
  } catch {
    // hoisted layout missing or incomplete
  }
  const direct = join(uiRoot, "node_modules", "vite", "bin", "vite.js");
  return existsSync(direct) ? direct : null;
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @param {string[]} [extraArgs]
 */
export function spawnVite(env, extraArgs = []) {
  const viteJs = resolveViteJs();
  const isWin = process.platform === "win32";
  if (viteJs) {
    return spawn(process.execPath, [viteJs, ...extraArgs], {
      cwd: uiRoot,
      stdio: "inherit",
      env
    });
  }
  return spawn(isWin ? "pnpm.cmd" : "pnpm", ["exec", "vite", ...extraArgs], {
    cwd: uiRoot,
    stdio: "inherit",
    env,
    shell: isWin
  });
}
