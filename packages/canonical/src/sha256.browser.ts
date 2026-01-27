/**
 * Browser-compatible SHA-256 implementation using Web Crypto API.
 * This is a drop-in replacement for the Node.js version.
 */

/**
 * Compute SHA-256 hash of input bytes, returning raw bytes (Uint8Array).
 */
export async function sha256Browser(
  bytes: Uint8Array | string
): Promise<Uint8Array> {
  let input: Uint8Array;
  if (typeof bytes === "string") {
    input = new TextEncoder().encode(bytes);
  } else {
    input = bytes;
  }

  const hashBuffer = await crypto.subtle.digest("SHA-256", input);
  return new Uint8Array(hashBuffer);
}

/**
 * Compute SHA-256 hash and return as hex string.
 */
export async function sha256HexBrowser(
  bytes: Uint8Array | string
): Promise<string> {
  const hash = await sha256Browser(bytes);
  return Array.from(hash)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Format hash as "sha256:hex" string.
 */
export function formatHash(hex: string): string {
  return `sha256:${hex}`;
}
