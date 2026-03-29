/**
 * Socratic Trident Configuration
 * Centralized environment configuration for portability
 * 
 * Supports both build-time (Vite env) and runtime (config.json) configuration.
 * Runtime config takes precedence, allowing same build artifact for multiple environments.
 */

import { getRuntimeConfig } from "./runtime-config";

// ============================================
// Configuration Helpers
// ============================================

/**
 * Get config value with priority: runtime > build-time > default
 */
function getConfigValue<T>(
  runtimeKey: keyof ReturnType<typeof getRuntimeConfig>,
  envKey: string,
  defaultValue: T
): T {
  const runtimeConfig = getRuntimeConfig();
  const runtimeValue = runtimeConfig[runtimeKey];
  
  if (runtimeValue !== undefined && runtimeValue !== null) {
    return runtimeValue as T;
  }
  
  const envValue = import.meta.env[envKey];
  if (envValue !== undefined && envValue !== null && envValue !== "") {
    return envValue as T;
  }
  
  return defaultValue;
}

/**
 * Get boolean config value
 */
function getBooleanConfig(
  runtimeKey: keyof ReturnType<typeof getRuntimeConfig>,
  envKey: string,
  defaultValue: boolean
): boolean {
  const runtimeValue = getConfigValue(runtimeKey, envKey, undefined);
  if (typeof runtimeValue === "boolean") {
    return runtimeValue;
  }
  if (typeof runtimeValue === "string") {
    return runtimeValue === "true";
  }
  const envValue = import.meta.env[envKey];
  if (envValue === "true" || envValue === "false") {
    return envValue === "true";
  }
  return defaultValue;
}

/**
 * Get number config value
 */
function getNumberConfig(
  runtimeKey: keyof ReturnType<typeof getRuntimeConfig>,
  envKey: string,
  defaultValue: number
): number {
  const runtimeValue = getConfigValue(runtimeKey, envKey, undefined);
  if (typeof runtimeValue === "number") {
    return runtimeValue;
  }
  if (typeof runtimeValue === "string") {
    const parsed = parseInt(runtimeValue, 10);
    if (!isNaN(parsed)) {
      return parsed;
    }
  }
  const envValue = import.meta.env[envKey];
  if (envValue) {
    const parsed = parseInt(envValue, 10);
    if (!isNaN(parsed)) {
      return parsed;
    }
  }
  return defaultValue;
}

// ============================================
// API Configuration
// ============================================

/**
 * Base URL for the Trident API server
 * 
 * Priority: runtime config > VITE_TRIDENT_API_BASE_URL > default
 * 
 * In Vite dev (`import.meta.env.DEV`), the default is **""** (same-origin) so requests
 * hit `/v1/...` on the Vite dev server and are proxied to the API (see `vite.config.ts`).
 * Set `VITE_TRIDENT_API_BASE_URL=http://localhost:4000` if you prefer direct cross-origin calls.
 * 
 * @default "" in dev, "http://localhost:4000" in production builds
 */
export const TRIDENT_API_BASE_URL: string = getConfigValue(
  "apiBaseUrl",
  "VITE_TRIDENT_API_BASE_URL",
  import.meta.env.DEV ? "" : "http://localhost:4000"
);

/**
 * Base URL for the Trident Ledger/Transparency server (optional)
 * Used for verifying receipts against a public transparency log
 * 
 * Priority: runtime config > VITE_TRIDENT_LEDGER_BASE_URL > default
 * @default "http://localhost:4001"
 */
export const TRIDENT_LEDGER_BASE_URL: string = getConfigValue(
  "ledgerBaseUrl",
  "VITE_TRIDENT_LEDGER_BASE_URL",
  "http://localhost:4001"
);

/**
 * Optional auth token for authenticated API requests
 * When present, sent as Authorization: Bearer <token>
 * 
 * Priority: runtime config > VITE_TRIDENT_AUTH_TOKEN > undefined
 * 
 * Security: Runtime config allows tokens to be provided without rebuilding.
 * Never commit tokens to version control.
 */
export const TRIDENT_AUTH_TOKEN: string | undefined = getConfigValue(
  "authToken",
  "VITE_TRIDENT_AUTH_TOKEN",
  undefined
);

// ============================================
// Version Compatibility
// ============================================

/**
 * Expected API and schema versions for compatibility checking
 * 
 * To bump these versions:
 * 1. Update the version strings below
 * 2. Test against the new API version
 * 3. Update MIGRATION.md if breaking changes require code updates
 * 
 * Version format:
 * - API: semver (e.g., "1.2.0")
 * - Schemas: date-based (e.g., "2024.06.15") or prefixed (e.g., "rb.v1", "receipt.v1")
 */
