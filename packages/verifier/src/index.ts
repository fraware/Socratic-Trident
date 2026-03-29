/**
 * Main verifier library API.
 */

import { readFileSync } from "node:fs";
import { recomputeBundleCommitment, formatHashString } from "./bundle.js";
import { verifyPublisherSignature, verifySTHSignature } from "./signatures.js";
import {
  verifyLedgerInclusionProof,
  verifySTHRootConsistency
} from "./ledger.js";
import { verifyDisclosedLeaves } from "./disclosure.js";
import { verifyRevisionChain, verifyDebateRoundChain } from "./revision.js";
import type {
  Bundle,
  Receipt,
  CommitmentRecord,
  InclusionProof,
  SignedTreeHead,
  LedgerReceipt,
  DisclosedLeaves,
  VerificationResult
} from "./types.js";

// Re-export types for convenience
export type {
  Bundle,
  Receipt,
  CommitmentRecord,
  InclusionProof,
  SignedTreeHead,
  LedgerReceipt,
  DisclosedLeaves,
  VerificationResult
};

// Re-export bundle utilities
export { recomputeBundleCommitment, formatHashString } from "./bundle.js";

/**
 * Verify a receipt against a bundle.
 * Performs all verification checks:
 * - Bundle recomputation (leaves, merkle root, bundle hash)
 * - Publisher signature verification
 * - STH signature verification
 * - Ledger inclusion proof verification
 */
export function verifyReceipt(
  bundle: Bundle,
  receipt: Receipt
): VerificationResult {
  const errors: string[] = [];

  // 1. Recompute bundle commitment
  let computedCommitment;
  try {
    computedCommitment = recomputeBundleCommitment(bundle);
  } catch (error) {
    errors.push(
      `Bundle recomputation failed: ${error instanceof Error ? error.message : String(error)}`
    );
    return { ok: false, errors };
  }

  // 2. Verify bundle hash matches receipt
  const computedBundleHash = formatHashString(computedCommitment.bundleHash);
  if (computedBundleHash !== receipt.bundle_hash) {
    errors.push(
      `Bundle hash mismatch: computed ${computedBundleHash}, receipt has ${receipt.bundle_hash}`
    );
  }

  // 3. Verify merkle root matches receipt
  const computedMerkleRoot = formatHashString(computedCommitment.merkleRoot);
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
  const computedMerkleRootHex = computedCommitment.merkleRoot.toString("hex");
  if (commitmentMerkleRoot !== computedMerkleRootHex) {
    errors.push(
      `Commitment record merkle_root mismatch: expected ${computedMerkleRootHex}, got ${commitmentMerkleRoot}`
    );
  }

  // 6. Verify publisher signature
  if (!verifyPublisherSignature(receipt.commitment_record)) {
    errors.push("Publisher signature verification failed");
  }

  // 7. Verify STH signature
  if (!verifySTHSignature(receipt.sth)) {
    errors.push("STH signature verification failed");
  }

  // 8. Verify ledger inclusion proof
  if (
    !verifyLedgerInclusionProof(
      receipt.commitment_record,
      receipt.inclusion_proof,
      receipt.sth
    )
  ) {
    errors.push("Ledger inclusion proof verification failed");
  }

  // 9. Verify STH root consistency
  if (!verifySTHRootConsistency(receipt.inclusion_proof, receipt.sth)) {
    errors.push("STH root consistency check failed");
  }

  return {
    ok: errors.length === 0,
    errors
  };
}

/**
 * Verify disclosed leaves file.
 * Verifies that each disclosed leaf has a valid audit path to the bundle merkle root.
 */
export function verifyDisclosedLeavesFile(
  disclosedLeaves: DisclosedLeaves
): VerificationResult {
  return verifyDisclosedLeaves(disclosedLeaves);
}

/**
 * Verify revision chain between parent and child bundles.
 * Checks that child.revision.parent_bundle_hash matches parent.commitment.bundle_hash.
 */
export function verifyRevisionChainFiles(
  parentBundle: Bundle,
  childBundle: Bundle
): VerificationResult {
  return verifyRevisionChain(parentBundle, childBundle);
}

/**
 * Verify debate round chain within a single bundle.
 * Checks that RFC6902 patches correctly represent changes between rounds.
 */
export function verifyDebateRoundChainFile(bundle: Bundle): VerificationResult {
  const debateOutput = (bundle as Record<string, unknown>).debate as Record<string, unknown> | undefined;
  if (!debateOutput) {
    return { ok: true, errors: [] }; // No debate output, nothing to verify
  }

  const debateOutputData = debateOutput.debate_output as Record<string, unknown> | undefined;
  if (!debateOutputData) {
    return { ok: true, errors: [] }; // No debate_output, nothing to verify
  }

  const rounds = debateOutputData.rounds as Array<{
    round_number: number;
    round_type: string;
    outputs: Array<{ stance_id: string; output_type: string; output: unknown }>;
    patches?: Array<{ op: string; path: string; value?: unknown; from?: string }>;
  }> | undefined;

  if (!rounds || rounds.length === 0) {
    return { ok: true, errors: [] }; // No rounds, nothing to verify
  }

  return verifyDebateRoundChain(rounds);
}

/**
 * Load bundle from JSON file.
 */
export function loadBundle(filePath: string): Bundle {
  const content = readFileSync(filePath, "utf8");
  return JSON.parse(content) as Bundle;
}

/**
 * Load receipt from JSON file.
 */
export function loadReceipt(filePath: string): Receipt {
  const content = readFileSync(filePath, "utf8");
  return JSON.parse(content) as Receipt;
}

/**
 * Load disclosed leaves from JSON file.
 */
export function loadDisclosedLeaves(filePath: string): DisclosedLeaves {
  const content = readFileSync(filePath, "utf8");
  return JSON.parse(content) as DisclosedLeaves;
}

// Legacy API for conformance tests
export interface VerificationInput {
  bundlePath: string;
  receiptPath?: string;
  vectorPath?: string;
}

export interface LegacyVerificationResult {
  ok: boolean;
  warnings?: string[];
}

/**
 * Legacy conformance vector verifier (for existing tests).
 * Attempts to auto-detect bundle/receipt pairs from vector files.
 */
export async function verifyConformanceVector(
  input: VerificationInput
): Promise<LegacyVerificationResult> {
  try {
    // Try to load as bundle first
    const bundle = loadBundle(input.bundlePath);

    // If receipt path is provided, verify receipt
    if (input.receiptPath) {
      const receipt = loadReceipt(input.receiptPath);
      const result = verifyReceipt(bundle, receipt);
      if (result.ok) {
        return { ok: true };
      } else {
        return {
          ok: false,
          warnings: result.errors
        };
      }
    }

    // Otherwise, just verify bundle structure is valid
    recomputeBundleCommitment(bundle);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      warnings: [
        error instanceof Error ? error.message : String(error)
      ]
    };
  }
}
