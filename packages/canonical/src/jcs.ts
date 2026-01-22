import { createRequire } from "module";

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const serialize = require("canonicalize") as (input: unknown) => string | undefined;

/**
 * RFC8785-style JSON Canonicalization (subset) used across the project.
 *
 * Requirements:
 * - Stable key ordering (sort keys)
 * - No whitespace
 * - UTF-8 encoding
 * - Normalize all strings to Unicode NFC
 * - Reject NUL (\u0000) in any string
 */
export function jcs(value: unknown): string {
  // First, recursively normalize strings to NFC and reject NUL
  const normalized = normalizeStrings(value);

  // Use canonicalize library for RFC8785-style canonicalization
  const out = serialize(normalized as any);
  if (typeof out !== "string") {
    throw new Error("JCS canonicalization failed: value is not JSON-serializable");
  }

  return out;
}

/**
 * Recursively normalize strings to NFC and reject NUL characters.
 */
function normalizeStrings(value: unknown): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === "string") {
    // Check for NUL characters
    if (value.includes("\u0000")) {
      throw new Error("JCS canonicalization failed: string contains NUL character (\\u0000)");
    }
    // Normalize to NFC
    return value.normalize("NFC");
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map(normalizeStrings);
  }

  if (typeof value === "object") {
    const normalized: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      normalized[key] = normalizeStrings(val);
    }
    return normalized;
  }

  return value;
}