export const UI_EXPECTED_VERSIONS = {
  /** Expected major API version (e.g., "1" for v1.x.x) */
  apiMajor: "1",

  /** Expected schema major versions by prefix */
  schemas: {
    /** ResponseBundle schema major version */
    "rb": "1",
    /** Receipt schema major version */
    "receipt": "1",
  },

  /** Full expected strings for display */
  display: {
    api: "1.x.x",
    schemas: "rb.v1 / receipt.v1",
  },
} as const;

// ============================================
// Feature Flags
// ============================================

/**
 * Enable mock API mode for offline development and E2E tests
 * When enabled, MSW intercepts all API requests with deterministic responses
 */
export const ENABLE_MOCK_API: boolean =
  import.meta.env.VITE_TRIDENT_MOCK_API === "true";

/**
 * Enable debug panel in UI
 * 
 * Production: Requires explicit enableDebugPanel=true in runtime config or VITE_ENABLE_DEBUG_PANEL=true
 * Development: Enabled by default, can be disabled with enableDebugPanel=false or VITE_ENABLE_DEBUG_PANEL=false
 * 
 * Security: Debug panel is disabled by default in production builds to prevent
 * accidental exposure of internal state, request IDs, and API details.
 */
export const ENABLE_DEBUG_PANEL: boolean = import.meta.env.PROD
  ? getBooleanConfig("enableDebugPanel", "VITE_ENABLE_DEBUG_PANEL", false)
  : getBooleanConfig("enableDebugPanel", "VITE_ENABLE_DEBUG_PANEL", true);

/**
 * Enable local caching of debate results
 * 
 * Priority: runtime config > VITE_ENABLE_LOCAL_CACHE > default (true)
 */
export const ENABLE_LOCAL_CACHE: boolean = getBooleanConfig(
  "enableLocalCache",
  "VITE_ENABLE_LOCAL_CACHE",
  true
);

/**
 * Enable full receipt verification using @trident/verifier
 * 
 * When enabled:
 * - Publisher signature verification
 * - STH signature verification  
 * - Merkle inclusion proof verification
 * - Consistency proof verification (if present)
 * 
 * When disabled (fallback mode):
 * - Only bundle hash recomputation
 * - Structural integrity checks
 * 
 * Default: true in production, false in development (for easier testing)
 * Priority: runtime config > VITE_ENABLE_FULL_VERIFIER > default
 */
export const ENABLE_FULL_VERIFIER: boolean = getBooleanConfig(
  "enableFullVerifier",
  "VITE_ENABLE_FULL_VERIFIER",
  import.meta.env.PROD
);

/**
 * Public key for verifying publisher signatures
 * Required when ENABLE_FULL_VERIFIER is true
 * 
 * Priority: runtime config > VITE_VERIFIER_PUBLIC_KEY > undefined
 */
export const VERIFIER_PUBLIC_KEY: string | undefined = getConfigValue(
  "verifierPublicKey",
  "VITE_VERIFIER_PUBLIC_KEY",
  undefined
);

/**
 * Get the verifier public key (helper for runtime access)
 */
export function getVerifierPublicKey(): string | undefined {
  return VERIFIER_PUBLIC_KEY;
}

// ============================================
// Cache Configuration
// ============================================

/**
 * TTL for cached debate results in milliseconds
 * 
 * Priority: runtime config > VITE_CACHE_TTL_MS > default (24 hours)
 */
export const CACHE_TTL_MS: number = getNumberConfig(
  "cacheTtlMs",
  "VITE_CACHE_TTL_MS",
  24 * 60 * 60 * 1000
);

// ============================================
// Request Configuration
// ============================================

/**
 * API request timeout in milliseconds
 *
 * Priority: runtime config > VITE_REQUEST_TIMEOUT_MS > default (20 seconds)
 */
export const REQUEST_TIMEOUT_MS: number = getNumberConfig(
  "requestTimeoutMs",
  "VITE_REQUEST_TIMEOUT_MS",
  20000
);

/**
 * Timeout for inquiry question generation requests.
 * Inquiry can invoke real-model generation and often needs more than generic request timeout.
 * Prime + slow models (e.g. GPT-5) may exceed several minutes; keep client budget >= API INQUIRY_BUDGET_MS.
 * Priority: runtime config > VITE_INQUIRY_TIMEOUT_MS > default (8 minutes).
 */
export const INQUIRY_TIMEOUT_MS: number = Math.max(
  REQUEST_TIMEOUT_MS,
  getNumberConfig("inquiryTimeoutMs", "VITE_INQUIRY_TIMEOUT_MS", 480000)
);

/** Floor for debate/run: below this the client often aborts before the API finishes (Prime budget + fallbacks + synthesis). */
const DEBATE_RUN_MIN_MS = 900000;

