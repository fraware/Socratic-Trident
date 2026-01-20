// JCS canonicalization
export { jcs } from "./jcs.js";

// SHA-256 helpers
export { sha256, sha256Hex, formatHash } from "./sha256.js";

// Bundle Merkle operations
export {
  leafHash,
  bundleNode,
  bundleMerkleRoot,
  bundleHash,
  merkleRoot,
  merkleProof,
  verifyProof
} from "./merkle.js";

// Ledger Merkle operations
export {
  logLeafHash,
  logNode,
  ledgerMerkleRoot,
  logMerkleProof,
  verifyLogProof
} from "./merkle.js";

// Ed25519 (re-exported from existing implementation)
export * from "./ed25519.js";
