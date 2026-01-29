#!/usr/bin/env node

/**
 * Run `turbo run build` with environment variables loaded from the project root .env.
 * Use this when NODIST_PREFIX or other build-time env vars are not passed to Turbo
 * child processes (e.g. on Windows when running from Git Bash).
 *
 * Usage:
 *   pnpm run build:with-env
 *
 * Add to .env (project root) as needed:
 *   NODIST_PREFIX=C:/Program Files (x86)/Nodist
 */

const { readFileSync, existsSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const { join } = require("node:path");

const projectRoot = join(__dirname, "..");
const envPath = join(projectRoot, ".env");

if (existsSync(envPath)) {
  try {
    const envContent = readFileSync(envPath, "utf-8");
    const lines = envContent.split("\n");
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const match = trimmed.match(/^([^=]+)=(.*)$/);
      if (match) {
        const key = match[1].trim();
        let value = match[2].trim();
        if (
          (value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))
        ) {
          value = value.slice(1, -1);
        }
        if (!process.env[key]) {
          process.env[key] = value;
        }
      }
    }
  } catch (err) {
    console.warn("[build:with-env] Could not read .env:", err.message);
  }
}

const result = spawnSync("pnpm", ["exec", "turbo", "run", "build"], {
  cwd: projectRoot,
  stdio: "inherit",
  env: process.env,
  shell: true,
});

process.exit(result.status ?? 1);
