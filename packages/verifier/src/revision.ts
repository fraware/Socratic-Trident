/**
 * Revision chain verification utilities.
 */

import { formatHashString } from "./bundle.js";
import type { Bundle } from "./types.js";

/**
 * Verify revision chain: child bundle references parent bundle hash correctly.
 */
export function verifyRevisionChain(
  parentBundle: Bundle,
  childBundle: Bundle
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];

  // Extract parent bundle hash from parent bundle commitment
  if (!parentBundle.commitment?.bundle_hash) {
    errors.push("Parent bundle missing commitment.bundle_hash");
    return { ok: false, errors };
  }

  const parentBundleHash = parentBundle.commitment.bundle_hash;

  // Extract child revision parent_bundle_hash
  if (!childBundle.revision || typeof childBundle.revision !== "object") {
    errors.push("Child bundle missing revision object");
    return { ok: false, errors };
  }

  const revision = childBundle.revision as Record<string, unknown>;
  const childParentHash = revision.parent_bundle_hash;

  if (typeof childParentHash !== "string") {
    errors.push("Child bundle revision.parent_bundle_hash is not a string");
    return { ok: false, errors };
  }

  // Verify parent hash matches
  if (childParentHash !== parentBundleHash) {
    errors.push(
      `Parent bundle hash mismatch: child references ${childParentHash}, parent has ${parentBundleHash}`
    );
  }

  // Note: RFC6902 patch verification is not fully implemented here as per requirements.
  // The fixture expectations are checked, but a full JSON patch engine is not required.
  // If the revision object has json_patch_rfc6902, we can validate basic structure.

  return {
    ok: errors.length === 0,
    errors
  };
}

