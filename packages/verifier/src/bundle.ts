/**
 * Bundle recomputation and verification utilities.
 */

import { COMMITTED_LEAF_PATHS_ORDERED } from "@trident/spec/invariants.js";
import {
  leafHash,
  bundleMerkleRoot,
  bundleHash,
  formatHash,
  jcs
} from "@trident/canonical";
import type { Bundle } from "./types.js";

/**
 * Extract value from nested object using JSON Pointer-style path.
 */
export function getValueByPath(obj: unknown, path: string): unknown {
  if (!path.startsWith("/")) {
    throw new Error(`Path must start with /: ${path}`);
  }

  const parts = path.slice(1).split("/");
  let current: unknown = obj;

  for (const part of parts) {
    if (current === null || current === undefined) {
      throw new Error(`Cannot access ${part} in null/undefined at path ${path}`);
    }
    if (typeof current !== "object") {
      throw new Error(`Cannot access ${part} in non-object at path ${path}`);
    }
    if (Array.isArray(current)) {
      throw new Error(`Cannot access ${part} in array at path ${path}`);
    }
    current = (current as Record<string, unknown>)[part];
  }

  return current;
}

/**
 * Recompute bundle commitment: extract committed leaves, compute hashes, merkle root, and bundle hash.
 */
export function recomputeBundleCommitment(bundle: Bundle): {
  leafHashes: Buffer[];
  merkleRoot: Buffer;
  bundleHash: Buffer;
  leafHashesByPath: Record<string, Buffer>;
} {
  const leafHashes: Buffer[] = [];
  const leafHashesByPath: Record<string, Buffer> = {};

  // Extract and hash each committed leaf path in the exact order defined by COMMITTED_LEAF_PATHS_ORDERED
  // DO NOT SORT - the order is immutable and must match conformance vectors exactly
  const leafHashesInOrder: Buffer[] = [];
  for (const path of COMMITTED_LEAF_PATHS_ORDERED) {
    try {
      const value = getValueByPath(bundle, path);
      const hash = leafHash(path, value);
      leafHashesInOrder.push(hash);
      leafHashesByPath[path] = hash;
    } catch (error) {
      throw new Error(
        `Failed to extract committed leaf at path ${path}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  // Compute merkle root using leaves in the exact immutable order from COMMITTED_LEAF_PATHS_ORDERED
  const merkleRoot = bundleMerkleRoot(leafHashesInOrder);

  // Compute bundle hash
  const computedBundleHash = bundleHash(merkleRoot);

  return {
    leafHashes: leafHashesInOrder,
    merkleRoot,
    bundleHash: computedBundleHash,
    leafHashesByPath
  };
}

/**
 * Format hash buffer as "sha256:hex" string.
 */
export function formatHashString(hash: Buffer): string {
  return formatHash(hash.toString("hex"));
}

