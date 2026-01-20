/**
 * Selective disclosure verification utilities.
 */

import { leafHash, verifyProof, bundleNode, formatHash } from "@trident/canonical";
import type { DisclosedLeaves } from "./types.js";

/**
 * Verify disclosed leaves against bundle merkle root.
 * Each disclosed leaf must have a valid audit path to the root.
 */
export function verifyDisclosedLeaves(
  disclosedLeaves: DisclosedLeaves
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];

  // Extract expected merkle root (remove "sha256:" prefix if present)
  const expectedRootHex = disclosedLeaves.bundle_merkle_root.replace(
    /^sha256:/,
    ""
  );
  const expectedRoot = Buffer.from(expectedRootHex, "hex");

  // Verify each disclosed leaf
  for (const leaf of disclosedLeaves.leaves) {
    // Recompute leaf hash from canonical value
    let leafValue: unknown;
    try {
      leafValue = JSON.parse(leaf.canonical);
    } catch (error) {
      errors.push(
        `Invalid JSON in canonical value for path ${leaf.path}: ${error instanceof Error ? error.message : String(error)}`
      );
      continue;
    }

    const computedHash = leafHash(leaf.path, leafValue);
    const computedHashHex = computedHash.toString("hex");

    // Extract expected leaf hash (remove "sha256:" prefix if present)
    const expectedHashHex = leaf.leaf_hash.replace(/^sha256:/, "");
    if (computedHashHex !== expectedHashHex) {
      errors.push(
        `Leaf hash mismatch for path ${leaf.path}: expected ${expectedHashHex}, got ${computedHashHex}`
      );
      continue;
    }

    // Convert audit path from hex strings to Buffers
    const auditPath = leaf.audit_path.map((hash) => {
      const hex = hash.replace(/^sha256:/, "");
      return Buffer.from(hex, "hex");
    });

    // Verify inclusion proof
    // Tree size is determined by the maximum leaf index + 1
    // Since we have 9 committed leaves (COMMITTED_LEAF_PATHS_ORDERED.length), the tree size is 9
    const treeSize = 9; // Fixed: we always have 9 committed leaves

    const isValid = verifyProof(
      computedHash,
      expectedRoot,
      auditPath,
      leaf.leaf_index,
      treeSize,
      bundleNode
    );

    if (!isValid) {
      errors.push(
        `Invalid audit path for leaf at path ${leaf.path}, index ${leaf.leaf_index}`
      );
    }
  }

  return {
    ok: errors.length === 0,
    errors
  };
}

