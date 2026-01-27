import nacl from "tweetnacl";

// Use Buffer directly like merkle.ts - it's a Node.js global
// TypeScript knows about it from @types/node
// No import needed to avoid tsx transpilation issues

/**
 * Convert bytes to base64url string (browser-compatible).
 * Synchronous for Node.js compatibility.
 */
function toBase64Url(bytes: Uint8Array): string {
  // Buffer is a Node.js global - same pattern as merkle.ts
  const b64 = Buffer.from(bytes).toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * Convert base64url string to bytes (browser-compatible).
 * Synchronous for Node.js compatibility.
 */
function fromBase64Url(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + pad;
  // Buffer is a Node.js global - same pattern as merkle.ts
  return new Uint8Array(Buffer.from(b64, "base64"));
}

export interface Ed25519KeyPair {
  publicKeyB64u: string;
  secretKeyB64u: string;
}

export function ed25519GenerateKeyPair(): Ed25519KeyPair {
  const kp = nacl.sign.keyPair();
  return {
    publicKeyB64u: toBase64Url(kp.publicKey),
    secretKeyB64u: toBase64Url(kp.secretKey)
  };
}

export function ed25519Sign(message: Uint8Array, secretKeyB64u: string): string {
  const secretKey = fromBase64Url(secretKeyB64u);
  const sig = nacl.sign.detached(message, secretKey);
  return toBase64Url(sig);
}

export function ed25519Verify(
  message: Uint8Array,
  signatureB64u: string,
  publicKeyB64u: string
): boolean {
  const sig = fromBase64Url(signatureB64u);
  const pk = fromBase64Url(publicKeyB64u);
  return nacl.sign.detached.verify(message, sig, pk);
}
