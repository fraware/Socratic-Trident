/**
 * Browser-compatible verifier entry point.
 * Uses Web Crypto API and Uint8Array instead of Node.js Buffer and crypto.
 * 
 * This provides the same verification logic as the Node.js version,
 * ensuring parity between CLI and browser verification.
 */

import type { Bundle, Receipt, VerificationResult } from "./types.js";
import { recomputeBundleCommitmentBrowser, formatHashStringBrowser } from "./bundle.browser.js";
import { verifyPublisherSignatureBrowser, verifySTHSignatureBrowser } from "./signatures.browser.js";
import {
  verifyLedgerInclusionProofBrowser,
  verifySTHRootConsistencyBrowser
} from "./ledger.browser.js";
import { uint8ArrayToHex } from "@trident/canonical/src/buffer-utils.js";

// Re-export bundle utilities for external use
export { recomputeBundleCommitmentBrowser, formatHashStringBrowser } from "./bundle.browser.js";

/**
 * Verify a receipt against a bundle (browser-compatible).
 * 
 * Performs all verification checks using Web Crypto API:
 * 1. Recompute bundle commitment (leaves, merkle root, bundle hash)
 * 2. Verify bundle hash matches receipt
 * 3. Verify merkle root matches receipt
 * 4. Verify commitment record bundle_hash matches
 * 5. Verify commitment record merkle_root matches
 * 6. Verify publisher signature (Ed25519)
 * 7. Verify STH signature (Ed25519)
 * 8. Verify ledger inclusion proof
 * 9. Verify STH root consistency
 * 
 * This function produces identical results to the Node.js version
 * for the same inputs, ensuring verification parity.
 * 
 * @param bundle - Bundle to verify
 * @param receipt - Receipt containing proofs and signatures
 * @returns Verification result with ok flag and error messages
 * @throws Never throws - all errors are captured in the result
 */
export async function verifyReceiptBrowser(
  bundle: Bundle,
  receipt: Receipt
): Promise<VerificationResult> {
  const errors: string[] = [];

  // Validate inputs
  if (!bundle || typeof bundle !== "object") {
    return {
      ok: false,
      errors: ["Invalid bundle: must be an object"]
    };
  }

  if (!receipt || typeof receipt !== "object") {
    return {
      ok: false,
      errors: ["Invalid receipt: must be an object"]
    };
  }

  // 1. Recompute bundle commitment
  let computedCommitment;
  try {
    computedCommitment = await recomputeBundleCommitmentBrowser(bundle);
  } catch (error) {
    errors.push(
      `Bundle recomputation failed: ${error instanceof Error ? error.message : String(error)}`
    );
    return { ok: false, errors };
  }

  // 2. Verify bundle hash matches receipt
  const computedBundleHash = formatHashStringBrowser(computedCommitment.bundleHash);
  if (computedBundleHash !== receipt.bundle_hash) {
    errors.push(
      `Bundle hash mismatch: computed ${computedBundleHash}, receipt has ${receipt.bundle_hash}`
    );
  }

  // 3. Verify merkle root matches receipt
  const computedMerkleRoot = formatHashStringBrowser(computedCommitment.merkleRoot);
  if (computedMerkleRoot !== receipt.merkle_root) {
    errors.push(
      `Merkle root mismatch: computed ${computedMerkleRoot}, receipt has ${receipt.merkle_root}`
    );
  }

  // 4. Verify commitment record bundle_hash matches
  if (
    receipt.commitment_record.bundle_hash !== computedBundleHash
  ) {
    errors.push(
      `Commitment record bundle_hash mismatch: expected ${computedBundleHash}, got ${receipt.commitment_record.bundle_hash}`
    );
  }

  // 5. Verify commitment record merkle_root matches
  const commitmentMerkleRoot = receipt.commitment_record.merkle_root.replace(
    /^sha256:/,
    ""
  );
  const computedMerkleRootHex = uint8ArrayToHex(computedCommitment.merkleRoot);
  if (commitmentMerkleRoot !== computedMerkleRootHex) {
    errors.push(
      `Commitment record merkle_root mismatch: expected ${computedMerkleRootHex}, got ${commitmentMerkleRoot}`
    );
  }

  // 6. Verify publisher signature
  const publisherVerified = await verifyPublisherSignatureBrowser(receipt.commitment_record);
  if (!publisherVerified) {
    errors.push("Publisher signature verification failed");
  }

  // 7. Verify STH signature
  const sthVerified = await verifySTHSignatureBrowser(receipt.sth);
  if (!sthVerified) {
    errors.push("STH signature verification failed");
  }

  // 8. Verify ledger inclusion proof
  const inclusionVerified = await verifyLedgerInclusionProofBrowser(
    receipt.commitment_record,
    receipt.inclusion_proof,
    receipt.sth
  );
  if (!inclusionVerified) {
    errors.push("Ledger inclusion proof verification failed");
  }

  // 9. Verify STH root consistency
  const consistencyVerified = await verifySTHRootConsistencyBrowser(receipt.inclusion_proof, receipt.sth);
  if (!consistencyVerified) {
    errors.push("STH root consistency check failed");
  }

  return {
    ok: errors.length === 0,
    errors
  };
}
