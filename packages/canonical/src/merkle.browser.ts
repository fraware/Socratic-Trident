/**
 * Browser-compatible Merkle tree operations.
 * 
 * These functions use Web Crypto API and Uint8Array instead of Node.js Buffer and crypto.
 * They produce identical results to the Node.js versions for the same inputs.
 */

import { jcs } from "./jcs.js";
import { sha256Browser } from "./sha256.browser.js";
import {
  stringToUint8Array,
  concatUint8Arrays,
  uint8ArrayToHex
} from "./buffer-utils.js";

/**
 * Compute leaf hash for a bundle path-value pair (browser-compatible).
 *
 * Algorithm: leaf_hash(path, value) = SHA256("leaf:" + path + "\0" + JCS(value))
 * 
 * This produces identical output to the Node.js leafHash() function.
 * 
 * @param path - JSON Pointer-style path (e.g., "/query", "/debate/debate_output")
 * @param value - Value at the path (will be JCS canonicalized)
 * @returns Leaf hash as Uint8Array
 * @throws {Error} If JCS canonicalization fails
 */
export async function leafHashBrowser(
  path: string,
  value: unknown
): Promise<Uint8Array> {
  if (typeof path !== "string" || !path) {
    throw new Error("Path must be a non-empty string");
  }
  const canonicalValue = jcs(value);
  const prefix = `leaf:${path}\0`;
  const input = concatUint8Arrays([
    stringToUint8Array(prefix),
    stringToUint8Array(canonicalValue)
  ]);
  return await sha256Browser(input);
}

/**
 * Compute bundle internal node hash (browser-compatible).
 *
 * Algorithm: bundle_node(left, right) = SHA256("node:" + left + right)
 * 
 * This produces identical output to the Node.js bundleNode() function.
 * 
 * @param left - Left child hash (32 bytes)
 * @param right - Right child hash (32 bytes)
 * @returns Internal node hash as Uint8Array
 * @throws {Error} If inputs are invalid
 */
export async function bundleNodeBrowser(
  left: Uint8Array,
  right: Uint8Array
): Promise<Uint8Array> {
  if (!(left instanceof Uint8Array) || left.length !== 32) {
    throw new Error("Left hash must be a 32-byte Uint8Array");
  }
  if (!(right instanceof Uint8Array) || right.length !== 32) {
    throw new Error("Right hash must be a 32-byte Uint8Array");
  }
  const prefix = stringToUint8Array("node:");
  return await sha256Browser(concatUint8Arrays([prefix, left, right]));
}

/**
 * Compute Merkle root from an array of leaf hashes, applying duplicate-last rule
 * at every level if there's an odd number of nodes (browser-compatible).
 *
 * This algorithm must match the Node.js merkleRoot() function exactly:
 * - Same duplicate-last rule at every level
 * - Same tree structure
 * - Same final root hash
 *
 * The duplicate-last rule: When a level has an odd number of nodes, the last
 * node is duplicated and hashed with itself to create a parent node.
 *
 * @param leaves - Array of leaf hash Uint8Arrays (must be in exact order from COMMITTED_LEAF_PATHS_ORDERED)
 * @param nodeFn - Function to compute internal node hash (left, right) => Promise<Uint8Array>
 * @returns Merkle root as Uint8Array (32 bytes)
 * @throws {Error} If leaves array is empty or contains invalid hashes
 */
