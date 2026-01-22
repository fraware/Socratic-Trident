import { defineConfig, devices } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

/**
 * Playwright E2E Configuration for Socratic Trident
 * 
 * Supports two modes:
 * 1. Mock Mode (default): Uses MSW for deterministic, offline testing
 * 2. Real API Mode: Tests against a live backend for integration validation
 * 
 * To run against real API (PowerShell):
 *   $env:E2E_REAL_API="true"; $env:VITE_TRIDENT_API_BASE_URL="http://localhost:4000"; pnpm test:e2e
 * 
 * To run against real API (Bash/Unix):
 *   E2E_REAL_API=true VITE_TRIDENT_API_BASE_URL=http://localhost:4000 pnpm test:e2e
 * 
 * CI always uses mock mode for deterministic results.
 */

const isRealApiMode = process.env.E2E_REAL_API === "true" && !process.env.CI;
const apiBaseUrl = process.env.VITE_TRIDENT_API_BASE_URL || "http://localhost:4000";

// Build web server configuration based on mode
function getWebServerConfig() {
  const env: Record<string, string> = {};

  if (isRealApiMode) {
    // Real API mode: disable MSW, use configured API URL
    env.VITE_TRIDENT_MOCK_API = "false";
    env.VITE_TRIDENT_API_BASE_URL = apiBaseUrl;

    // Include auth token if provided
    if (process.env.VITE_TRIDENT_AUTH_TOKEN) {
      env.VITE_TRIDENT_AUTH_TOKEN = process.env.VITE_TRIDENT_AUTH_TOKEN;
    }
  } else {
    // Mock mode (default): enable MSW
    env.VITE_TRIDENT_MOCK_API = "true";
  }

  // Get the directory where this config file is located (apps/ui)
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = dirname(__filename);

  // Build environment object with explicit PORT override
  // We set PORT last to ensure it's always 8081 for E2E tests
  const serverEnv: Record<string, string> = {
    ...process.env, // Get system vars like PATH
    ...env, // Add our VITE_* vars
    NODE_ENV: "development",
    PORT: "8081", // Explicitly set PORT last to override any existing value
  };

  // Use a Node.js script to start vite - this is more reliable than
  // trying to execute pnpm directly, especially on Windows
  const scriptPath = join(__dirname, "scripts", "start-dev-server.js");

  return {
    command: "node",
    args: [scriptPath],
    env: serverEnv,
    cwd: __dirname,
  };
}

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false, // Run tests sequentially to avoid port conflicts
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : 1, // Use 1 worker to avoid conflicts
  reporter: "html",

  // Longer timeout for real API mode
  timeout: isRealApiMode ? 60000 : 30000,

  // Global setup to verify server is ready
  globalSetup: undefined, // We rely on webServer to start the server

  use: {
    baseURL: "http://localhost:8081",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    // Wait for network to be idle before considering page loaded
    actionTimeout: 30000,
    navigationTimeout: 30000,
    // Capture console errors for debugging
    video: "retain-on-failure",
  },

  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],

  webServer: {
    ...getWebServerConfig(),
    url: "http://localhost:8081",
    reuseExistingServer: !process.env.CI,
    timeout: isRealApiMode ? 180 * 1000 : 120 * 1000,
    stdout: "pipe",
    stderr: "pipe",
    // Playwright will wait for the server to respond with 200 at the url before starting tests
    // This ensures the dev server is fully ready
  },
});
