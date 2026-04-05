/* global console, process, setTimeout */
/**
 * Run `prisma generate` with Windows-friendly handling for EPERM on the query engine DLL.
 *
 * Usage:
 *   node ./scripts/prisma-generate.mjs           — one attempt (build / db:generate)
 *   node ./scripts/prisma-generate.mjs --postinstall — clear cache, generate, retry once after delay
 */
import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const schemaPath = join(pkgRoot, "prisma", "schema.prisma");
const isPostinstall = process.argv.includes("--postinstall");

function findRepoRoot(startDir) {
  let dir = startDir;
  for (let i = 0; i < 20; i++) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  return join(startDir, "..", "..");
}

function clearHoistedPrismaCache(repoRoot) {
  const dotPrisma = join(repoRoot, "node_modules", ".prisma");
  if (!existsSync(dotPrisma)) {
    return;
  }
  try {
    rmSync(dotPrisma, {
      recursive: true,
      force: true,
      maxRetries: 12,
      retryDelay: 250
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(
      "[@trident/db] Could not remove node_modules/.prisma (another process may hold query_engine-windows.dll.node). Close dev servers / turbo, then retry.\n",
      msg
    );
  }
}

function runPrismaGenerate() {
  return spawnSync(
    "npx",
    ["prisma", "generate", "--schema=./prisma/schema.prisma"],
    {
      cwd: pkgRoot,
      stdio: "inherit",
      shell: true,
      env: process.env
    }
  );
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

if (!existsSync(schemaPath)) {
  if (isPostinstall) {
    console.log(
      "Skipping Prisma generation (schema not found, will be generated during build)"
    );
  }
  process.exit(isPostinstall ? 0 : 1);
}

const repoRoot = findRepoRoot(pkgRoot);

if (process.platform === "win32") {
  clearHoistedPrismaCache(repoRoot);
}

let result = runPrismaGenerate();

if ((result.status ?? 1) !== 0 && process.platform === "win32" && isPostinstall) {
  console.warn(
    "[@trident/db postinstall] prisma generate failed; waiting 2s, clearing .prisma cache, retrying once..."
  );
  await sleepMs(2000);
  clearHoistedPrismaCache(repoRoot);
  result = runPrismaGenerate();
}

if ((result.status ?? 1) !== 0) {
  console.error(
    "[@trident/db] prisma generate failed. On Windows: stop all Node processes using this repo, remove node_modules/.prisma, then run pnpm install or pnpm --filter @trident/db build."
  );
}

process.exit(result.status === null ? 1 : result.status);
