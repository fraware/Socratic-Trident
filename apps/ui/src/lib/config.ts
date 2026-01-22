/**
 * Socratic Trident Configuration
 * Centralized environment configuration for portability
 */

// ============================================
// API Configuration
// ============================================

/**
 * Base URL for the Trident API server
 * @default "http://localhost:4000"
 */
export const TRIDENT_API_BASE_URL: string =
  import.meta.env.VITE_TRIDENT_API_BASE_URL || "http://localhost:4000";

/**
 * Base URL for the Trident Ledger/Transparency server (optional)
 * Used for verifying receipts against a public transparency log
 * @default "http://localhost:4001"
 */
export const TRIDENT_LEDGER_BASE_URL: string =
  import.meta.env.VITE_TRIDENT_LEDGER_BASE_URL || "http://localhost:4001";

/**
 * Optional auth token for authenticated API requests
 * When present, sent as Authorization: Bearer <token>
 */
export const TRIDENT_AUTH_TOKEN: string | undefined =
  import.meta.env.VITE_TRIDENT_AUTH_TOKEN || undefined;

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
 * Enable debug panel in UI (defaults to true in development)
 */
export const ENABLE_DEBUG_PANEL: boolean =
  import.meta.env.VITE_ENABLE_DEBUG_PANEL === "true" ||
  import.meta.env.DEV === true;

/**
 * Enable local caching of debate results
 */
export const ENABLE_LOCAL_CACHE: boolean =
  import.meta.env.VITE_ENABLE_LOCAL_CACHE !== "false";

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
 * Override with VITE_ENABLE_FULL_VERIFIER=true|false
 */
export const ENABLE_FULL_VERIFIER: boolean =
  import.meta.env.VITE_ENABLE_FULL_VERIFIER === "true" ||
  (import.meta.env.PROD && import.meta.env.VITE_ENABLE_FULL_VERIFIER !== "false");

/**
 * Public key for verifying publisher signatures
 * Required when ENABLE_FULL_VERIFIER is true
 * Can be set via VITE_VERIFIER_PUBLIC_KEY environment variable
 */
export const VERIFIER_PUBLIC_KEY: string | undefined =
  import.meta.env.VITE_VERIFIER_PUBLIC_KEY || undefined;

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
 * @default 24 hours
 */
export const CACHE_TTL_MS: number =
  parseInt(import.meta.env.VITE_CACHE_TTL_MS || "", 10) || 24 * 60 * 60 * 1000;

// ============================================
// Request Configuration
// ============================================

/**
 * API request timeout in milliseconds
 * @default 30 seconds
 */
export const REQUEST_TIMEOUT_MS: number =
  parseInt(import.meta.env.VITE_REQUEST_TIMEOUT_MS || "", 10) || 30000;

// ============================================
// Helpers
// ============================================

/**
 * Get just the host portion of the API base URL (for display)
 */
export function getApiHost(): string {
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
 * Parse schema version to extract prefix and major version
 * Handles: "rb.2.0", "receipt.1.5", "2024.06.15"
 */
function parseSchemaVersion(version: string | null): { prefix: string | null; major: string | null } {
  if (!version) return { prefix: null, major: null };

  // Try prefixed format: "rb.v1", "receipt.v1"
  const prefixMatch = version.match(/^([a-z]+)\.(\d+)/i);
  if (prefixMatch) {
    return { prefix: prefixMatch[1].toLowerCase(), major: prefixMatch[2] };
  }

  // Try date format: "2024.06.15" -> major is year
  const dateMatch = version.match(/^(\d{4})\./);
  if (dateMatch) {
    return { prefix: "date", major: dateMatch[1] };
  }

  return { prefix: null, major: null };
}

/**
 * Assess API/schema version compatibility
 * 
 * Rules:
 * - API major version mismatch → block
 * - Schema prefix major mismatch (rb., receipt.) → block
 * - Minor/patch differences → warn
 * - Missing headers → warn (permissive for backwards compat)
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
  const schemaInfo = parseSchemaVersion(schemasVersion);

  if (!schemasVersion) {
    reasons.push("Schema version header (X-Schemas-Version) not provided");
    suggestedActions.push("Contact backend team to ensure version headers are sent");
    if (level === "ok") level = "warn";
  } else if (schemaInfo.prefix && schemaInfo.major) {
    const expectedMajor = UI_EXPECTED_VERSIONS.schemas[schemaInfo.prefix as keyof typeof UI_EXPECTED_VERSIONS.schemas];

    if (expectedMajor && schemaInfo.major !== expectedMajor) {
      reasons.push(`Schema major version mismatch for "${schemaInfo.prefix}": received v${schemaInfo.major}, expected v${expectedMajor}`);
      suggestedActions.push(`Update UI schemas to ${schemaInfo.prefix}.${schemaInfo.major}.x or use compatible backend`);
      level = "block";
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
