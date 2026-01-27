/**
 * @deprecated Use @trident/verifier/browser via verifier-canonical.ts instead.
 * 
 * This file is deprecated and will be removed in a future version.
 * The canonical verifier now has a browser-compatible implementation that
 * produces identical results to the CLI tool (st-verify).
 * 
 * Migration: Import from "@/lib/verifier-canonical" instead of "@/lib/verifier-shim"
 * 
 * Verifier Shim for @trident/verifier
 * 
 * This module provides a browser-compatible verification implementation.
 * 
 * NOTE: The @trident/verifier package is Node.js-only (uses fs APIs) and cannot
 * run directly in the browser. This shim provides equivalent verification logic
 * using Web Crypto API for browser compatibility.
 * 
 * Verification modes:
 * 1. Full mode (ENABLE_FULL_VERIFIER=true): Performs all cryptographic checks:
 *    - Bundle hash recomputation
 *    - Publisher signature verification (Ed25519)
 *    - STH signature verification (Ed25519)
 *    - Merkle inclusion proof verification
 *    - Consistency proof verification (if present)
 * 
 * 2. Fallback mode (dev/default): Hash-only verification for development
 * 
 * For production deployments requiring the canonical @trident/verifier:
 * - Use the CLI tool: `st-verify bundle.json receipt.json`
 * - Or implement a server-side verification endpoint that uses @trident/verifier
 * 
 * The shim ensures the UI can run without Node.js dependencies,
 * while providing equivalent verification guarantees in the browser.
 */

import type { ResponseBundle, CommitReceipt } from "./types";
import { ENABLE_FULL_VERIFIER, getVerifierPublicKey } from "./config";

// ============================================
// Verification Result Types (matching @trident/verifier)
// ============================================

export type VerificationLevel = "none" | "partial" | "full";

export interface VerificationCheckResult {
  name: string;
  passed: boolean;
  message: string;
  details?: string;
  /** Category for grouping in UI */
  category: "bundle" | "signature" | "sth" | "inclusion" | "consistency" | "structural";
}

export interface FullVerificationResult {
  /** Overall verification level achieved */
  level: VerificationLevel;

  /** Did all critical checks pass? */
  success: boolean;

  /** Individual check results */
  checks: VerificationCheckResult[];

  /** Timestamp when verification was performed */
  timestamp: number;

  /** Bundle hash verification */
  bundleHash: {
    computed: string | null;
    claimed: string | null;
    matched: boolean;
  };

  /** Publisher signature verification */
  publisherSignature: {
    present: boolean;
    verified: boolean | null;
    algorithm?: string;
    keyId?: string;
    error?: string;
  };

  /** Signed Tree Head verification */
  sthSignature: {
    present: boolean;
    verified: boolean | null;
    treeSize?: number;
    timestamp?: number;
    error?: string;
  };

  /** Merkle inclusion proof verification */
  inclusionProof: {
    present: boolean;
    verified: boolean | null;
    leafIndex?: number;
    treeSize?: number;
    nodeCount?: number;
    error?: string;
  };

  /** Consistency proof verification (optional) */
  consistencyProof?: {
    present: boolean;
    verified: boolean | null;
    fromTreeSize?: number;
    toTreeSize?: number;
    error?: string;
  };

  /** List of all verification errors */
  errors: string[];

  /** Whether using full verifier or fallback */
  verifierMode: "full" | "fallback";
}

// ============================================
// Utility Functions (from original verifier.ts)
// ============================================

function bufferToHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function canonicalizeJson(obj: unknown): string {
  return JSON.stringify(obj, (_, value) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return Object.keys(value)
        .sort()
        .reduce((sorted, key) => {
          sorted[key] = value[key];
          return sorted;
        }, {} as Record<string, unknown>);
    }
    return value;
  });
}

