import { defineConfig, devices } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

/**
 * Playwright E2E Configuration for Socratic Trident
 * 
 * Two projects:
 * 1. mock: CI-safe, MSW enabled, deterministic (default)
 * 2. real: Opt-in, requires API+ledger running, integration tests
 * 
 * Usage:
 *   pnpm test:e2e              # Runs mock project (default)
 *   pnpm test:e2e:mock         # Explicitly run mock project
 *   pnpm test:e2e:real         # Run real project (requires backend)
 */

const apiBaseUrl = process.env.VITE_TRIDENT_API_BASE_URL || "http://localhost:4000";

// Build web server configuration based on mode
function getWebServerConfig(mockMode: boolean) {
  const env: Record<string, string> = {};

  if (mockMode) {
    // Mock mode: enable MSW
    env.VITE_TRIDENT_MOCK_API = "true";
  } else {
    // Real API mode: disable MSW, use configured API URL
    env.VITE_TRIDENT_MOCK_API = "false";
    env.VITE_TRIDENT_API_BASE_URL = apiBaseUrl;

    // Include auth token if provided
    if (process.env.VITE_TRIDENT_AUTH_TOKEN) {
      env.VITE_TRIDENT_AUTH_TOKEN = process.env.VITE_TRIDENT_AUTH_TOKEN;
    }
  }

  // Get the directory where this config file is located (apps/ui)
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = dirname(__filename);

  // Build environment object with explicit PORT override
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
  
  // Reporters: HTML for local, list for CI, plus artifacts
  reporter: process.env.CI
    ? [
        ["list"],
        ["html", { outputFolder: "playwright-report" }],
        ["junit", { outputFile: "playwright-report/junit.xml" }],
      ]
    : [["html", { outputFolder: "playwright-report" }]],

  // Global timeout
  timeout: 30000,

  use: {
    baseURL: "http://localhost:8081",
    trace: process.env.CI ? "on-first-retry" : "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    actionTimeout: 30000,
    navigationTimeout: 30000,
  },

  projects: [
    // Mock project: CI-safe, deterministic, MSW enabled
    {
      name: "mock",
      testMatch: /.*\.spec\.ts$/,
      use: {
        ...devices["Desktop Chrome"],
      },
      webServer: {
        ...getWebServerConfig(true),
        url: "http://localhost:8081",
        reuseExistingServer: !process.env.CI,
        timeout: 120 * 1000,
        stdout: "pipe",
        stderr: "pipe",
      },
    },
    // Real project: Opt-in, requires backend, MSW disabled
    {
      name: "real",
      testMatch: /.*\.spec\.ts$/,
      use: {
        ...devices["Desktop Chrome"],
      },
      timeout: 60000, // Longer timeout for real API calls
      webServer: {
        ...getWebServerConfig(false),
        url: "http://localhost:8081",
        reuseExistingServer: !process.env.CI,
        timeout: 180 * 1000, // Longer timeout for backend startup
        stdout: "pipe",
        stderr: "pipe",
      },
      // Set environment variable so test-utils can detect real API mode
      env: {
        E2E_REAL_API: "true",
      },
    },
  ],
});
