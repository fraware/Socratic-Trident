/**
 * Web app configuration.
 * Uses Next.js environment variables (NEXT_PUBLIC_ prefix for client-side).
 */

/**
 * Get API base URL from environment.
 */
export function getApiBaseUrl(): string {
  // In Next.js, NEXT_PUBLIC_ variables are available on both client and server
  // Server-side can also use non-prefixed variables
  if (typeof window !== "undefined") {
    // Client-side: use NEXT_PUBLIC_ variable
    return process.env.NEXT_PUBLIC_TRIDENT_API_BASE_URL || "http://localhost:4000";
  }
  // Server-side: fallback to TRIDENT_API_BASE_URL or default
  return process.env.TRIDENT_API_BASE_URL || process.env.NEXT_PUBLIC_TRIDENT_API_BASE_URL || "http://localhost:4000";
}

/**
 * Get Ledger base URL from environment.
 */
export function getLedgerBaseUrl(): string {
  // In Next.js, NEXT_PUBLIC_ variables are available on both client and server
  // Server-side can also use non-prefixed variables
  if (typeof window !== "undefined") {
    // Client-side: use NEXT_PUBLIC_ variable
    return process.env.NEXT_PUBLIC_TRIDENT_LEDGER_BASE_URL || "http://localhost:4001";
  }
  // Server-side: fallback to TRIDENT_LEDGER_BASE_URL or default
  return process.env.TRIDENT_LEDGER_BASE_URL || process.env.NEXT_PUBLIC_TRIDENT_LEDGER_BASE_URL || "http://localhost:4001";
}

/**
 * API client configuration.
 */
export const apiConfig = {
  baseURL: getApiBaseUrl(),
  timeout: 30000, // 30 seconds
  headers: {
    "Content-Type": "application/json"
  }
};

/**
 * Ledger client configuration.
 */
export const ledgerConfig = {
  baseURL: getLedgerBaseUrl(),
  timeout: 30000, // 30 seconds
  headers: {
    "Content-Type": "application/json"
  }
};