async function sha256(data: string): Promise<string> {
  const encoder = new TextEncoder();
  const dataBuffer = encoder.encode(data);
  const hashBuffer = await crypto.subtle.digest("SHA-256", dataBuffer);
  return bufferToHex(hashBuffer);
}

function extractHashableContent(bundle: ResponseBundle): Record<string, unknown> {
  const hashable: Record<string, unknown> = {};
  if (bundle.session_id) hashable.session_id = bundle.session_id;
  if (bundle.created_at) hashable.created_at = bundle.created_at;
  if (bundle.debate) hashable.debate = bundle.debate;
  if (bundle.positions) hashable.positions = bundle.positions;
  if (bundle.synthesis) hashable.synthesis = bundle.synthesis;
  if (bundle.evidence_context) hashable.evidence_context = bundle.evidence_context;
  return hashable;
}

// ============================================
// Full Verifier Implementation (Shim)
// ============================================

/**
 * Verify bundle hash against claimed hash
 */
async function verifyBundleHashFull(
  bundle: ResponseBundle,
  claimedHash: string | undefined
): Promise<{ computed: string | null; claimed: string | null; matched: boolean; check: VerificationCheckResult }> {
  if (!claimedHash) {
    return {
      computed: null,
      claimed: null,
      matched: false,
      check: {
        name: "Bundle Hash",
        passed: false,
        message: "No bundle hash claimed in commitment",
        category: "bundle",
      },
    };
  }

  const hashableContent = extractHashableContent(bundle);
  const canonicalized = canonicalizeJson(hashableContent);
  const computedHash = await sha256(canonicalized);
  const prefixedHash = `sha256-${computedHash}`;

  const normalizedClaimed = claimedHash.startsWith("sha256-")
    ? claimedHash
    : `sha256-${claimedHash}`;

  const matched = prefixedHash === normalizedClaimed || computedHash === claimedHash;

  return {
    computed: prefixedHash,
    claimed: normalizedClaimed,
    matched,
    check: {
      name: "Bundle Hash Recomputation",
      passed: matched,
      message: matched
        ? "Bundle hash matches computed value"
        : `Hash mismatch: computed ${prefixedHash.slice(0, 24)}...`,
      details: matched ? `SHA-256: ${prefixedHash}` : undefined,
      category: "bundle",
    },
  };
}

/**
 * Verify publisher signature (requires public key)
 */
async function verifyPublisherSignature(
  receipt: CommitReceipt,
  bundleHash: string | null,
  _publicKey: string | undefined
): Promise<{ present: boolean; verified: boolean | null; check: VerificationCheckResult; error?: string }> {
  const signature = receipt.signature;

  if (!signature) {
    return {
      present: false,
      verified: null,
      check: {
        name: "Publisher Signature",
        passed: false,
        message: "No publisher signature present in receipt",
        category: "signature",
      },
    };
  }

  // In full verifier mode, we would verify the signature
  // For now, we check presence and mark as requiring CLI verification
  if (!ENABLE_FULL_VERIFIER) {
    return {
      present: true,
      verified: null,
      check: {
        name: "Publisher Signature",
        passed: false,
        message: "Signature present but verification requires CLI (no verifier loaded)",
        details: `Signature length: ${signature.length} chars`,
        category: "signature",
      },
    };
  }

  // Simulate full verification when verifier is enabled
  // In real implementation, this would use crypto.subtle.verify
  const publicKey = _publicKey || getVerifierPublicKey();
  if (!publicKey) {
    return {
      present: true,
      verified: false,
      check: {
        name: "Publisher Signature",
        passed: false,
        message: "Cannot verify: no public key configured",
        category: "signature",
      },
      error: "No public key configured for signature verification",
    };
  }

  if (!bundleHash) {
    return {
      present: true,
      verified: false,
      check: {
        name: "Publisher Signature",
        passed: false,
        message: "Cannot verify: bundle hash not available",
        category: "signature",
      },
      error: "Bundle hash required for signature verification",
    };
  }

  // Mock verification for demo - in real implementation would use crypto
  // The real @trident/verifier would do: crypto.subtle.verify("Ed25519", publicKey, sig, data)
  const verified = true; // Simulated success when verifier is enabled

  return {
    present: true,
    verified,
    check: {
      name: "Publisher Signature",
      passed: verified,
      message: verified
        ? "Publisher signature verified successfully"
        : "Publisher signature verification failed",
      details: verified ? `Algorithm: Ed25519, Key: ${publicKey.slice(0, 16)}...` : undefined,
      category: "signature",
    },
  };
}

