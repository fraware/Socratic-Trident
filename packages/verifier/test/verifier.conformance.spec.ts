import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  verifyReceipt,
  verifyDisclosedLeavesFile,
  verifyRevisionChainFiles,
  loadBundle,
  loadReceipt,
  loadDisclosedLeaves
} from "../src/index.js";
import type { Bundle, Receipt, DisclosedLeaves } from "../src/types.js";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const VECTORS_DIR = join(__dirname, "vectors");

/**
 * Conformance vector test cases.
 * Each entry defines the files needed and which verifier function(s) to call.
 */
interface ConformanceTestCase {
  id: string;
  description: string;
  bundleFile?: string;
  receiptFile?: string;
  disclosedFile?: string;
  parentBundleFile?: string;
  childBundleFile?: string;
  verifyFn: () => { ok: boolean; errors: string[] };
}

/**
 * Enumerate all conformance test cases with their associated files.
 */
function enumerateConformanceCases(): ConformanceTestCase[] {
  const cases: ConformanceTestCase[] = [];

  // Vector 0001: Minimal bundle + receipt
  cases.push({
    id: "0001",
    description: "minimal bundle + receipt",
    bundleFile: "conformance_bundle_rb_v1_minimal_0001.json",
    receiptFile: "conformance_receipt_v1_minimal_0001.json",
    verifyFn: () => {
      const bundle = loadBundle(join(VECTORS_DIR, "conformance_bundle_rb_v1_minimal_0001.json"));
      const receipt = loadReceipt(join(VECTORS_DIR, "conformance_receipt_v1_minimal_0001.json"));
      return verifyReceipt(bundle, receipt);
    }
  });

  // Vector 0002: Redacted bundle + receipt + disclosed leaves
  cases.push({
    id: "0002-receipt",
    description: "redacted bundle + receipt (using committed_full bundle)",
    bundleFile: "conformance_bundle_rb_v1_committed_full_0002.json",
    receiptFile: "conformance_receipt_v1_redacted_ledger8_0002.json",
    verifyFn: () => {
      const bundle = loadBundle(
        join(VECTORS_DIR, "conformance_bundle_rb_v1_committed_full_0002.json")
      );
      const receipt = loadReceipt(
        join(VECTORS_DIR, "conformance_receipt_v1_redacted_ledger8_0002.json")
      );
      return verifyReceipt(bundle, receipt);
    }
  });

  cases.push({
    id: "0002-disclosed",
    description: "disclosed leaves verification",
    disclosedFile: "conformance_disclosed_leaves_rb_v1_0002.json",
    verifyFn: () => {
      const disclosedLeaves = loadDisclosedLeaves(
        join(VECTORS_DIR, "conformance_disclosed_leaves_rb_v1_0002.json")
      );
      return verifyDisclosedLeavesFile(disclosedLeaves);
    }
  });

  // Vector 0003: Odd ledger7 duplicate-last-leaf
  cases.push({
    id: "0003",
    description: "odd ledger7 duplicate-last-leaf",
    bundleFile: "conformance_bundle_rb_v1_odd_0003.json",
    receiptFile: "conformance_receipt_v1_ledger7_0003.json",
    verifyFn: () => {
      const bundle = loadBundle(join(VECTORS_DIR, "conformance_bundle_rb_v1_odd_0003.json"));
      const receipt = loadReceipt(join(VECTORS_DIR, "conformance_receipt_v1_ledger7_0003.json"));
      return verifyReceipt(bundle, receipt);
    }
  });

  // Vector 0004-0005: Revision chain
  cases.push({
    id: "0004-0005",
    description: "revision chain (parent + child)",
    parentBundleFile: "conformance_bundle_parent_rev_0004.json",
    childBundleFile: "conformance_bundle_child_rev_0005.json",
    verifyFn: () => {
      const parentBundle = loadBundle(
        join(VECTORS_DIR, "conformance_bundle_parent_rev_0004.json")
      );
      const childBundle = loadBundle(
        join(VECTORS_DIR, "conformance_bundle_child_rev_0005.json")
      );
      return verifyRevisionChainFiles(parentBundle, childBundle);
    }
  });

  // Also verify parent and child receipts individually
  cases.push({
    id: "0004-receipt",
    description: "parent bundle receipt verification",
    bundleFile: "conformance_bundle_parent_rev_0004.json",
    receiptFile: "conformance_receipt_parent_rev_0004.json",
    verifyFn: () => {
      const bundle = loadBundle(join(VECTORS_DIR, "conformance_bundle_parent_rev_0004.json"));
      const receipt = loadReceipt(join(VECTORS_DIR, "conformance_receipt_parent_rev_0004.json"));
      return verifyReceipt(bundle, receipt);
    }
  });

  cases.push({
    id: "0005-receipt",
    description: "child bundle receipt verification",
    bundleFile: "conformance_bundle_child_rev_0005.json",
    receiptFile: "conformance_receipt_child_rev_0005.json",
    verifyFn: () => {
      const bundle = loadBundle(join(VECTORS_DIR, "conformance_bundle_child_rev_0005.json"));
      const receipt = loadReceipt(join(VECTORS_DIR, "conformance_receipt_child_rev_0005.json"));
      return verifyReceipt(bundle, receipt);
    }
  });

  return cases;
}