/**
 * Timeout for debate/run requests.
 * Backend Prime debates can exceed 13m wall time (two stances, json fallbacks, repair, synthesis, ledger);
 * client budget must stay above that or the UI aborts while the API is still working (httpStatus 0 / NETWORK_TIMEOUT).
 * Clamped to at least DEBATE_RUN_MIN_MS and INQUIRY_TIMEOUT_MS so stale runtime configs (e.g. 300000) still work.
 * Priority: runtime config > VITE_DEBATE_RUN_TIMEOUT_MS > default (16 minutes).
 */
export const DEBATE_RUN_TIMEOUT_MS: number = Math.max(
  DEBATE_RUN_MIN_MS,
  INQUIRY_TIMEOUT_MS,
  getNumberConfig("debateRunTimeoutMs", "VITE_DEBATE_RUN_TIMEOUT_MS", 960000)
);

// ============================================
// Helpers
// ============================================

/**
 * Get the base path for routing (from runtime config or Vite base)
 * 
 * Used for React Router basename configuration
 */
export function getBasePath(): string {
  const runtimeConfig = getRuntimeConfig();
  if (runtimeConfig.basePath) {
    return runtimeConfig.basePath;
  }
  // Use Vite's BASE_URL (set via --base flag or base config)
  return import.meta.env.BASE_URL || "/";
}

/**
 * Get just the host portion of the API base URL (for display)
 */
export function getApiHost(): string {
  if (!TRIDENT_API_BASE_URL || TRIDENT_API_BASE_URL.trim() === "") {
    return typeof window !== "undefined" ? window.location.host : "localhost";
  }
  try {
    return new URL(TRIDENT_API_BASE_URL).host;
  } catch {
    return TRIDENT_API_BASE_URL;
  }
}

/**
 * Get just the host portion of the Ledger base URL (for display)
 */
export function getLedgerHost(): string {
  try {
    return new URL(TRIDENT_LEDGER_BASE_URL).host;
  } catch {
    return TRIDENT_LEDGER_BASE_URL;
  }
}

// ============================================
// Version Compatibility Assessment
// ============================================

export type CompatibilityLevel = "ok" | "warn" | "block";

export interface CompatibilityResult {
  level: CompatibilityLevel;
  reasons: string[];
  suggestedActions: string[];
  details: {
    apiVersion: { received: string | null; expected: string };
    schemasVersion: { received: string | null; expected: string };
  };
}

interface VersionInput {
  apiVersion: string | null;
  schemasVersion: string | null;
}

/**
 * Parse a semver-like version string to extract major version
 * Handles: "1.2.0", "v1.2.0", "1"
 */
function parseMajorVersion(version: string | null): string | null {
  if (!version) return null;
  const cleaned = version.replace(/^v/i, "");
  const match = cleaned.match(/^(\d+)/);
  return match ? match[1] : null;
}

/**
 * Parse schema version to extract prefix, major, and minor version
 * Handles: "rb.v1", "rb.v1.1", "receipt.v1", "rb.2.0", "receipt.1.5", "2024.06.15"
 * Also handles comma-separated values: "rb.v1,receipt.v1"
 */
function parseSchemaVersion(version: string | null): { prefix: string | null; major: string | null; minor: string | null } {
  if (!version) return { prefix: null, major: null, minor: null };

  // Handle comma-separated values (e.g., "rb.v1,receipt.v1")
  // For compatibility checking, we check each schema separately
  // This function returns the first schema's info for single-value checks
  const firstSchema = version.split(",")[0]?.trim() || version;

  // Try prefixed format with "v" and optional minor: "rb.v1", "rb.v1.1", "receipt.v1.2"
  const vPrefixMatch = firstSchema.match(/^([a-z]+)\.v(\d+)(?:\.(\d+))?/i);
  if (vPrefixMatch) {
    return { 
      prefix: vPrefixMatch[1].toLowerCase(), 
      major: vPrefixMatch[2],
      minor: vPrefixMatch[3] || null
    };
  }

  // Try prefixed format without "v": "rb.2.0", "receipt.1.5"
  const prefixMatch = firstSchema.match(/^([a-z]+)\.(\d+)(?:\.(\d+))?/i);
  if (prefixMatch) {
    return { 
      prefix: prefixMatch[1].toLowerCase(), 
      major: prefixMatch[2],
      minor: prefixMatch[3] || null
    };
  }

  // Try date format: "2024.06.15" -> major is year
  const dateMatch = firstSchema.match(/^(\d{4})\./);
  if (dateMatch) {
    return { prefix: "date", major: dateMatch[1], minor: null };
  }

  return { prefix: null, major: null, minor: null };
}