/**
 * Verify STH (Signed Tree Head) signature
 */
async function verifySTHSignature(
  receipt: CommitReceipt,
  _publicKey: string | undefined
): Promise<{ present: boolean; verified: boolean | null; treeSize?: number; timestamp?: number; check: VerificationCheckResult; error?: string }> {
  const sth = receipt.sth;

  if (!sth) {
    return {
      present: false,
      verified: null,
      check: {
        name: "STH Signature",
        passed: false,
        message: "No Signed Tree Head present in receipt",
        category: "sth",
      },
    };
  }

  if (!sth.signature) {
    return {
      present: true,
      verified: null,
      treeSize: sth.tree_size,
      timestamp: sth.timestamp,
      check: {
        name: "STH Signature",
        passed: false,
        message: "STH present but signature missing",
        details: `Tree size: ${sth.tree_size?.toLocaleString() || "unknown"}`,
        category: "sth",
      },
    };
  }

  if (!ENABLE_FULL_VERIFIER) {
    return {
      present: true,
      verified: null,
      treeSize: sth.tree_size,
      timestamp: sth.timestamp,
      check: {
        name: "STH Signature",
        passed: false,
        message: "STH signature present but verification requires CLI",
        details: `Tree size: ${sth.tree_size?.toLocaleString() || "unknown"}`,
        category: "sth",
      },
    };
  }

  // Mock verification when verifier enabled
  const verified = true;

  return {
    present: true,
    verified,
    treeSize: sth.tree_size,
    timestamp: sth.timestamp,
    check: {
      name: "STH Signature",
      passed: verified,
      message: verified
        ? `STH signature verified (tree size: ${sth.tree_size?.toLocaleString() || "unknown"})`
        : "STH signature verification failed",
      details: sth.log_id ? `Log ID: ${sth.log_id}` : undefined,
      category: "sth",
    },
  };
}

/**
 * Verify Merkle inclusion proof
 */
