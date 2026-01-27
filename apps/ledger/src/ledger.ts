/**
 * Core ledger logic: Merkle tree computation, STH signing, and proof generation.
 */

import {
  logLeafHash,
  ledgerMerkleRoot,
  logMerkleProof,
  formatHash,
  jcs,
  ed25519Sign,
  ed25519GenerateKeyPair,
  type Ed25519KeyPair
} from "@trident/canonical";
import type { CommitmentRecord, SignedTreeHead, InclusionProof } from "@trident/verifier/src/types.js";

export interface ConsistencyProof {
  proof_version: string;
  from_tree_size: number;
  to_tree_size: number;
  path: string[];
}

/**
 * Compute Merkle root for all commitment records.
 */
export function computeLedgerRoot(records: CommitmentRecord[]): Buffer {
  if (records.length === 0) {
    throw new Error("Cannot compute root of empty log");
  }

  const leafHashes = records.map((record) => logLeafHash(record));
  return ledgerMerkleRoot(leafHashes);
}

/**
 * Generate inclusion proof for a commitment record at a given index.
 */
export function generateInclusionProof(
  records: CommitmentRecord[],
  leafIndex: number
): InclusionProof {
  if (leafIndex < 0 || leafIndex >= records.length) {
    throw new Error(`Leaf index ${leafIndex} out of bounds (tree size: ${records.length})`);
  }

  const leafHashes = records.map((record) => logLeafHash(record));
  const leafHash = leafHashes[leafIndex];
  if (!leafHash) {
    throw new Error(`Leaf hash at index ${leafIndex} is undefined`);
  }
  const auditPath = logMerkleProof(leafHashes, leafIndex);

  return {
    audit_path: auditPath.map((hash) => formatHash(hash.toString("hex"))),
    leaf_hash: formatHash(leafHash.toString("hex")),
    leaf_index: leafIndex,
    proof_version: "proof.v1",
    tree_size: records.length
  };
}

/**
 * Generate a Signed Tree Head (STH) for the current log state.
 */
export function generateSTH(
  records: CommitmentRecord[],
  ledgerPubkey: string,
  ledgerSecretKey: string
): SignedTreeHead {
  if (records.length === 0) {
    throw new Error("Cannot generate STH for empty log");
  }

  const rootHash = computeLedgerRoot(records);
  const rootHashHex = formatHash(rootHash.toString("hex"));
  const timestamp = new Date().toISOString();

  // Create STH object (without signature first)
  const sth: Omit<SignedTreeHead, "signature"> = {
    pubkey_ed25519: ledgerPubkey,
    root_hash: rootHashHex,
    sth_version: "sth.v1",
    timestamp,
    tree_size: records.length
  };

  // Sign the STH (canonicalize with signature set to null)
  const sthForSigning = { ...sth, signature: null };
  const canonicalSTH = jcs(sthForSigning);
  const message = Buffer.from(canonicalSTH, "utf8");
  const signature = ed25519Sign(message, ledgerSecretKey);

  return {
    ...sth,
    signature
  };
}

/**
 * Generate consistency proof for power-of-two case (from_size -> to_size).
 * This implementation handles the case where both sizes are powers of two.
 * 
 * The consistency proof shows that the root of the smaller tree (from_size) is
 * consistent with the root of the larger tree (to_size).
 * 
 * For power-of-two case (e.g., 4 -> 8), the path contains the right siblings
 * needed to reconstruct the larger tree from the smaller tree.
 */
