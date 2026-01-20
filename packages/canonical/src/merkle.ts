import { jcs } from "./jcs.js";
import { sha256, sha256Hex, formatHash } from "./sha256.js";

/**
 * Compute leaf hash for a bundle path-value pair.
 *
 * leaf_hash(path, value) = SHA256("leaf:" + path + "\0" + JCS(value))
 */
export function leafHash(path: string, value: unknown): Buffer {
  const canonicalValue = jcs(value);
  const prefix = `leaf:${path}\0`;
  const input = Buffer.concat([
    Buffer.from(prefix, "utf8"),
    Buffer.from(canonicalValue, "utf8")
  ]);
  return sha256(input);
}

/**
 * Compute bundle internal node hash.
 *
 * bundle_node(left, right) = SHA256("node:" + left + right)
 */
export function bundleNode(left: Buffer, right: Buffer): Buffer {
  const prefix = Buffer.from("node:", "utf8");
  return sha256(Buffer.concat([prefix, left, right]));
}

/**
 * Compute Merkle root from an array of leaf hashes, applying duplicate-last rule
 * at every level if there's an odd number of nodes.
 *
 * @param leaves Array of leaf hash Buffers (must be sorted by path lexicographically)
 * @param nodeFn Function to compute internal node hash (left, right) => Buffer
 * @returns Merkle root as Buffer
 */