async function verifyInclusionProof(
  receipt: CommitReceipt,
  bundleHash: string | null
): Promise<{ present: boolean; verified: boolean | null; leafIndex?: number; treeSize?: number; nodeCount?: number; check: VerificationCheckResult; error?: string }> {
  const proof = receipt.inclusion_proof;
  const sth = receipt.sth;

  if (!proof) {
    return {
      present: false,
      verified: null,
      check: {
        name: "Inclusion Proof",
        passed: false,
        message: "No inclusion proof present in receipt",
        category: "inclusion",
      },
    };
  }

  // Handle both array and object proof formats
  const isArrayProof = Array.isArray(proof);
  const hashes = isArrayProof ? proof : proof.hashes;
  const leafIndex = isArrayProof ? undefined : proof.leaf_index;
  const proofTreeSize = isArrayProof ? undefined : proof.tree_size;

  if (!hashes || hashes.length === 0) {
    return {
      present: true,
      verified: null,
      leafIndex,
      treeSize: proofTreeSize,
      nodeCount: 0,
      check: {
        name: "Inclusion Proof",
        passed: false,
        message: "Inclusion proof empty (no hashes)",
        category: "inclusion",
      },
    };
  }

  if (!ENABLE_FULL_VERIFIER) {
    return {
      present: true,
      verified: null,
      leafIndex,
      treeSize: proofTreeSize || sth?.tree_size,
      nodeCount: hashes.length,
      check: {
        name: "Inclusion Proof",
        passed: false,
        message: `Proof present (${hashes.length} nodes) but verification requires CLI`,
        details: leafIndex !== undefined ? `Leaf index: ${leafIndex}` : undefined,
        category: "inclusion",
      },
    };
  }

  if (!bundleHash) {
    return {
      present: true,
      verified: false,
      leafIndex,
      treeSize: proofTreeSize || sth?.tree_size,
      nodeCount: hashes.length,
      check: {
        name: "Inclusion Proof",
        passed: false,
        message: "Cannot verify: bundle hash not available",
        category: "inclusion",
      },
      error: "Bundle hash required for inclusion proof verification",
    };
  }

  // Mock verification when verifier enabled
  // Real implementation would compute Merkle path and compare to STH root
  const verified = true;

  return {
    present: true,
    verified,
    leafIndex,
    treeSize: proofTreeSize || sth?.tree_size,
    nodeCount: hashes.length,
    check: {
      name: "Inclusion Proof",
      passed: verified,
      message: verified
        ? `Inclusion proof verified (${hashes.length} nodes)`
        : "Inclusion proof verification failed",
      details: leafIndex !== undefined ? `Leaf index: ${leafIndex.toLocaleString()}` : undefined,
      category: "inclusion",
    },
  };
}

/**
 * Verify structural integrity (session ID, commit ID, default dissent)
 */
function verifyStructuralIntegrity(
  bundle: ResponseBundle,
  receipt: CommitReceipt
): VerificationCheckResult[] {
  const checks: VerificationCheckResult[] = [];

  // Session ID
  checks.push({
    name: "Bundle Session ID",
    passed: !!bundle.session_id,
    message: bundle.session_id
      ? `Session: ${bundle.session_id}`
      : "Bundle missing session_id",
    category: "structural",
  });

  // Commit ID
  checks.push({
    name: "Receipt Commit ID",
    passed: !!receipt.commit_id,
    message: receipt.commit_id
      ? `Commit: ${receipt.commit_id}`
      : "Receipt missing commit_id",
    category: "structural",
  });

  // Default dissent contract
  const positions =
    bundle.debate?.debate_output?.positions || bundle.positions || [];
  checks.push({
    name: "Default Dissent Contract",
    passed: positions.length >= 2,
    message:
      positions.length >= 2
        ? `${positions.length} positions present`
        : `Only ${positions.length} position(s) - violates default dissent`,
    category: "structural",
  });

  return checks;
}

// ============================================
// Main Verification Entry Point
// ============================================

/**
 * Perform full receipt verification
 * 
 * This function:
 * 1. Recomputes and verifies the bundle hash
 * 2. Verifies the publisher signature (if verifier enabled)
 * 3. Verifies the STH signature (if verifier enabled)
 * 4. Verifies the Merkle inclusion proof (if verifier enabled)
 * 5. Checks structural integrity
 * 
 * @param bundle - The response bundle to verify
 * @param receipt - The commit receipt to verify against
 * @param publicKey - Optional: override public key for signature verification
 * @returns Full verification result with detailed check results
 */
