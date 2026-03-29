/**
 * Environment configuration and validation.
 */

import { DEFAULT_MODEL_PROVIDER, resolveDefaultModelName } from "@trident/model-providers";

const NODE_ENV = process.env.NODE_ENV || "development";
const isDev = NODE_ENV === "development";
const isTest = NODE_ENV === "test";
const isProd = NODE_ENV === "production";

/**
 * Validate that dev-only keys are not used in production.
 */
function validateDevKeys() {
  if (isProd) {
    const devKeys = [
      "OPENAI_API_KEY",
      "ANTHROPIC_API_KEY",
      "TAVILY_API_KEY",
      "PRIME_INTELLECT_API_KEY"
    ];

    for (const key of devKeys) {
      if (process.env[key] && process.env[key]?.startsWith("dev_")) {
        throw new Error(
          `Environment variable ${key} contains dev key but NODE_ENV=production. ` +
          "Dev keys are only allowed in development/test environments."
        );
      }
    }
  }

  if (process.env.MODEL_PROVIDER === "prime_intellect" && !process.env.PRIME_INTELLECT_API_KEY) {
    throw new Error("PRIME_INTELLECT_API_KEY is required when MODEL_PROVIDER=prime_intellect");
  }

  if (process.env.MODEL_PROVIDER === "anthropic" && !process.env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY is required when MODEL_PROVIDER=anthropic");
  }
}

/**
 * Get allowed CORS origins.
 */
export function getAllowedOrigins(): string[] {
  const allowedOriginsEnv = process.env.ALLOWED_ORIGINS;

  if (isDev || isTest) {
    // In dev/test, allow localhost origins
    // Canonical ports: UI (8080), Next.js web (3000), Vite default (5173)
    // Also include common fallback ports (8081, 8082, etc.) when default port is taken
    // Vite: default 5173; strictPort / E2E often use 5174–5180 when 5173 is taken
    const viteLocalhost = [5173, 5174, 5175, 5176, 5177, 5178, 5179, 5180].map(
      (p) => `http://localhost:${p}`
    );
    const viteLoopback = [5173, 5174, 5175, 5176, 5177, 5178, 5179, 5180].map(
      (p) => `http://127.0.0.1:${p}`
    );
    // Vite dev server (apps/ui) defaults to 8080 and tries 8081, 8082, … when busy (see vite.config.ts).
    const uiDevPorts = [8080, 8081, 8082, 8083, 8084, 8085, 8086, 8087, 8088, 8089, 8090];
    const uiLocalhost = uiDevPorts.map((p) => `http://localhost:${p}`);
    const uiLoopback = uiDevPorts.map((p) => `http://127.0.0.1:${p}`);
    const devOrigins = [
      ...uiLocalhost,
      "http://localhost:3000", // Next.js web port
      ...viteLocalhost,
      ...uiLoopback,
      "http://127.0.0.1:3000",
      ...viteLoopback
    ];

    if (allowedOriginsEnv) {
      return [...devOrigins, ...allowedOriginsEnv.split(",").map((s) => s.trim())];
    }

    return devOrigins;
  }

  // In production, require explicit configuration
  if (!allowedOriginsEnv) {
    throw new Error(
      "ALLOWED_ORIGINS environment variable is required in production. " +
      "Set it to a comma-separated list of allowed origins (no wildcards)."
    );
  }

  const origins = allowedOriginsEnv.split(",").map((s) => s.trim());

  // Reject wildcards in production (single-origin routing eliminates CORS complexity)
  for (const origin of origins) {
    if (origin.includes("*")) {
      throw new Error(
        `ALLOWED_ORIGINS contains wildcard "${origin}" but wildcards are not allowed in production. ` +
        "With single-origin routing, set ALLOWED_ORIGINS to exactly the UI origin (e.g., https://yourdomain.com or http://localhost)."
      );
    }
  }

  return origins;
}

/**
 * Get API base URL.
 */
export function getApiBaseUrl(): string {
  return process.env.TRIDENT_API_BASE_URL || "http://localhost:4000";
}

/**
 * Get Ledger base URL.
 */
export function getLedgerBaseUrl(): string {
  return process.env.TRIDENT_LEDGER_BASE_URL || "http://localhost:4001";
}

/**
 * Initialize and validate configuration.
 */
export function initConfig(): void {
  validateDevKeys();

  // Log configuration in dev mode
  if (isDev) {
     
    console.log("Configuration:");
     
    console.log(`  NODE_ENV: ${NODE_ENV}`);
     
    console.log(`  API Base URL: ${getApiBaseUrl()}`);
     
    console.log(`  Ledger Base URL: ${getLedgerBaseUrl()}`);
     
    console.log(`  Allowed Origins: ${getAllowedOrigins().join(", ")}`);
     
    console.log(`  USE_DEBATE_ENGINE: ${process.env.USE_DEBATE_ENGINE || "false"}`);
     
    console.log(`  USE_REAL_MODELS: ${process.env.USE_REAL_MODELS || "false"}`);
     
    console.log(`  MODEL_PROVIDER: ${process.env.MODEL_PROVIDER || DEFAULT_MODEL_PROVIDER}`);
     
    console.log(
      `  MODEL_NAME: ${process.env.MODEL_NAME || resolveDefaultModelName(process.env.MODEL_PROVIDER || DEFAULT_MODEL_PROVIDER)}`
    );
     
    console.log(`  OPENAI_API_KEY: ${process.env.OPENAI_API_KEY ? "***SET***" : "NOT SET"}`);
     
    console.log(`  ANTHROPIC_API_KEY: ${process.env.ANTHROPIC_API_KEY ? "***SET***" : "NOT SET"}`);
     
    console.log(`  PRIME_INTELLECT_API_KEY: ${process.env.PRIME_INTELLECT_API_KEY ? "***SET***" : "NOT SET"}`);
     
    console.log(
      `  PRIME_INTELLECT_MODEL: ${process.env.PRIME_INTELLECT_MODEL || "(see MODEL_NAME / defaults)"}`
    );
  }
}

export { NODE_ENV, isDev, isTest, isProd };
