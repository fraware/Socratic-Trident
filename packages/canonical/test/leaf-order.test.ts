/**
 * Test that leaf order matches conformance vector exactly.
 * This ensures COMMITTED_LEAF_PATHS_ORDERED is explicit, immutable, and matches the authoritative conformance vectors.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { COMMITTED_LEAF_PATHS_ORDERED } from "../../spec/invariants.js";
import { leafHash, bundleMerkleRoot, bundleHash } from "../src/index.js";
import { jcs } from "../src/jcs.js";
import { formatHash } from "../src/sha256.js";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const VECTORS_DIR = join(__dirname, "../../verifier/test/vectors");

/**
 * Extract value from nested object using JSON Pointer-style path.
 */
function getValueByPath(obj: any, path: string): unknown {
  if (!path.startsWith("/")) {
    throw new Error(`Path must start with /: ${path}`);
  }
  const parts = path.slice(1).split("/");
  let current: any = obj;
  for (const part of parts) {
    if (current === null || current === undefined) {
      throw new Error(`Cannot access ${part} in null/undefined at path ${path}`);
    }
    if (typeof current !== "object") {
      throw new Error(`Cannot access ${part} in non-object at path ${path}`);
    }
    current = current[part];
  }
  return current;
}

describe("leaf order consistency", () => {
  it("COMMITTED_LEAF_PATHS_ORDERED matches conformance vector 0001 path order exactly", () => {
    // Load conformance vector to get the expected order
    const vectorPath = join(
      VECTORS_DIR,
      "conformance_vector_tv_rb_v1_minimal_0001.json"
    );
    const vector = JSON.parse(readFileSync(vectorPath, "utf8"));

    // Extract paths from conformance vector in order
    const expectedPaths = vector.bundle_required_leaves_sorted.map(
      (leaf: { path: string }) => leaf.path
    );

    // Verify COMMITTED_LEAF_PATHS_ORDERED matches exactly (order matters!)
    expect([...COMMITTED_LEAF_PATHS_ORDERED]).toEqual(expectedPaths);
  });

  it("recomputes leaf canonical strings and hashes in COMMITTED_LEAF_PATHS_ORDERED order and matches vector 0001", () => {
    // Load bundle and vector
    const bundlePath = join(
      VECTORS_DIR,
      "conformance_bundle_rb_v1_minimal_0001.json"
    );
    const vectorPath = join(
      VECTORS_DIR,
      "conformance_vector_tv_rb_v1_minimal_0001.json"
    );
    const bundle = JSON.parse(readFileSync(bundlePath, "utf8"));
    const vector = JSON.parse(readFileSync(vectorPath, "utf8"));

    // Extract expected values from vector
    const expectedLeaves = vector.bundle_required_leaves_sorted as Array<{
      path: string;
      canonical: string;
      leaf_hash: string;
    }>;
    const expectedMerkleRoot = vector.merkle_root.replace("sha256:", "");
    const expectedBundleHash = vector.bundle_hash.replace("sha256:", "");

    // Recompute leaf canonical strings and hashes in COMMITTED_LEAF_PATHS_ORDERED order
    const recomputedLeaves: Array<{
      path: string;
      canonical: string;
      leaf_hash: string;
    }> = [];
    const leafHashesInOrder: Buffer[] = [];

    for (const path of COMMITTED_LEAF_PATHS_ORDERED) {
      const value = getValueByPath(bundle, path);
      const canonical = jcs(value);
      const hash = leafHash(path, value);
      const hashHex = hash.toString("hex");

      recomputedLeaves.push({
        path,
        canonical,
        leaf_hash: `sha256:${hashHex}`
      });
      leafHashesInOrder.push(hash);
    }

    // Verify each leaf matches the vector exactly
    expect(recomputedLeaves.length).toBe(expectedLeaves.length);
    for (let i = 0; i < recomputedLeaves.length; i++) {
      const recomputed = recomputedLeaves[i];
      const expected = expectedLeaves[i];

      expect(recomputed.path).toBe(expected.path);
      expect(recomputed.canonical).toBe(expected.canonical);
      expect(recomputed.leaf_hash).toBe(expected.leaf_hash);
    }

    // Verify merkle root matches
    const computedMerkleRoot = bundleMerkleRoot(leafHashesInOrder);
    expect(computedMerkleRoot.toString("hex")).toBe(expectedMerkleRoot);

    // Verify bundle hash matches
    const computedBundleHash = bundleHash(computedMerkleRoot);
    expect(computedBundleHash.toString("hex")).toBe(expectedBundleHash);

    // Verify formatted hashes match
    expect(formatHash(computedMerkleRoot.toString("hex"))).toBe(vector.merkle_root);
    expect(formatHash(computedBundleHash.toString("hex"))).toBe(vector.bundle_hash);
  });

  it("COMMITTED_LEAF_PATHS_ORDERED order is immutable (no accidental reordering)", () => {
    // This test ensures that if someone accidentally changes the order,
    // the test will fail. The order must match the conformance vector exactly.
    const expectedOrder = [
      "/debate/debate_config",
      "/debate/debate_output",
      "/display/what_user_saw",
      "/evidence_context/pack",
      "/inquiry/answers",
      "/inquiry/questions",
      "/privacy/redaction_manifest",
      "/query",
      "/revision"
    ];
    expect([...COMMITTED_LEAF_PATHS_ORDERED]).toEqual(expectedOrder);
  });
});
