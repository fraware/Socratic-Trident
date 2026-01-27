/**
 * Unified SHA-256 implementation that works in both Node.js and browser.
 * Automatically detects environment and uses the appropriate API.
 */

import { isNode } from "./buffer-utils.js";

/**
 * Compute SHA-256 hash of input bytes, returning raw bytes (Uint8Array/Buffer).
 */
export async function sha256Unified(
  bytes: Uint8Array | Buffer | string
): Promise<Uint8Array | Buffer> {
  if (isNode()) {
    // Node.js: use crypto module
    const { createHash } = await import("node:crypto");
    const hash = createHash("sha256");
    if (typeof bytes === "string") {
      hash.update(bytes, "utf8");
    } else {
      hash.update(bytes);
    }
    return hash.digest();
  } else {
    // Browser: use Web Crypto API
    let input: Uint8Array;
    if (typeof bytes === "string") {
      input = new TextEncoder().encode(bytes);
    } else if (bytes instanceof Buffer) {
      input = new Uint8Array(bytes);
    } else {
      input = bytes;
    }

    const hashBuffer = await crypto.subtle.digest("SHA-256", input);
    return new Uint8Array(hashBuffer);
  }
}

/**
 * Compute SHA-256 hash and return as hex string.
 */
export async function sha256HexUnified(
  bytes: Uint8Array | Buffer | string
): Promise<string> {
  const hash = await sha256Unified(bytes);
  if (hash instanceof Buffer) {
    return hash.toString("hex");
  } else {
    return Array.from(hash)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
}

/**
 * Format hash as "sha256:hex" string.
 */
export function formatHash(hex: string): string {
  return `sha256:${hex}`;
}