export function merkleRoot(
  leaves: Buffer[],
  nodeFn: (left: Buffer, right: Buffer) => Buffer
): Buffer {
  if (leaves.length === 0) {
    throw new Error("Cannot compute Merkle root of empty tree");
  }

  if (leaves.length === 1) {
    const single = leaves[0];
    if (!single) {
      throw new Error("Cannot compute Merkle root: invalid leaf");
    }
    return single;
  }

  // Build tree level by level, applying duplicate-last rule at each level
  let currentLevel = [...leaves];

  while (currentLevel.length > 1) {
    const nextLevel: Buffer[] = [];

    // Process pairs
    for (let i = 0; i < currentLevel.length; i += 2) {
      const left = currentLevel[i];
      if (!left) continue;
      if (i + 1 < currentLevel.length) {
        // Pair exists
        const right = currentLevel[i + 1];
        if (right) {
          nextLevel.push(nodeFn(left, right));
        }
      } else {
        // Odd number: duplicate last node
        nextLevel.push(nodeFn(left, left));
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
 * Compute Merkle root for bundle leaves.
 */
export function bundleMerkleRoot(leafHashes: Buffer[]): Buffer {
  return merkleRoot(leafHashes, bundleNode);
}

/**
 * Generate Merkle inclusion proof (audit path) for a leaf at a given index.
 *
 * @param leaves Array of all leaf hashes
 * @param leafIndex Index of the leaf to prove inclusion for
 * @param nodeFn Function to compute internal node hash
 * @returns Array of sibling hashes along the path from leaf to root
 */
export function merkleProof(
  leaves: Buffer[],
  leafIndex: number,
  nodeFn: (left: Buffer, right: Buffer) => Buffer
): Buffer[] {
  if (leafIndex < 0 || leafIndex >= leaves.length) {
    throw new Error(`Leaf index ${leafIndex} out of bounds (tree size: ${leaves.length})`);
  }

  const proof: Buffer[] = [];
  let currentLevel = [...leaves];
  let currentIndex = leafIndex;

  while (currentLevel.length > 1) {
    const isLeft = currentIndex % 2 === 0;
    const siblingIndex = isLeft ? currentIndex + 1 : currentIndex - 1;

    if (siblingIndex < currentLevel.length) {
      // Sibling exists
      const sibling = currentLevel[siblingIndex];
      if (sibling) {
        proof.push(sibling);
      }
    } else {
      // Odd level: duplicate last node as sibling
      const last = currentLevel[currentLevel.length - 1];
      if (last) {
        proof.push(last);
      }
    }

    // Move to parent level
    const nextLevel: Buffer[] = [];
    for (let i = 0; i < currentLevel.length; i += 2) {
      const left = currentLevel[i];
      if (!left) continue;
      if (i + 1 < currentLevel.length) {
        const right = currentLevel[i + 1];
        if (right) {
          nextLevel.push(nodeFn(left, right));
        }
      } else {
        nextLevel.push(nodeFn(left, left));
      }
    }

    currentLevel = nextLevel;
    currentIndex = Math.floor(currentIndex / 2);
  }

  return proof;
}

/**
 * Verify Merkle inclusion proof.
 *
 * @param leafHash Hash of the leaf being verified
 * @param rootHash Expected root hash
 * @param proof Audit path (sibling hashes from leaf to root)
 * @param leafIndex Index of the leaf in the original tree
 * @param treeSize Total size of the tree
 * @param nodeFn Function to compute internal node hash
 * @returns true if proof is valid
 */
export function verifyProof(
  leafHash: Buffer,
  rootHash: Buffer,
  proof: Buffer[],
  leafIndex: number,
  treeSize: number,
  nodeFn: (left: Buffer, right: Buffer) => Buffer
): boolean {
  if (leafIndex < 0 || leafIndex >= treeSize) {
    return false;
  }

  let currentHash = leafHash;
  let currentIndex = leafIndex;
  let currentSize = treeSize;

  for (const siblingHash of proof) {
    const isLeft = currentIndex % 2 === 0;
    const isLastInLevel = currentIndex === currentSize - 1 && currentSize % 2 === 1;

    if (isLastInLevel) {
      // Duplicate-last rule: sibling is the same node
      currentHash = nodeFn(currentHash, currentHash);
    } else if (isLeft) {
      currentHash = nodeFn(currentHash, siblingHash);
    } else {
      currentHash = nodeFn(siblingHash, currentHash);
    }

    currentIndex = Math.floor(currentIndex / 2);
    currentSize = Math.ceil(currentSize / 2);
  }

  return currentHash.equals(rootHash);
}

/**
 * Compute bundle hash from Merkle root.
 *
 * bundle_hash = SHA256("bundle:rb.v1\0" + bundle_merkle_root_bytes)
 */
export function bundleHash(merkleRootBytes: Buffer): Buffer {
  const prefix = Buffer.from("bundle:rb.v1\0", "utf8");
  return sha256(Buffer.concat([prefix, merkleRootBytes]));
}

/**
 * Compute log leaf hash for a commitment record.
 *
 * logleaf_hash(commitment_record) = SHA256("logleaf:" + JCS(commitment_record))
 */
export function logLeafHash(commitmentRecord: unknown): Buffer {
  const canonical = jcs(commitmentRecord);
  const prefix = Buffer.from("logleaf:", "utf8");
  return sha256(Buffer.concat([prefix, Buffer.from(canonical, "utf8")]));
}

/**
 * Compute log internal node hash.
 *
 * lognode(left, right) = SHA256("lognode:" + left + right)
 */
export function logNode(left: Buffer, right: Buffer): Buffer {
  const prefix = Buffer.from("lognode:", "utf8");
  return sha256(Buffer.concat([prefix, left, right]));
}

/**
 * Compute Merkle root for ledger leaves.
 */
export function ledgerMerkleRoot(leafHashes: Buffer[]): Buffer {
  return merkleRoot(leafHashes, logNode);
}

/**
 * Generate Merkle inclusion proof for a ledger leaf.
 */
export function logMerkleProof(
  leaves: Buffer[],
  leafIndex: number
): Buffer[] {
  return merkleProof(leaves, leafIndex, logNode);
}

/**
 * Verify Merkle inclusion proof for a ledger leaf.
 */
export function verifyLogProof(
  leafHash: Buffer,
  rootHash: Buffer,
  proof: Buffer[],
  leafIndex: number,
  treeSize: number
): boolean {
  return verifyProof(leafHash, rootHash, proof, leafIndex, treeSize, logNode);
}

