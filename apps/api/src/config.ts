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
    const devOrigins = [
      "http://localhost:8080", // Canonical UI port
      "http://localhost:3000", // Next.js web port
      "http://localhost:5173", // Vite default port
      "http://127.0.0.1:8080",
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
      "Set it to a comma-separated list of allowed origins."
    );
  }

  return allowedOriginsEnv.split(",").map((s) => s.trim());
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
  }
}

export { NODE_ENV, isDev, isTest, isProd };
