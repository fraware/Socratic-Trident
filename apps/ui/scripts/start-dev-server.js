#!/usr/bin/env node
/**
 * Dev server starter script for Playwright E2E tests
 * This script ensures vite starts correctly with the right environment variables
 */

import { spawn } from "child_process";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const uiDir = join(__dirname, "..");

// Spawn vite process using pnpm exec
// Use shell on Windows to ensure pnpm is found in PATH
const isWindows = process.platform === "win32";
const vite = spawn("pnpm", ["exec", "vite"], {
  cwd: uiDir,
  env: process.env,
  stdio: "inherit", // Pass through stdout/stderr so Playwright can detect server readiness
  shell: isWindows,
});

vite.on("error", (error) => {
  console.error("Failed to start vite:", error);
  process.exit(1);
});

vite.on("exit", (code) => {
  process.exit(code || 0);
});

// Handle process termination signals
process.on("SIGTERM", () => {
  vite.kill("SIGTERM");
});

process.on("SIGINT", () => {
  vite.kill("SIGINT");
});
