import nacl from "tweetnacl";
import { isNode } from "./buffer-utils.js";

/**
 * Get Buffer if available (Node.js global).
 * Returns undefined in browser.
 */
function getBuffer(): typeof Buffer | undefined {
  if (typeof Buffer !== "undefined") {
    return Buffer;
  }
  return undefined;
}

/**
 * Convert bytes to base64url string (browser-compatible).
 * Synchronous for Node.js compatibility.
 */
function toBase64Url(bytes: Uint8Array): string {
  let b64: string;
  const Buffer = getBuffer();
  if (Buffer) {
    // Use Buffer in Node.js for efficiency
    b64 = Buffer.from(bytes).toString("base64");
  } else {
    // Browser: use btoa
    const binary = Array.from(bytes)
      .map((byte) => String.fromCharCode(byte))
      .join("");
    b64 = btoa(binary);
  }
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * Convert base64url string to bytes (browser-compatible).
 * Synchronous for Node.js compatibility.
 */
function fromBase64Url(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + pad;
  
  const Buffer = getBuffer();
  if (Buffer) {
    // Use Buffer in Node.js for efficiency
    return new Uint8Array(Buffer.from(b64, "base64"));
  } else {
    // Browser: use atob
    const binary = atob(b64);
    return new Uint8Array(binary.length).map((_, i) => binary.charCodeAt(i));
  }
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
