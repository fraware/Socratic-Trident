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
    // In dev/test, allow localhost origins (align with API: Vite default + alternate ports)
    const viteLocalhost = [5173, 5174, 5175, 5176, 5177, 5178, 5179, 5180].map(
      (p) => `http://localhost:${p}`
    );
    const viteLoopback = [5173, 5174, 5175, 5176, 5177, 5178, 5179, 5180].map(
      (p) => `http://127.0.0.1:${p}`
    );
    const devOrigins = [
      "http://localhost:8080",
      "http://localhost:8081",
      "http://localhost:8082",
      "http://localhost:3000",
      ...viteLocalhost,
      "http://127.0.0.1:8080",
      "http://127.0.0.1:8081",
      "http://127.0.0.1:8082",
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

export { NODE_ENV, isDev, isTest, isProd };

export interface TrustPolicy {
  max_sth_age_minutes: number;
  max_gap_hours: number;
  spike_threshold_per_hour: number;
}

function readPositiveInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function getTrustPolicy(): TrustPolicy {
  return {
    max_sth_age_minutes: readPositiveInt("TRUST_MAX_STH_AGE_MINUTES", 30),
    max_gap_hours: readPositiveInt("TRUST_MAX_GAP_HOURS", 24),
    spike_threshold_per_hour: readPositiveInt("TRUST_SPIKE_THRESHOLD_PER_HOUR", 8),
  };
}
