import { createHash } from "node:crypto";

/**
 * Compute SHA-256 hash of input bytes, returning raw bytes (Buffer/Uint8Array).
 */
export function sha256(bytes: Uint8Array | Buffer | string): Buffer {
  const hash = createHash("sha256");
  if (typeof bytes === "string") {
    hash.update(bytes, "utf8");
  } else {
    hash.update(bytes);
  }
  return hash.digest();
}

/**
 * Compute SHA-256 hash and return as hex string.
 */
export function sha256Hex(bytes: Uint8Array | Buffer | string): string {
  return sha256(bytes).toString("hex");
}

/**
 * Format hash as "sha256:hex" string.
 */
export function formatHash(hex: string): string {
  return `sha256:${hex}`;
}