export function generateConsistencyProof(
  allRecords: CommitmentRecord[],
  fromSize: number,
  toSize: number
): ConsistencyProof {
  if (fromSize < 1 || toSize < fromSize || toSize > allRecords.length) {
    throw new Error(`Invalid consistency proof range: ${fromSize} -> ${toSize}`);
  }

  // For power-of-two case: from_size and to_size must be powers of 2
  if (!isPowerOfTwo(fromSize) || !isPowerOfTwo(toSize)) {
    throw new Error(`Consistency proof only supports power-of-two sizes: ${fromSize} -> ${toSize}`);
  }

  // Get all leaf hashes
  const allLeafHashes = allRecords.map((record) => logLeafHash(record));

  // Compute root of the smaller tree (from_size)
  const fromLeafHashes = allLeafHashes.slice(0, fromSize);
  const fromRoot = ledgerMerkleRoot(fromLeafHashes);

  // Build the path: for power-of-two doubling, we need the right half at each level
  const path: Buffer[] = [];
  let currentSize = fromSize;
  let currentHashes = fromLeafHashes;

  while (currentSize < toSize) {
    const nextSize = currentSize * 2;
    const nextLeafHashes = allLeafHashes.slice(0, nextSize);

    // The right half of the next level
    const rightHalfHashes = nextLeafHashes.slice(currentSize, nextSize);
    const rightHalfRoot = ledgerMerkleRoot(rightHalfHashes);

    path.push(rightHalfRoot);
    currentSize = nextSize;
    currentHashes = nextLeafHashes;
  }

  return {
    proof_version: "consistency.v1",
    from_tree_size: fromSize,
    to_tree_size: toSize,
    path: path.map((hash: Buffer) => formatHash(hash.toString("hex")))
  };
}

/**
 * Check if a number is a power of two.
 */
function isPowerOfTwo(n: number): boolean {
  return n > 0 && (n & (n - 1)) === 0;
}

// Cache for dev key pair (deterministic in test mode)
let cachedDevKeyPair: Ed25519KeyPair | null = null;

/**
 * Get or generate ledger key pair from environment or use dev key.
 * 
 * In development/test mode, auto-generates a dev key pair.
 * In production, requires LEDGER_PUBKEY_ED25519 and LEDGER_SECRETKEY_ED25519 to be set.
 */
/**
 * Validate that a key is not a dev key (production gating).
 */
function isDevKey(key: string): boolean {
  const devMarkers = ["dev_", "test_", "example_", "TEST_", "EXAMPLE_"];
  return devMarkers.some((marker) => key.startsWith(marker));
}

export function getLedgerKeyPair(): { publicKey: string; secretKey: string } {
  const pubkeyEnv = process.env.LEDGER_PUBKEY_ED25519;
  const secretEnv = process.env.LEDGER_SECRETKEY_ED25519;

  // Default to development mode if NODE_ENV is not explicitly set to "production"
  const nodeEnv = process.env.NODE_ENV || "development";
  const isProduction = nodeEnv === "production";

  if (pubkeyEnv && secretEnv) {
    // In production, reject dev keys
    if (isProduction) {
      if (isDevKey(pubkeyEnv)) {
        throw new Error(
          "LEDGER_PUBKEY_ED25519 contains dev key marker but NODE_ENV=production. " +
          "Dev keys are only allowed in development/test environments."
        );
      }
      if (isDevKey(secretEnv)) {
        throw new Error(
          "LEDGER_SECRETKEY_ED25519 contains dev key marker but NODE_ENV=production. " +
          "Dev keys are only allowed in development/test environments."
        );
      }
    }
    
    return {
      publicKey: pubkeyEnv,
      secretKey: secretEnv
    };
  }

  // If keys are not provided
  if (isProduction) {
    throw new Error(
      "LEDGER_PUBKEY_ED25519 and LEDGER_SECRETKEY_ED25519 must be set in production. " +
      "Generate keys using: ./infra/scripts/gen_keys_ed25519.sh"
    );
  }

  // Dev/test mode: auto-generate dev key
  // Dev key (deterministic for testing)
  // Generate a deterministic dev key pair for testing
  // Cache it so we use the same key throughout a test run
  if (!cachedDevKeyPair) {
    cachedDevKeyPair = ed25519GenerateKeyPair();
  }
  return {
    publicKey: cachedDevKeyPair.publicKeyB64u,
    secretKey: cachedDevKeyPair.secretKeyB64u
  };
}