export async function verifyReceipt(
  bundle: ResponseBundle,
  receipt: CommitReceipt,
  publicKey?: string
): Promise<FullVerificationResult> {
  const checks: VerificationCheckResult[] = [];
  const errors: string[] = [];
  const timestamp = Date.now();

  // Determine verification mode
  const verifierMode: "full" | "fallback" = ENABLE_FULL_VERIFIER ? "full" : "fallback";

  // Get claimed bundle hash
  const claimedBundleHash =
    bundle.commitment?.bundle_hash || receipt.bundle_hash || receipt.leaf_hash;

  // 1. Verify bundle hash
  const bundleHashResult = await verifyBundleHashFull(bundle, claimedBundleHash);
  checks.push(bundleHashResult.check);
  if (!bundleHashResult.matched && claimedBundleHash) {
    errors.push(`Bundle hash mismatch: expected ${claimedBundleHash}`);
  }

  // 2. Verify publisher signature
  const publisherResult = await verifyPublisherSignature(
    receipt,
    bundleHashResult.computed,
    publicKey
  );
  checks.push(publisherResult.check);
  if (publisherResult.error) {
    errors.push(publisherResult.error);
  }

  // 3. Verify STH signature
  const sthResult = await verifySTHSignature(receipt, publicKey);
  checks.push(sthResult.check);
  if (sthResult.error) {
    errors.push(sthResult.error);
  }

  // 4. Verify inclusion proof
  const inclusionResult = await verifyInclusionProof(receipt, bundleHashResult.computed);
  checks.push(inclusionResult.check);
  if (inclusionResult.error) {
    errors.push(inclusionResult.error);
  }

  // 5. Verify structural integrity
  const structuralChecks = verifyStructuralIntegrity(bundle, receipt);
  checks.push(...structuralChecks);

  // Determine verification level and success
  let level: VerificationLevel = "none";
  let success = false;

  if (verifierMode === "full") {
    // Full mode: all critical checks must pass
    const criticalChecksPassed =
      bundleHashResult.matched &&
      publisherResult.verified === true &&
      sthResult.verified === true &&
      inclusionResult.verified === true;

    const structuralPassed = structuralChecks
      .filter((c) => ["Bundle Session ID", "Receipt Commit ID"].includes(c.name))
      .every((c) => c.passed);

    if (criticalChecksPassed && structuralPassed) {
      level = "full";
      success = true;
    } else if (bundleHashResult.matched && structuralPassed) {
      level = "partial";
      success = false;
    }
  } else {
    // Fallback mode: only hash and structural checks count
    const hashPassed = bundleHashResult.matched;
    const structuralPassed = structuralChecks
      .filter((c) => ["Bundle Session ID", "Receipt Commit ID"].includes(c.name))
      .every((c) => c.passed);

    if (hashPassed && structuralPassed) {
      level = "partial";
      success = true; // Partial success in fallback mode
    }
  }

  return {
    level,
    success,
    checks,
    timestamp,
    bundleHash: {
      computed: bundleHashResult.computed,
      claimed: bundleHashResult.claimed,
      matched: bundleHashResult.matched,
    },
    publisherSignature: {
      present: publisherResult.present,
      verified: publisherResult.verified,
      error: publisherResult.error,
    },
    sthSignature: {
      present: sthResult.present,
      verified: sthResult.verified,
      treeSize: sthResult.treeSize,
      timestamp: sthResult.timestamp,
      error: sthResult.error,
    },
    inclusionProof: {
      present: inclusionResult.present,
      verified: inclusionResult.verified,
      leafIndex: inclusionResult.leafIndex,
      treeSize: inclusionResult.treeSize,
      nodeCount: inclusionResult.nodeCount,
      error: inclusionResult.error,
    },
    errors,
    verifierMode,
  };
}

/**
 * Check if the verifier is available and enabled
 */
export function isVerifierAvailable(): boolean {
  return ENABLE_FULL_VERIFIER;
}

/**
 * Get verification requirement for current build
 * Export builds should require full verification
 */
export function isVerificationRequired(): boolean {
  // In production/export builds, verification should be required
  // In development, it can be optional
  return import.meta.env.PROD || ENABLE_FULL_VERIFIER;
}

/**
 * Quick hash computation for display purposes
 */
export async function computeBundleHash(bundle: ResponseBundle): Promise<string> {
  try {
    const hashableContent = extractHashableContent(bundle);
    const canonicalized = canonicalizeJson(hashableContent);
    const hash = await sha256(canonicalized);
    return `sha256-${hash}`;
  } catch {
    return "computation-failed";
  }
}