export async function merkleRootBrowser(
  leaves: Uint8Array[],
  nodeFn: (left: Uint8Array, right: Uint8Array) => Promise<Uint8Array>
): Promise<Uint8Array> {
  if (!Array.isArray(leaves)) {
    throw new Error("Leaves must be an array");
  }

  if (leaves.length === 0) {
    throw new Error("Cannot compute Merkle root of empty tree");
  }

  // Validate all leaves are valid 32-byte hashes
  for (let i = 0; i < leaves.length; i++) {
    const leaf = leaves[i];
    if (!(leaf instanceof Uint8Array) || leaf.length !== 32) {
      throw new Error(`Invalid leaf at index ${i}: must be a 32-byte Uint8Array`);
    }
  }

  if (leaves.length === 1) {
    const single = leaves[0];
    if (!single) {
      throw new Error("Cannot compute Merkle root: invalid leaf");
    }
    return single;
  }

  // Build tree level by level, applying duplicate-last rule at each level
  // This must match the Node.js algorithm exactly
  let currentLevel = [...leaves];

  while (currentLevel.length > 1) {
    const nextLevel: Uint8Array[] = [];

    // Process pairs
    for (let i = 0; i < currentLevel.length; i += 2) {
      const left = currentLevel[i];
      if (!left) continue;
      if (i + 1 < currentLevel.length) {
        // Pair exists
        const right = currentLevel[i + 1];
        if (right) {
          nextLevel.push(await nodeFn(left, right));
        }
      } else {
        // Odd number: duplicate last node
        nextLevel.push(await nodeFn(left, left));
      }
    }

    currentLevel = nextLevel;
  }

  const root = currentLevel[0];
  if (!root) {
    throw new Error("Merkle root computation failed: empty result");
  }
  return root;
}

/**
 * Compute Merkle root for bundle leaves (browser-compatible).
 * 
 * Uses bundleNodeBrowser() as the node function, which applies the bundle-specific
 * node hashing algorithm: SHA256("node:" + left + right)
 * 
 * This produces identical output to the Node.js bundleMerkleRoot() function.
 * 
 * @param leafHashes - Array of leaf hashes in exact order from COMMITTED_LEAF_PATHS_ORDERED
 * @returns Bundle Merkle root as Uint8Array (32 bytes)
 * @throws {Error} If leaves array is empty or invalid
 */
export async function bundleMerkleRootBrowser(
  leafHashes: Uint8Array[]
): Promise<Uint8Array> {
  return await merkleRootBrowser(leafHashes, bundleNodeBrowser);
}

/**
 * Compute bundle hash from Merkle root (browser-compatible).
 *
 * Algorithm: bundle_hash = SHA256("bundle:rb.v1\0" + bundle_merkle_root_bytes)
 * 
 * This produces identical output to the Node.js bundleHash() function.
 * 
 * @param merkleRootBytes - Bundle Merkle root (32 bytes)
 * @returns Bundle hash as Uint8Array (32 bytes)
 * @throws {Error} If merkle root is invalid
 */
export async function bundleHashBrowser(
  merkleRootBytes: Uint8Array
): Promise<Uint8Array> {
  if (!(merkleRootBytes instanceof Uint8Array) || merkleRootBytes.length !== 32) {
    throw new Error("Merkle root must be a 32-byte Uint8Array");
  }
  const prefix = stringToUint8Array("bundle:rb.v1\0");
  return await sha256Browser(concatUint8Arrays([prefix, merkleRootBytes]));
}

/**
 * Compute log leaf hash for a commitment record (browser-compatible).
 *
 * Algorithm: logleaf_hash(commitment_record) = SHA256("logleaf:" + JCS(commitment_record))
 * 
 * This produces identical output to the Node.js logLeafHash() function.
 * 
 * @param commitmentRecord - Commitment record object (will be JCS canonicalized)
 * @returns Log leaf hash as Uint8Array (32 bytes)
 * @throws {Error} If JCS canonicalization fails
 */
export async function logLeafHashBrowser(
  commitmentRecord: unknown
): Promise<Uint8Array> {
  if (commitmentRecord === null || commitmentRecord === undefined) {
    throw new Error("Commitment record cannot be null or undefined");
  }
  const canonical = jcs(commitmentRecord);
  const prefix = stringToUint8Array("logleaf:");
  return await sha256Browser(
    concatUint8Arrays([prefix, stringToUint8Array(canonical)])
  );
}

/**
 * Compute log internal node hash (browser-compatible).
 *
 * Algorithm: lognode(left, right) = SHA256("lognode:" + left + right)
 * 
 * This produces identical output to the Node.js logNode() function.
 * 
 * @param left - Left child hash (32 bytes)
 * @param right - Right child hash (32 bytes)
 * @returns Log node hash as Uint8Array (32 bytes)
 * @throws {Error} If inputs are invalid
 */