/**
 * Assess API/schema version compatibility
 * 
 * Rules:
 * - API major version mismatch → block (breaking change)
 * - Schema major version mismatch (rb.v1 vs rb.v2) → block (breaking change)
 * - Schema minor version upgrade (rb.v1 vs rb.v1.1) → warn (additive, compatible)
 * - Schema minor version downgrade (rb.v1.1 vs rb.v1) → warn (backwards compatible)
 * - Missing headers → warn (permissive for backwards compat)
 * 
 * Schema versions are comma-separated: "rb.v1,receipt.v1" or "rb.v1.1,receipt.v1"
 * Each schema is checked independently against expected versions.
 * 
 * @param input - Version headers from API response
 * @returns Compatibility assessment with level, reasons, and actions
 */
export function assessCompatibility(input: VersionInput): CompatibilityResult {
  const reasons: string[] = [];
  const suggestedActions: string[] = [];
  let level: CompatibilityLevel = "ok";

  const { apiVersion, schemasVersion } = input;

  // --- API Version Check ---
  const receivedApiMajor = parseMajorVersion(apiVersion);
  const expectedApiMajor = UI_EXPECTED_VERSIONS.apiMajor;

  if (!apiVersion) {
    reasons.push("API version header (X-API-Version) not provided");
    suggestedActions.push("Contact backend team to ensure version headers are sent");
    if (level === "ok") level = "warn";
  } else if (receivedApiMajor !== expectedApiMajor) {
    reasons.push(`API major version mismatch: received v${receivedApiMajor}, expected v${expectedApiMajor}`);
    suggestedActions.push(`Update UI to support API v${receivedApiMajor} or use compatible backend`);
    level = "block";
  } else if (apiVersion !== `${expectedApiMajor}.0.0` && receivedApiMajor === expectedApiMajor) {
    // Same major, different minor/patch - this is fine, just informational
  }

  // --- Schema Version Check ---
  // Handle comma-separated schema versions (e.g., "rb.v1,receipt.v1" or "rb.v1.1,receipt.v1")
  if (!schemasVersion) {
    reasons.push("Schema version header (X-Schemas-Version) not provided");
    suggestedActions.push("Contact backend team to ensure version headers are sent");
    if (level === "ok") level = "warn";
  } else {
    // Parse comma-separated schema versions
    const schemaVersions = schemasVersion.split(",").map((s) => s.trim());
    const schemaMajorMismatches: string[] = [];
    const schemaMinorUpgrades: string[] = [];

    for (const schemaVersion of schemaVersions) {
      const schemaInfo = parseSchemaVersion(schemaVersion);
      
      if (schemaInfo.prefix && schemaInfo.major) {
        const expectedMajor = UI_EXPECTED_VERSIONS.schemas[schemaInfo.prefix as keyof typeof UI_EXPECTED_VERSIONS.schemas];

        if (expectedMajor) {
          // Major version mismatch → block
          if (schemaInfo.major !== expectedMajor) {
            schemaMajorMismatches.push(`${schemaInfo.prefix}.v${schemaInfo.major} (expected ${schemaInfo.prefix}.v${expectedMajor})`);
          } 
          // Same major, different minor → warn (additive upgrade)
          else if (schemaInfo.minor && schemaInfo.minor !== "0") {
            // Receiving minor version upgrade (e.g., UI expects v1, receives v1.1)
            // This is compatible but worth noting
            schemaMinorUpgrades.push(`${schemaInfo.prefix}.v${schemaInfo.major}.${schemaInfo.minor} (UI expects ${schemaInfo.prefix}.v${schemaInfo.major})`);
          }
        }
      }
    }

    // Major version mismatches → block
    if (schemaMajorMismatches.length > 0) {
      reasons.push(`Schema major version mismatch: ${schemaMajorMismatches.join(", ")}`);
      suggestedActions.push(`Update UI schemas to match backend versions or use compatible backend`);
      level = "block";
    }
    // Minor version upgrades → warn (not block)
    else if (schemaMinorUpgrades.length > 0) {
      reasons.push(`Schema minor version upgrade detected: ${schemaMinorUpgrades.join(", ")}. This is compatible but may include new optional fields.`);
      suggestedActions.push("Consider updating UI to support new optional fields for full feature access");
      if (level === "ok") level = "warn";
    }
  }

  return {
    level,
    reasons,
    suggestedActions,
    details: {
      apiVersion: {
        received: apiVersion,
        expected: UI_EXPECTED_VERSIONS.display.api,
      },
      schemasVersion: {
        received: schemasVersion,
        expected: UI_EXPECTED_VERSIONS.display.schemas,
      },
    },
  };
}
