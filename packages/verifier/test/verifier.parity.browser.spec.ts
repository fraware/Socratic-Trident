/**
 * Parity tests: Verify browser verifier produces identical results to Node.js verifier.
 * 
 * These tests ensure that the browser implementation produces the exact same
 * verification results as the Node.js implementation for all conformance vectors.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyReceipt } from "../src/index.js";
import { verifyReceiptBrowser } from "../src/browser.js";
import { loadBundle, loadReceipt } from "../src/index.js";
import type { Bundle, Receipt } from "../src/types.js";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const VECTORS_DIR = join(__dirname, "vectors");

/**
 * Test that browser verifier produces identical results to Node.js verifier
 * for a given bundle and receipt.
 */
async function testParity(
  bundle: Bundle,
  receipt: Receipt,
  vectorId: string
): Promise<void> {
  // Run Node.js verifier (synchronous)
  const nodeResult = verifyReceipt(bundle, receipt);

  // Run browser verifier (async)
  const browserResult = await verifyReceiptBrowser(bundle, receipt);

  // Results must match exactly
  expect(browserResult.ok).toBe(nodeResult.ok);
  expect(browserResult.errors.length).toBe(nodeResult.errors.length);

  // Error messages should be equivalent (may differ in wording but same information)
  if (browserResult.errors.length > 0) {
    // Check that error categories match
    const nodeErrorText = nodeResult.errors.join(" ").toLowerCase();
    const browserErrorText = browserResult.errors.join(" ").toLowerCase();

    // Both should mention the same types of failures
    const errorKeywords = [
      "bundle hash",
      "merkle root",
      "signature",
      "inclusion proof",
      "commitment record"
    ];

    for (const keyword of errorKeywords) {
      const nodeHasKeyword = nodeErrorText.includes(keyword);
      const browserHasKeyword = browserErrorText.includes(keyword);
      expect(browserHasKeyword).toBe(nodeHasKeyword);
    }
  }
}

describe("Browser/Node.js Verifier Parity", () => {
  it("Vector 0001: Minimal bundle + receipt", async () => {
    const bundle = loadBundle(
      join(VECTORS_DIR, "conformance_bundle_rb_v1_minimal_0001.json")
    );
    const receipt = loadReceipt(
      join(VECTORS_DIR, "conformance_receipt_v1_minimal_0001.json")
    );

    await testParity(bundle, receipt, "0001");
  });

  it("Vector 0002: Redacted bundle + receipt", async () => {
    const bundle = loadBundle(
      join(VECTORS_DIR, "conformance_bundle_rb_v1_committed_full_0002.json")
    );
    const receipt = loadReceipt(
      join(VECTORS_DIR, "conformance_receipt_v1_redacted_ledger8_0002.json")
    );

    await testParity(bundle, receipt, "0002");
  });

  it("Vector 0003: Odd ledger size", async () => {
    const bundle = loadBundle(
      join(VECTORS_DIR, "conformance_bundle_rb_v1_odd_0003.json")
    );
    const receipt = loadReceipt(
      join(VECTORS_DIR, "conformance_receipt_v1_ledger7_0003.json")
    );

    await testParity(bundle, receipt, "0003");
  });

  it("Vector 0004: Parent bundle in revision chain", async () => {
    const bundle = loadBundle(
      join(VECTORS_DIR, "conformance_bundle_parent_rev_0004.json")
    );
    const receipt = loadReceipt(
      join(VECTORS_DIR, "conformance_receipt_parent_rev_0004.json")
    );

    await testParity(bundle, receipt, "0004");
  });

  it("Vector 0005: Child bundle in revision chain", async () => {
    const bundle = loadBundle(
      join(VECTORS_DIR, "conformance_bundle_child_rev_0005.json")
    );
    const receipt = loadReceipt(
      join(VECTORS_DIR, "conformance_receipt_child_rev_0005.json")
    );

    await testParity(bundle, receipt, "0005");
  });

  it("Detects bundle hash mutation (negative test)", async () => {
    const bundle = loadBundle(
      join(VECTORS_DIR, "conformance_bundle_rb_v1_minimal_0001.json")
    );
    const receipt = loadReceipt(
      join(VECTORS_DIR, "conformance_receipt_v1_minimal_0001.json")
    );

    // Mutate bundle: change one byte in a committed leaf
    if (bundle.query && typeof bundle.query === "object") {
      const query = bundle.query as Record<string, unknown>;
      if (query.user_query && typeof query.user_query === "string") {
        // Mutate the user_query string
        query.user_query = query.user_query + "X"; // Add one character
      }
    }

    const nodeResult = verifyReceipt(bundle, receipt);
    const browserResult = await verifyReceiptBrowser(bundle, receipt);

    // Both should detect the mutation
    expect(browserResult.ok).toBe(nodeResult.ok);
    expect(browserResult.ok).toBe(false);
    expect(browserResult.errors.length).toBeGreaterThan(0);
    expect(nodeResult.errors.length).toBeGreaterThan(0);

    // Both should mention bundle hash or merkle root mismatch
    const nodeErrorText = nodeResult.errors.join(" ").toLowerCase();
    const browserErrorText = browserResult.errors.join(" ").toLowerCase();
    expect(
      browserErrorText.includes("bundle hash") || browserErrorText.includes("merkle root")
    ).toBe(true);
    expect(
      nodeErrorText.includes("bundle hash") || nodeErrorText.includes("merkle root")
    ).toBe(true);
  });
});
