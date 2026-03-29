// Re-export canonical cryptographic primitives from the dedicated package.
export {
  sha256Hex,
  jcs,
  ed25519GenerateKeyPair,
  ed25519Sign,
  ed25519Verify
} from "@trident/canonical";
export { jcsCanonicalize } from "./jcs.js";
export { sha256Digest } from "./sha256.js";
export * from "./types.js";
export * from "./env.js";


