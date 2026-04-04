/**
 * Canonical Verifier Integration
 * 
 * This module provides a browser-compatible wrapper around @trident/verifier/browser
 * that uses the same verification logic as the CLI tool (st-verify).
 * 
 * This eliminates split-brain verification by using the canonical verifier
 * in both CLI and browser contexts.
 * 
 * The browser verifier uses Web Crypto API and async operations, producing
 * identical results to the Node.js version.
 */

import { verifyReceiptBrowser } from "@trident/verifier/browser";
import { 
  recomputeBundleCommitmentBrowser,
  formatHashStringBrowser
} from "@trident/verifier/bundle-browser";
import type { Bundle, Receipt, VerificationResult } from "@trident/verifier";
import type { ResponseBundle, CommitReceipt } from "./types";
import type { FullVerificationResult } from "./verifier-shim";

// Re-export types for compatibility (matching verifier-shim interface)
export type { FullVerificationResult, VerificationCheckResult } from "./verifier-shim";

/**
 * Convert UI ResponseBundle to verifier Bundle format.
 * 
 * API response already matches verifier Bundle type, but we need to:
 * - Strip UI-specific fields (session_id, created_at)
 * - Ensure bundle_version is present (required by verifier)
 * 
 * @param uiBundle - UI ResponseBundle from API
 * @returns Verifier Bundle type
 * @throws {Error} If bundle structure is invalid
 */
function convertBundle(uiBundle: ResponseBundle): Bundle {
  if (!uiBundle || typeof uiBundle !== "object") {
    throw new Error("Invalid bundle: must be an object");
  }

  // Create a copy without UI-specific fields
  const { session_id, created_at, ...bundleWithoutUI } = uiBundle;

  // Ensure bundle_version is present (required by verifier)
  const bundle: Bundle = {
    ...bundleWithoutUI,
    bundle_version: bundleWithoutUI.bundle_version || "rb.v1"
  } as Bundle;

  // Validate bundle_version format
  if (typeof bundle.bundle_version !== "string" || !bundle.bundle_version) {
    throw new Error("Invalid bundle: bundle_version must be a non-empty string");
  }

  return bundle;
}

/**
 * Convert UI CommitReceipt to verifier Receipt format.
 * 
 * API response already includes commitment_record, but we need to:
 * - Validate required fields are present
 * - Ensure inclusion_proof is an object (not array)
 * - Handle optional fields with defaults
 * 
 * @param uiReceipt - UI CommitReceipt from API
 * @returns Verifier Receipt type
 * @throws {Error} If required fields are missing or invalid
 */
