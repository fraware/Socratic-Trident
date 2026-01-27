/**
 * Browser-compatible bundle recomputation and verification utilities.
 * 
 * These functions use async browser crypto APIs and produce identical results
 * to the Node.js versions for the same inputs.
 */

import { COMMITTED_LEAF_PATHS_ORDERED } from "@trident/spec/invariants.js";
import {
  leafHashBrowser,
  bundleMerkleRootBrowser,
  bundleHashBrowser
} from "@trident/canonical/src/merkle.browser.js";
import { formatHash } from "@trident/canonical/src/sha256.browser.js";
import { uint8ArrayToHex } from "@trident/canonical/src/buffer-utils.js";
import type { Bundle } from "./types.js";

/**
 * Extract value from nested object using JSON Pointer-style path.
 * (Same implementation as Node.js version - no crypto dependencies)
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
 * Recompute bundle commitment: extract committed leaves, compute hashes, merkle root, and bundle hash (browser-compatible).
 * 
 * This produces identical results to the Node.js recomputeBundleCommitment() function.
 * 
 * Algorithm (must match Node.js exactly):
 * 1. Extract committed leaves in exact order (COMMITTED_LEAF_PATHS_ORDERED)
 * 2. Hash each leaf using leafHashBrowser()
 * 3. Compute Merkle root using bundleMerkleRootBrowser()
 * 4. Compute bundle hash using bundleHashBrowser()
 * 
 * The order of committed leaves is CRITICAL and must match COMMITTED_LEAF_PATHS_ORDERED
 * exactly. Do not sort or reorder - the order is immutable and must match conformance vectors.
 * 
 * @param bundle - Bundle to recompute commitment for
 * @returns Computed commitment with leaf hashes, merkle root, and bundle hash
 * @throws {Error} If bundle structure is invalid or required paths are missing
 */
export async function recomputeBundleCommitmentBrowser(bundle: Bundle): Promise<{
  leafHashes: Uint8Array[];
  merkleRoot: Uint8Array;
  bundleHash: Uint8Array;
  leafHashesByPath: Record<string, Uint8Array>;
}> {
  // Validate bundle
  if (!bundle || typeof bundle !== "object") {
    throw new Error("Invalid bundle: must be an object");
  }

  if (!bundle.bundle_version || typeof bundle.bundle_version !== "string") {
    throw new Error("Bundle missing bundle_version (required)");
  }
  const leafHashes: Uint8Array[] = [];
  const leafHashesByPath: Record<string, Uint8Array> = {};

  // Extract and hash each committed leaf path in the exact order defined by COMMITTED_LEAF_PATHS_ORDERED
  // DO NOT SORT - the order is immutable and must match conformance vectors exactly
  const leafHashesInOrder: Uint8Array[] = [];
  for (const path of COMMITTED_LEAF_PATHS_ORDERED) {
    try {
      const value = getValueByPath(bundle, path);
      const hash = await leafHashBrowser(path, value);
      leafHashesInOrder.push(hash);
      leafHashesByPath[path] = hash;
    } catch (error) {
      throw new Error(
        `Failed to extract committed leaf at path ${path}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  // Compute merkle root using leaves in the exact immutable order from COMMITTED_LEAF_PATHS_ORDERED
  const merkleRoot = await bundleMerkleRootBrowser(leafHashesInOrder);

  // Compute bundle hash
  const computedBundleHash = await bundleHashBrowser(merkleRoot);

  return {
    leafHashes: leafHashesInOrder,
    merkleRoot,
    bundleHash: computedBundleHash,
    leafHashesByPath
  };
}

/**
 * Format hash Uint8Array as "sha256:hex" string (browser-compatible).
 * 
 * This produces identical output to the Node.js formatHashString() function.
 */
export function formatHashStringBrowser(hash: Uint8Array): string {
  const hex = uint8ArrayToHex(hash);
  return formatHash(hex);
}
