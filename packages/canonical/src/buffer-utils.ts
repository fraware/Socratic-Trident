/**
 * Buffer utilities for cross-platform compatibility.
 * Provides Buffer-like API that works in both Node.js and browser.
 */

/**
 * Check if running in Node.js environment.
 */
export function isNode(): boolean {
  return typeof process !== "undefined" && process.versions?.node !== undefined;
}

/**
 * Convert Uint8Array to hex string (compatible with Buffer.toString("hex")).
 */
export function uint8ArrayToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Convert hex string to Uint8Array (compatible with Buffer.from(hex, "hex")).
 */
export function hexToUint8Array(hex: string): Uint8Array {
  const matches = hex.match(/.{1,2}/g);
  if (!matches) {
    throw new Error(`Invalid hex string: ${hex}`);
  }
  return new Uint8Array(matches.map((byte) => parseInt(byte, 16)));
}

/**
 * Concatenate multiple Uint8Arrays (compatible with Buffer.concat).
 */
export function concatUint8Arrays(arrays: Uint8Array[]): Uint8Array {
  const totalLength = arrays.reduce((sum, arr) => sum + arr.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const arr of arrays) {
    result.set(arr, offset);
    offset += arr.length;
  }
  return result;
}

/**
 * Create Uint8Array from string (compatible with Buffer.from(str, "utf8")).
 */
export function stringToUint8Array(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

/**
 * Convert Uint8Array to string (compatible with Buffer.toString("utf8")).
 */
export function uint8ArrayToString(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

/**
 * Convert Uint8Array to base64 (compatible with Buffer.toString("base64")).
 */
export async function uint8ArrayToBase64(bytes: Uint8Array): Promise<string> {
  if (isNode()) {
    // Use Buffer in Node.js for efficiency
    const { Buffer } = await import("buffer");
    return Buffer.from(bytes).toString("base64");
  }
  // Browser: use btoa
  const binary = Array.from(bytes)
    .map((byte) => String.fromCharCode(byte))
    .join("");
  return btoa(binary);
}

/**
 * Convert base64 to Uint8Array (compatible with Buffer.from(b64, "base64")).
 */
export async function base64ToUint8Array(b64: string): Promise<Uint8Array> {
  if (isNode()) {
    // Use Buffer in Node.js for efficiency
    const { Buffer } = await import("buffer");
    return new Uint8Array(Buffer.from(b64, "base64"));
  }
  // Browser: use atob
  const binary = atob(b64);
  return new Uint8Array(binary.length).map((_, i) => binary.charCodeAt(i));
}

/**
 * Get Buffer class (Node.js only, cached for performance).
 * Returns null in browser.
 */
let cachedBuffer: typeof import("buffer").Buffer | null = null;
export async function getBuffer(): Promise<typeof import("buffer").Buffer> {
  if (!isNode()) {
    throw new Error("Buffer is only available in Node.js");
  }
  if (!cachedBuffer) {
    const bufferModule = await import("buffer");
    cachedBuffer = bufferModule.Buffer;
  }
  return cachedBuffer;
}