function convertReceipt(uiReceipt: CommitReceipt): Receipt {
  if (!uiReceipt || typeof uiReceipt !== "object") {
    throw new Error("Invalid receipt: must be an object");
  }

  // Validate required fields
  if (!uiReceipt.commitment_record) {
    throw new Error("Receipt missing commitment_record (required for verification)");
  }

  if (!uiReceipt.inclusion_proof) {
    throw new Error("Receipt missing inclusion_proof (required for verification)");
  }

  /**
   * Normalize UI inclusion proof to verifier shape: `audit_path` (aliases: `hashes`),
   * and accept legacy wire format where proof is a bare list of sibling hashes.
   */
  const normalizedInclusionProof = (() => {
    const raw = uiReceipt.inclusion_proof;
    const sthTree =
      typeof uiReceipt.sth?.tree_size === "number" ? uiReceipt.sth.tree_size : 0;
    if (Array.isArray(raw)) {
      return {
        audit_path: raw.map(String),
        leaf_hash: String(uiReceipt.leaf_hash ?? ""),
        leaf_index: 0,
        proof_version: "ledger.v1",
        tree_size: sthTree,
      } as Receipt["inclusion_proof"];
    }
    const o = raw as Record<string, unknown>;
    const auditPath = (Array.isArray(o.audit_path)
      ? o.audit_path
      : Array.isArray(o.hashes)
        ? o.hashes
        : null) as string[] | null;
    if (!auditPath) {
      throw new Error("inclusion_proof must include audit_path, hashes, or be a hash array");
    }
    const leafIndex =
      typeof o.leaf_index === "number" && Number.isInteger(o.leaf_index)
        ? o.leaf_index
        : 0;
    const treeSize =
      typeof o.tree_size === "number" && Number.isInteger(o.tree_size)
        ? o.tree_size
        : sthTree;
    const leafHash =
      typeof o.leaf_hash === "string" && o.leaf_hash.length > 0
        ? o.leaf_hash
        : String(uiReceipt.leaf_hash ?? "");
    return {
      audit_path: auditPath.map(String),
      leaf_hash: leafHash,
      leaf_index: leafIndex,
      tree_size: treeSize,
      proof_version: typeof o.proof_version === "string" ? o.proof_version : "ledger.v1",
    } as Receipt["inclusion_proof"];
  })();

  if (!uiReceipt.sth) {
    throw new Error("Receipt missing sth (required for verification)");
  }

  // Validate commitment_record structure
  if (!uiReceipt.commitment_record.bundle_hash) {
    throw new Error("Receipt commitment_record missing bundle_hash");
  }

  if (!uiReceipt.commitment_record.merkle_root) {
    throw new Error("Receipt commitment_record missing merkle_root");
  }

  if (!uiReceipt.commitment_record.publisher) {
    throw new Error("Receipt commitment_record missing publisher");
  }

  // Validate STH structure
  if (!uiReceipt.sth.root_hash) {
    throw new Error("Receipt sth missing root_hash");
  }

  if (!uiReceipt.sth.signature) {
    throw new Error("Receipt sth missing signature");
  }

  // API response should already match verifier types
  // Type assertion with validation
  return {
    receipt_version: uiReceipt.receipt_version || "receipt.v1",
    bundle_hash: uiReceipt.bundle_hash || uiReceipt.commitment_record.bundle_hash,
    commit_id: uiReceipt.commit_id,
    commitment_record: uiReceipt.commitment_record as Receipt["commitment_record"],
    inclusion_proof: normalizedInclusionProof,
    merkle_root: uiReceipt.merkle_root || uiReceipt.commitment_record.merkle_root,
    sth: uiReceipt.sth as Receipt["sth"]
  };
}

/**
 * Categorize verification errors into specific check types.
 * This provides detailed error information for the UI by analyzing error messages
 * and mapping them to the appropriate verification category.
 * 
 * @param error - Error message from verifier
 * @returns Categorized error information
 */
function categorizeError(error: string): {
  name: string;
  category: "bundle" | "signature" | "sth" | "inclusion" | "consistency" | "structural";
} {
  const errorLower = error.toLowerCase();
  
  if (errorLower.includes("bundle hash") || errorLower.includes("merkle root")) {
    return {
      name: "Bundle Hash",
      category: "bundle",
    };
  }
  
  if (errorLower.includes("publisher signature")) {
    return {
      name: "Publisher Signature",
      category: "signature",
    };
  }
  
  if (errorLower.includes("sth signature") || errorLower.includes("sth root")) {
    return {
      name: "STH Signature",
      category: "sth",
    };
  }
  
  if (errorLower.includes("inclusion proof") || errorLower.includes("ledger inclusion")) {
    return {
      name: "Inclusion Proof",
      category: "inclusion",
    };
  }
  
  if (errorLower.includes("consistency")) {
    return {
      name: "STH Root Consistency",
      category: "consistency",
    };
  }
  
  return {
    name: "Verification Error",
    category: "structural",
  };
}

function inclusionStatsFromReceiptProof(proof: unknown): { nodeCount: number; leafIndex?: number } {
  if (!proof) {
    return { nodeCount: 0 };
  }
  if (Array.isArray(proof)) {
    return { nodeCount: proof.length };
  }
  if (typeof proof === "object" && proof !== null) {
    const p = proof as { hashes?: unknown[]; leaf_index?: number };
    const nodeCount = Array.isArray(p.hashes) ? p.hashes.length : 0;
    const leafIndex = typeof p.leaf_index === "number" ? p.leaf_index : undefined;
    return { nodeCount, leafIndex };
  }
  return { nodeCount: 0 };
}

