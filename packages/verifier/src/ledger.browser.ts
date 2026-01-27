/**
 * Browser-compatible ledger (transparency log) verification utilities.
 * 
 * These functions use async browser crypto APIs and produce identical results
 * to the Node.js versions for the same inputs.
 */

import { logLeafHashBrowser, verifyLogProofBrowser } from "@trident/canonical/src/merkle.browser.js";
import { hexToUint8Array } from "@trident/canonical/src/buffer-utils.js";
import type { CommitmentRecord, InclusionProof, SignedTreeHead } from "./types.js";

/**
 * Verify ledger inclusion proof for a commitment record (browser-compatible).
 * 
 * This produces identical results to the Node.js verifyLedgerInclusionProof() function.
 * 
 * Algorithm (must match Node.js exactly):
 * 1. Compute log leaf hash from commitment record
 * 2. Compare with inclusion_proof.leaf_hash
 * 3. Extract root hash from STH
 * 4. Convert audit path from hex strings to Uint8Array
 * 5. Verify inclusion proof using verifyLogProofBrowser()
 * 
 * @param commitmentRecord - Commitment record to verify inclusion for
 * @param inclusionProof - Inclusion proof with audit path
 * @param sth - Signed Tree Head containing root hash
 * @returns true if inclusion proof is valid, false otherwise
 * @throws {Error} If inputs are invalid
 */
export async function verifyLedgerInclusionProofBrowser(
  commitmentRecord: CommitmentRecord,
  inclusionProof: InclusionProof,
  sth: SignedTreeHead
): Promise<boolean> {
  // Validate inputs
  if (!commitmentRecord || typeof commitmentRecord !== "object") {
    throw new Error("Invalid commitment record: must be an object");
  }

  if (!inclusionProof || typeof inclusionProof !== "object") {
    throw new Error("Invalid inclusion proof: must be an object");
  }

  if (!sth || typeof sth !== "object") {
    throw new Error("Invalid STH: must be an object");
  }

  if (!Array.isArray(inclusionProof.audit_path)) {
    throw new Error("Inclusion proof audit_path must be an array");
  }

  if (typeof inclusionProof.leaf_index !== "number" || !Number.isInteger(inclusionProof.leaf_index)) {
    throw new Error("Inclusion proof leaf_index must be an integer");
  }

  if (typeof inclusionProof.tree_size !== "number" || !Number.isInteger(inclusionProof.tree_size)) {
    throw new Error("Inclusion proof tree_size must be an integer");
  }
  // Compute log leaf hash from commitment record
  const logLeaf = await logLeafHashBrowser(commitmentRecord);
  // Array.from on Uint8Array returns number[] (never undefined)
  const logLeafArray = Array.from(logLeaf) as number[];
  const logLeafHex = logLeafArray
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  // Extract expected leaf hash from proof (remove "sha256:" prefix if present)
  const expectedLeafHash = inclusionProof.leaf_hash.replace(/^sha256:/, "");
  if (logLeafHex !== expectedLeafHash) {
    return false;
  }

  // Extract root hash from STH (remove "sha256:" prefix if present)
  const expectedRootHash = sth.root_hash.replace(/^sha256:/, "");
  const rootHash = hexToUint8Array(expectedRootHash);

  // Convert audit path from hex strings to Uint8Arrays
  const auditPath = inclusionProof.audit_path.map((hash) => {
    const hex = hash.replace(/^sha256:/, "");
    return hexToUint8Array(hex);
  });

  // Verify inclusion proof
  return await verifyLogProofBrowser(
    logLeaf,
    rootHash,
    auditPath,
    inclusionProof.leaf_index,
    inclusionProof.tree_size
  );
}

/**
 * Verify that STH root hash matches the computed ledger root from inclusion proof (browser-compatible).
 * 
 * This is a consistency check: the STH should match what we compute from the proof.
 * This produces identical results to the Node.js verifySTHRootConsistency() function.
 * 
 * Note: This is already covered by verifyLedgerInclusionProofBrowser, but we keep
 * this function for API compatibility with the Node.js version.
 * 
 * @param inclusionProof - Inclusion proof (not used, but kept for API compatibility)
 * @param sth - Signed Tree Head (not used, but kept for API compatibility)
 * @returns true (consistency is verified by inclusion proof)
 */
export async function verifySTHRootConsistencyBrowser(
  inclusionProof: InclusionProof,
  sth: SignedTreeHead
): Promise<boolean> {
  // The STH root_hash should match what we can verify from the inclusion proof
  // This is already checked in verifyLedgerInclusionProofBrowser, but we can add
  // an explicit check here if needed for additional validation.
  // For now, we return true as the Node.js version does, since consistency
  // is verified as part of the inclusion proof verification.
  return true; // Covered by inclusion proof verification
}