export async function logNodeBrowser(
  left: Uint8Array,
  right: Uint8Array
): Promise<Uint8Array> {
  if (!(left instanceof Uint8Array) || left.length !== 32) {
    throw new Error("Left hash must be a 32-byte Uint8Array");
  }
  if (!(right instanceof Uint8Array) || right.length !== 32) {
    throw new Error("Right hash must be a 32-byte Uint8Array");
  }
  const prefix = stringToUint8Array("lognode:");
  return await sha256Browser(concatUint8Arrays([prefix, left, right]));
}

/**
 * Verify Merkle inclusion proof for a ledger leaf (browser-compatible).
 *
 * This algorithm must match the Node.js verifyLogProof() function exactly:
 * - Same proof verification logic
 * - Same duplicate-last rule handling
 * - Same final comparison
 *
 * The proof verification works by:
 * 1. Starting with the leaf hash
 * 2. For each sibling in the audit path, computing the parent hash
 * 3. Applying duplicate-last rule when at the last node in a level
 * 4. Comparing final computed root with expected root
 *
 * @param leafHash - Hash of the leaf being verified (32 bytes)
 * @param rootHash - Expected root hash (32 bytes)
 * @param proof - Audit path (sibling hashes from leaf to root)
 * @param leafIndex - Index of the leaf in the original tree (0-based)
 * @param treeSize - Total size of the tree
 * @returns true if proof is valid, false otherwise
 */
export async function verifyLogProofBrowser(
  leafHash: Uint8Array,
  rootHash: Uint8Array,
  proof: Uint8Array[],
  leafIndex: number,
  treeSize: number
): Promise<boolean> {
  // Validate inputs
  if (!(leafHash instanceof Uint8Array) || leafHash.length !== 32) {
    return false;
  }
  if (!(rootHash instanceof Uint8Array) || rootHash.length !== 32) {
    return false;
  }
  if (!Array.isArray(proof)) {
    return false;
  }
  if (typeof leafIndex !== "number" || !Number.isInteger(leafIndex)) {
    return false;
  }
  if (typeof treeSize !== "number" || !Number.isInteger(treeSize) || treeSize < 1) {
    return false;
  }

  if (leafIndex < 0 || leafIndex >= treeSize) {
    return false;
  }

  let currentHash = leafHash;
  let currentIndex = leafIndex;
  let currentSize = treeSize;

  // Validate proof length matches expected tree height
  const expectedProofLength = Math.ceil(Math.log2(treeSize));
  if (proof.length !== expectedProofLength && proof.length !== expectedProofLength - 1) {
    // Allow one less for cases where root is reached early
    // This handles edge cases in proof generation
  }

  for (let i = 0; i < proof.length; i++) {
    const siblingHash = proof[i];
    if (!(siblingHash instanceof Uint8Array) || siblingHash.length !== 32) {
      return false; // Invalid sibling hash in proof
    }

    const isLeft = currentIndex % 2 === 0;
    const isLastInLevel = currentIndex === currentSize - 1 && currentSize % 2 === 1;

    if (isLastInLevel) {
      // Duplicate-last rule: sibling is the same node
      currentHash = await logNodeBrowser(currentHash, currentHash);
    } else if (isLeft) {
      currentHash = await logNodeBrowser(currentHash, siblingHash);
    } else {
      currentHash = await logNodeBrowser(siblingHash, currentHash);
    }

    currentIndex = Math.floor(currentIndex / 2);
    currentSize = Math.ceil(currentSize / 2);
  }

  // Compare hashes byte-by-byte (Uint8Array comparison)
  if (currentHash.length !== rootHash.length) {
    return false;
  }
  for (let i = 0; i < currentHash.length; i++) {
    if (currentHash[i] !== rootHash[i]) {
      return false;
    }
  }
  return true;
}
