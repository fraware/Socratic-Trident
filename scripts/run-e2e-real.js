#!/usr/bin/env node

/**
 * Script to run real E2E tests with docker-compose infrastructure
 * 
 * This script:
 * 1. Starts docker-compose.e2e.yml services (postgres, ledger, api)
 * 2. Waits for services to be healthy
 * 3. Runs Playwright real project tests
 * 4. Cleans up docker-compose services
 * 
 * Usage:
 *   pnpm e2e:real
 */

import { execSync } from "child_process";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { existsSync } from "fs";
import http from "http";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, "..");
const composeFile = join(rootDir, "docker-compose.e2e.yml");

function log(message) {
  console.log(`[e2e:real] ${message}`);
}

function exec(command, options = {}) {
  log(`Running: ${command}`);
  try {
    execSync(command, {
      stdio: "inherit",
      cwd: rootDir,
      ...options,
    });
  } catch (error) {
    log(`Command failed: ${command}`);
    throw error;
  }
}

function checkDocker() {
  try {
    execSync("docker --version", { stdio: "pipe" });
    // Try docker compose (v2) first, then docker-compose (v1)
    try {
      execSync("docker compose version", { stdio: "pipe" });
      return "docker compose";
    } catch {
      execSync("docker-compose --version", { stdio: "pipe" });
      return "docker-compose";
    }
  } catch {
    throw new Error("Docker must be installed and available in PATH");
  }
}

function waitForService(url, name, maxAttempts = 60) {
  return new Promise((resolve, reject) => {
    log(`Waiting for ${name} to be ready at ${url}...`);
    
    let attempts = 0;
    const urlObj = new URL(url);
    const startTime = Date.now();
    const timeout = maxAttempts * 2000; // Total timeout in ms
    
    function check() {
      attempts++;
      const elapsed = Date.now() - startTime;
      
      // Check overall timeout
      if (elapsed > timeout) {
        reject(new Error(`${name} did not become ready within ${timeout / 1000} seconds`));
        return;
      }
      
      const req = http.get(
        {
          hostname: urlObj.hostname,
          port: urlObj.port,
          path: urlObj.pathname,
          timeout: 3000, // Increased timeout per request
        },
        (res) => {
          let data = "";
          res.on("data", (chunk) => {
            data += chunk;
          });
          res.on("end", () => {
            // More robust health check - accept 200 with "ok" or "status":"ok"
            const isHealthy = res.statusCode === 200 && 
              (data.includes("ok") || 
               data.includes('"status":"ok"') || 
               data.includes('"status": "ok"') ||
               JSON.parse(data).status === "ok");
            
            if (isHealthy) {
              log(`${name} is ready! (${attempts} attempts, ${Math.round(elapsed / 1000)}s)`);
              resolve();
            } else if (attempts < maxAttempts && elapsed < timeout) {
              process.stdout.write(".");
              setTimeout(check, 2000);
            } else {
              reject(new Error(`${name} returned status ${res.statusCode} with body: ${data.substring(0, 200)}`));
            }
          });
        }
      );
      
      req.on("error", (err) => {
        if (attempts < maxAttempts && elapsed < timeout) {
          process.stdout.write(".");
          setTimeout(check, 2000);
        } else {
          reject(new Error(`${name} connection failed: ${err.message}`));
        }
      });
      
      req.on("timeout", () => {
        req.destroy();
        if (attempts < maxAttempts && elapsed < timeout) {
          process.stdout.write(".");
          setTimeout(check, 2000);
        } else {
          reject(new Error(`${name} request timeout after ${timeout / 1000} seconds`));
        }
      });
    }
    
    check();
  });
}

async function main() {
  const startTime = Date.now();
  log("Starting real E2E test infrastructure...");
  
  // Check prerequisites
  if (!existsSync(composeFile)) {
    throw new Error(`docker-compose.e2e.yml not found at ${composeFile}`);
  }
  
  const dockerComposeCmd = checkDocker();
  
  // Check if services are already running
  try {
    const status = execSync(`${dockerComposeCmd} -f docker-compose.e2e.yml ps --services --filter "status=running"`, {
      encoding: "utf-8",
      stdio: "pipe",
      cwd: rootDir,
    });
    if (status.trim()) {
      log(`Warning: Some services are already running: ${status.trim()}`);
      log("Stopping existing services...");
      execSync(`${dockerComposeCmd} -f docker-compose.e2e.yml down`, {
        stdio: "inherit",
        cwd: rootDir,
      });
    }
  } catch {
    // Ignore errors - services might not be running
  }
  
  try {
    // Start services with retry logic
    log("Starting docker-compose services...");
    let started = false;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        exec(`${dockerComposeCmd} -f docker-compose.e2e.yml up -d`, { stdio: "pipe" });
        started = true;
        break;
      } catch (error) {
        if (attempt === 3) throw error;
        log(`Start attempt ${attempt} failed, retrying...`);
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
    
    if (!started) {
      throw new Error("Failed to start docker-compose services after 3 attempts");
    }
    
    // Wait for services to be healthy with increased timeout
    log("Waiting for services to be ready...");
    await Promise.all([
      waitForService("http://localhost:4001/health", "Ledger", 60),
      waitForService("http://localhost:4000/health", "API", 90), // API takes longer (DB migrations)
    ]);
    
    log("All services are ready!");
    console.log("");
    
    // Run E2E tests
    log("Running Playwright real project tests...");
    exec("pnpm --filter @trident/ui test:e2e:real", {
      env: {
        ...process.env,
        E2E_MODE: "real",
        E2E_REAL_API: "true",
        VITE_TRIDENT_API_BASE_URL: "http://localhost:4000",
        VITE_TRIDENT_LEDGER_BASE_URL: "http://localhost:4001",
      },
    });
    
    const duration = Math.round((Date.now() - startTime) / 1000);
    log(`E2E tests completed successfully! (Total time: ${duration}s)`);
    
  } catch (error) {
    log(`Error: ${error.message}`);
    log("Stack trace:", error.stack);
    throw error;
  } finally {
    // Always cleanup
    log("Cleaning up docker-compose services...");
    try {
      execSync(`${dockerComposeCmd} -f docker-compose.e2e.yml down -v`, {
        stdio: "inherit",
        cwd: rootDir,
      });
      log("Cleanup completed");
    } catch (cleanupError) {
      log(`Warning: Failed to cleanup services: ${cleanupError.message}`);
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
