/**
 * Ledger environment configuration.
 */

const NODE_ENV = process.env.NODE_ENV || "development";
const isDev = NODE_ENV === "development";
const isTest = NODE_ENV === "test";
const isProd = NODE_ENV === "production";

/**
 * Get allowed CORS origins for ledger.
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

export { NODE_ENV, isDev, isTest, isProd };
