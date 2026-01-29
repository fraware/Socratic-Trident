/**
 * Environment configuration and validation.
 */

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
      "TAVILY_API_KEY"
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
    const devOrigins = [
      "http://localhost:8080", // Canonical UI port
      "http://localhost:8081", // Common fallback port
      "http://localhost:8082", // Common fallback port
      "http://localhost:3000", // Next.js web port
      "http://localhost:5173", // Vite default port
      "http://127.0.0.1:8080",
      "http://127.0.0.1:8081",
      "http://127.0.0.1:8082",
      "http://127.0.0.1:3000",
      "http://127.0.0.1:5173"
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
    // eslint-disable-next-line no-console
    console.log("Configuration:");
    // eslint-disable-next-line no-console
    console.log(`  NODE_ENV: ${NODE_ENV}`);
    // eslint-disable-next-line no-console
    console.log(`  API Base URL: ${getApiBaseUrl()}`);
    // eslint-disable-next-line no-console
    console.log(`  Ledger Base URL: ${getLedgerBaseUrl()}`);
    // eslint-disable-next-line no-console
    console.log(`  Allowed Origins: ${getAllowedOrigins().join(", ")}`);
    // eslint-disable-next-line no-console
    console.log(`  USE_DEBATE_ENGINE: ${process.env.USE_DEBATE_ENGINE || "false"}`);
    // eslint-disable-next-line no-console
    console.log(`  USE_REAL_MODELS: ${process.env.USE_REAL_MODELS || "false"}`);
    // eslint-disable-next-line no-console
    console.log(`  MODEL_PROVIDER: ${process.env.MODEL_PROVIDER || "stub"}`);
    // eslint-disable-next-line no-console
    console.log(`  MODEL_NAME: ${process.env.MODEL_NAME || "stub-model"}`);
    // eslint-disable-next-line no-console
    console.log(`  OPENAI_API_KEY: ${process.env.OPENAI_API_KEY ? "***SET***" : "NOT SET"}`);
    // eslint-disable-next-line no-console
    console.log(`  ANTHROPIC_API_KEY: ${process.env.ANTHROPIC_API_KEY ? "***SET***" : "NOT SET"}`);
  }
}

export { NODE_ENV, isDev, isTest, isProd };
