#!/usr/bin/env node
/**
 * Cross-platform deployment script for Socratic Trident UI
 * 
 * Usage:
 *   node scripts/deploy.js staging
 *   node scripts/deploy.js production
 * 
 * Works on Windows, Linux, and Mac
 */

import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const environment = process.argv[2] || "staging";

if (environment !== "staging" && environment !== "production") {
  console.error("Error: Environment must be 'staging' or 'production'");
  process.exit(1);
}

console.log(`\nBuilding UI for ${environment}...\n`);

try {
  // Build only the UI package (independent of other packages)
  console.log("Building @trident/ui independently...");
  execSync("pnpm --filter @trident/ui build", {
    stdio: "inherit",
    cwd: path.resolve(__dirname, "../.."),
  });
} catch (error) {
  console.error("\nBuild failed!");
  process.exit(1);
}

// Handle config file
const configFile = path.join(__dirname, "..", `config.${environment}.json`);
const distConfigPath = path.join(__dirname, "..", "dist", "config.json");
const exampleConfigPath = path.join(__dirname, "..", "dist", "config.json.example");

if (fs.existsSync(configFile)) {
  console.log(`\nUsing environment-specific config: config.${environment}.json`);
  fs.copyFileSync(configFile, distConfigPath);
} else {
  console.log(`\nWarning: config.${environment}.json not found`);
  
  if (fs.existsSync(exampleConfigPath)) {
    console.log("Using config.json.example as template");
    fs.copyFileSync(exampleConfigPath, distConfigPath);
    console.log(`Please edit ${distConfigPath} with ${environment} values before deploying`);
  } else {
    console.error("Error: No config file found.");
    console.error(`Create config.${environment}.json or ensure config.json.example exists in dist/`);
    process.exit(1);
  }
}

console.log("\n✓ Build complete! Output in dist/");
console.log("\nNext steps:");
console.log(`1. Review ${distConfigPath}`);
console.log(`2. Deploy dist/ directory to ${environment}`);
console.log("3. Verify deployment at /health endpoint\n");