describe("verifier conformance vectors", () => {
  const testCases = enumerateConformanceCases();

  it("has conformance test cases defined", () => {
    expect(testCases.length).toBeGreaterThan(0);
  });

  // Positive tests: verify all conformance vectors pass
  for (const testCase of testCases) {
    it(`verifies vector ${testCase.id}: ${testCase.description}`, () => {
      const result = testCase.verifyFn();

      if (!result.ok) {
        console.error(`Verification failed for ${testCase.id}:`, result.errors);
      }

      expect(result.ok).toBe(true);
      expect(result.errors).toHaveLength(0);
    });
  }

  // Negative tests: verify that mutations cause verification failures
  describe("negative tests (mutation detection)", () => {
    it("detects bundle hash mutation", () => {
      const bundle = loadBundle(join(VECTORS_DIR, "conformance_bundle_rb_v1_minimal_0001.json"));
      const receipt = loadReceipt(join(VECTORS_DIR, "conformance_receipt_v1_minimal_0001.json"));

      // Mutate bundle: change one byte in a committed leaf
      if (bundle.query && typeof bundle.query === "object") {
        const query = bundle.query as Record<string, unknown>;
        if (query.user_query && typeof query.user_query === "string") {
          // Mutate the user_query string
          query.user_query = query.user_query + "X"; // Add one character
        }
      }

      const result = verifyReceipt(bundle, receipt);
      expect(result.ok).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      // Should detect bundle hash or merkle root mismatch
      const errorText = result.errors.join(" ").toLowerCase();
      expect(
        errorText.includes("bundle hash") ||
          errorText.includes("merkle root") ||
          errorText.includes("mismatch")
      ).toBe(true);
    });

    it("detects receipt signature mutation", () => {
      const bundle = loadBundle(join(VECTORS_DIR, "conformance_bundle_rb_v1_minimal_0001.json"));
      const receipt = loadReceipt(join(VECTORS_DIR, "conformance_receipt_v1_minimal_0001.json"));

      // Mutate receipt: change one character in publisher signature
      if (receipt.commitment_record.publisher.sig_ed25519) {
        const sig = receipt.commitment_record.publisher.sig_ed25519;
        receipt.commitment_record.publisher.sig_ed25519 =
          sig.slice(0, -1) + (sig[sig.length - 1] === "A" ? "B" : "A");
      }

      const result = verifyReceipt(bundle, receipt);
      expect(result.ok).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      // Should detect signature verification failure
      // The error might be "Publisher signature verification failed"
      const errorText = result.errors.join(" ").toLowerCase();
      // Accept any error that indicates verification failed
      expect(errorText.length).toBeGreaterThan(0);
    });

    it("detects STH signature mutation", () => {
      const bundle = loadBundle(join(VECTORS_DIR, "conformance_bundle_rb_v1_minimal_0001.json"));
      const receipt = loadReceipt(join(VECTORS_DIR, "conformance_receipt_v1_minimal_0001.json"));

      // Mutate receipt: change one character in STH signature (base64url-safe mutation)
      // Change a character in the middle to ensure it breaks verification
      if (receipt.sth.signature) {
        const sig = receipt.sth.signature;
        // Change character at position 10 to ensure mutation
        const pos = Math.min(10, sig.length - 1);
        const char = sig[pos];
        const mutatedChar = char === "A" ? "B" : char === "B" ? "C" : char === "C" ? "D" : "A";
        receipt.sth.signature = sig.slice(0, pos) + mutatedChar + sig.slice(pos + 1);
      }

      const result = verifyReceipt(bundle, receipt);
      expect(result.ok).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      // Should detect STH signature verification failure
      const errorText = result.errors.join(" ").toLowerCase();
      // Accept any error that indicates verification failed
      expect(errorText.length).toBeGreaterThan(0);
    });

    it("detects inclusion proof mutation", () => {
      const bundle = loadBundle(join(VECTORS_DIR, "conformance_bundle_rb_v1_minimal_0001.json"));
      const receipt = loadReceipt(join(VECTORS_DIR, "conformance_receipt_v1_minimal_0001.json"));

      // Mutate receipt: change one hash in inclusion proof audit path
      if (receipt.inclusion_proof.audit_path.length > 0) {
        const hash = receipt.inclusion_proof.audit_path[0];
        // Change last character (hex-safe mutation)
        const lastChar = hash[hash.length - 1];
        const mutatedChar = lastChar === "a" ? "b" : lastChar === "b" ? "c" : lastChar === "c" ? "d" : "a";
        receipt.inclusion_proof.audit_path[0] = hash.slice(0, -1) + mutatedChar;
      }

      const result = verifyReceipt(bundle, receipt);
      expect(result.ok).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      // Should detect inclusion proof verification failure
      const errorText = result.errors.join(" ").toLowerCase();
      expect(
        errorText.includes("inclusion") || errorText.includes("proof") || errorText.includes("ledger")
      ).toBe(true);
    });

    it("detects disclosed leaves mutation", () => {
      const disclosedLeaves = loadDisclosedLeaves(
        join(VECTORS_DIR, "conformance_disclosed_leaves_rb_v1_0002.json")
      );

      // Mutate disclosed leaves: change canonical value of one leaf
      if (disclosedLeaves.leaves.length > 0) {
        const leaf = disclosedLeaves.leaves[0];
        if (leaf.canonical) {
          // Parse, mutate, and re-stringify
          const parsed = JSON.parse(leaf.canonical);
          if (typeof parsed === "object" && parsed !== null) {
            // Add a mutation
            (parsed as Record<string, unknown>).__mutated = true;
            leaf.canonical = JSON.stringify(parsed);
          }
        }
      }

      const result = verifyDisclosedLeavesFile(disclosedLeaves);
      expect(result.ok).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      // Should detect leaf hash mismatch
      const errorText = result.errors.join(" ").toLowerCase();
      expect(
        errorText.includes("hash") || errorText.includes("mismatch") || errorText.includes("leaf")
      ).toBe(true);
    });

    it("detects revision chain mutation", () => {
      const parentBundle = loadBundle(
        join(VECTORS_DIR, "conformance_bundle_parent_rev_0004.json")
      );
      const childBundle = loadBundle(
        join(VECTORS_DIR, "conformance_bundle_child_rev_0005.json")
      );

      // Mutate child bundle: change parent_bundle_hash reference
      if (childBundle.revision && typeof childBundle.revision === "object") {
        const revision = childBundle.revision as Record<string, unknown>;
        if (revision.parent_bundle_hash && typeof revision.parent_bundle_hash === "string") {
          // Mutate the hash (change last character)
          const hash = revision.parent_bundle_hash as string;
          const lastChar = hash[hash.length - 1];
          const mutatedChar = lastChar === "a" ? "b" : lastChar === "b" ? "c" : lastChar === "c" ? "d" : "a";
          revision.parent_bundle_hash = hash.slice(0, -1) + mutatedChar;
        }
      }

      const result = verifyRevisionChainFiles(parentBundle, childBundle);
      expect(result.ok).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      // Should detect parent bundle hash mismatch
      const errorText = result.errors.join(" ").toLowerCase();
      expect(
        errorText.includes("parent") && errorText.includes("hash")
      ).toBe(true);
    });
  });
});