/**
 * Convert verifier VerificationResult to UI-compatible format with detailed check information.
 * 
 * This function:
 * - Maps verifier errors to specific UI check categories
 * - Extracts computed hash information for display
 * - Determines verification status for each component
 * - Provides detailed error messages
 * 
 * @param verifierResult - Result from browser verifier
 * @param bundle - Original UI bundle (for extracting claimed hash)
 * @param receipt - Original UI receipt (for extracting component presence)
 * @param computedBundleHash - Computed bundle hash from recomputation
 * @param computedMerkleRoot - Computed merkle root from recomputation
 * @returns UI-compatible verification result
 */
function convertResult(
  verifierResult: VerificationResult,
  bundle: ResponseBundle,
  receipt: CommitReceipt,
  computedBundleHash: string | null,
  computedMerkleRoot: string | null
): FullVerificationResult {
  const claimedBundleHash = bundle.commitment?.bundle_hash || receipt.bundle_hash || null;
  const bundleHashMatched = computedBundleHash !== null && 
    computedBundleHash === claimedBundleHash;

  // Map verifier errors to UI check format with detailed categorization
  const checks = verifierResult.ok
    ? [
      {
        name: "Bundle Hash",
        passed: true,
        message: `Bundle hash verified: ${computedBundleHash || "computed"}`,
        category: "bundle" as const,
      },
      {
        name: "Publisher Signature",
        passed: true,
        message: "Publisher signature verified",
        category: "signature" as const,
      },
      {
        name: "STH Signature",
        passed: true,
        message: "STH signature verified",
        category: "sth" as const,
      },
      {
        name: "Inclusion Proof",
        passed: true,
        message: "Inclusion proof verified",
        category: "inclusion" as const,
      },
    ]
    : verifierResult.errors.map((error) => {
      const category = categorizeError(error);
      return {
        name: category.name,
        passed: false,
        message: error,
        category: category.category,
      };
    });

  // Determine verification status for each component based on errors
  const hasBundleError = verifierResult.errors.some(e => 
    e.toLowerCase().includes("bundle hash") || e.toLowerCase().includes("merkle root")
  );
  const hasPublisherError = verifierResult.errors.some(e => 
    e.toLowerCase().includes("publisher signature")
  );
  const hasSTHError = verifierResult.errors.some(e => 
    e.toLowerCase().includes("sth signature")
  );
  const hasInclusionError = verifierResult.errors.some(e => 
    e.toLowerCase().includes("inclusion proof") || e.toLowerCase().includes("ledger inclusion")
  );

  const inclusionStats = inclusionStatsFromReceiptProof(receipt.inclusion_proof);

  return {
    level: verifierResult.ok ? "full" : "none",
    success: verifierResult.ok,
    checks,
    errors: verifierResult.errors,
    verifierMode: "full",
    bundleHash: {
      computed: computedBundleHash,
      claimed: claimedBundleHash,
      matched: bundleHashMatched && !hasBundleError,
    },
    publisherSignature: {
      present: !!receipt.commitment_record?.publisher?.sig_ed25519,
      verified: hasPublisherError ? false : (verifierResult.ok ? true : null),
    },
    sthSignature: {
      present: !!receipt.sth?.signature,
      verified: hasSTHError ? false : (verifierResult.ok ? true : null),
    },
    inclusionProof: {
      present: !!receipt.inclusion_proof,
      verified: hasInclusionError ? false : (verifierResult.ok ? true : null),
      nodeCount: inclusionStats.nodeCount,
      ...(inclusionStats.leafIndex !== undefined ? { leafIndex: inclusionStats.leafIndex } : {}),
    },
    timestamp: Date.now(),
  };
}

/**
 * Verify receipt using canonical verifier (same as CLI).
 * 
 * This function uses the exact same verification logic as `st-verify`,
 * ensuring parity between CLI and browser verification.
 * 
 * @param bundle - UI ResponseBundle
 * @param receipt - UI CommitReceipt
 * @returns Verification result matching FullVerificationResult interface
 */
/**
 * Verify receipt using canonical verifier (same as CLI).
 * 
 * This function uses the exact same verification logic as `st-verify`,
 * ensuring parity between CLI and browser verification.
 * 
 * The function:
 * 1. Converts UI types to verifier types (with validation)
 * 2. Recomputes bundle commitment to extract computed hash (for UI display)
 * 3. Runs full verification using browser verifier
 * 4. Converts result to UI format with detailed check information
 * 
 * @param bundle - UI ResponseBundle from API
 * @param receipt - UI CommitReceipt from API
 * @returns Verification result matching FullVerificationResult interface
 * @throws Never throws - all errors are captured in the result
 */
export async function verifyReceipt(
  bundle: ResponseBundle,
  receipt: CommitReceipt
): Promise<FullVerificationResult> {
  let computedBundleHash: string | null = null;
  let computedMerkleRoot: string | null = null;

  try {
    // Validate inputs
    if (!bundle || typeof bundle !== "object") {
      throw new Error("Invalid bundle: must be an object");
    }

    if (!receipt || typeof receipt !== "object") {
      throw new Error("Invalid receipt: must be an object");
    }

    // Convert UI types to verifier types (with validation)
    const verifierBundle = convertBundle(bundle);
    const verifierReceipt = convertReceipt(receipt);

    // Recompute bundle commitment to extract computed hash (for UI display)
    // This is done separately so we can extract the computed values even if verification fails
    // This allows the UI to show "computed vs claimed" even when verification fails
    try {
      const commitment = await recomputeBundleCommitmentBrowser(verifierBundle);
      computedBundleHash = formatHashStringBrowser(commitment.bundleHash);
      computedMerkleRoot = formatHashStringBrowser(commitment.merkleRoot);
    } catch (recomputeError) {
      // If recomputation fails, we'll still try verification to get error details
      // computedBundleHash will remain null, but verification will provide error info
      // This is acceptable - the verification step will catch the error
    }

    // Use canonical browser verifier (same algorithm as CLI, but async)
    const verifierResult = await verifyReceiptBrowser(verifierBundle, verifierReceipt);

    // Convert result to UI format with computed hash information
    return convertResult(verifierResult, bundle, receipt, computedBundleHash, computedMerkleRoot);
  } catch (error) {
    return {
      level: "none",
      success: false,
      checks: [
        {
          name: "Verification Error",
          passed: false,
          message: error instanceof Error ? error.message : "Unknown error",
          category: "structural",
        },
      ],
      errors: [error instanceof Error ? error.message : "Unknown error"],
      verifierMode: "full",
      bundleHash: {
        computed: computedBundleHash,
        claimed: bundle.commitment?.bundle_hash || receipt.bundle_hash || null,
        matched: false,
      },
      publisherSignature: {
        present: false,
        verified: false,
      },
      sthSignature: {
        present: false,
        verified: false,
      },
      inclusionProof: {
        present: false,
        verified: false,
        nodeCount: 0,
      },
      timestamp: Date.now(),
    };
  }
}

/**
 * Check if canonical verifier is available.
 * 
 * In production builds, this should always return true (build fails if unavailable).
 * In development, this checks if the browser verifier can be imported.
 * 
 * @returns true if verifier is available, false otherwise
 */
export function isVerifierAvailable(): boolean {
  // E2E / manual QA: force the UI into fallback mode without changing build flags.
  if (typeof window !== "undefined") {
    const w = window as unknown as { __FORCE_FALLBACK_VERIFIER__?: boolean };
    if (w.__FORCE_FALLBACK_VERIFIER__ === true) {
      return false;
    }
  }
  try {
    // Check if browser verifier function is available
    // This is a runtime check that verifies the import succeeded
    return typeof verifyReceiptBrowser === "function";
  } catch {
    // Import failed or function not available
    return false;
  }
}

/**
 * Production build safety check.
 * 
 * In production, the verifier must be available. This check ensures that:
 * 1. The build fails if the verifier cannot be imported (handled by bundler)
 * 2. Runtime fails fast if verifier is somehow unavailable (defense in depth)
 * 
 * This prevents silent fallbacks that could compromise verification security.
 */
if (import.meta.env.PROD) {
  // In production, verifier must be available
  // Build will fail if import fails, but we add runtime check for extra safety
  if (!isVerifierAvailable()) {
    throw new Error(
      "Canonical verifier unavailable in production build. " +
      "This indicates a build configuration error. " +
      "Verification cannot proceed without the canonical verifier."
    );
  }
}
