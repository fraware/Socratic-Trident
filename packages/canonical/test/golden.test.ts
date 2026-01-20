import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  leafHash,
  bundleMerkleRoot,
  bundleHash
} from "../src/merkle.js";
import { formatHash } from "../src/sha256.js";
// Import COMMITTED_LEAF_PATHS directly (inline for now since spec package doesn't export it yet)
const COMMITTED_LEAF_PATHS = [
  "/query",
  "/inquiry/questions",
  "/inquiry/answers",
  "/debate/debate_config",
  "/debate/debate_output",
  "/evidence_context/pack",
  "/display/what_user_saw",
  "/revision",
  "/privacy/redaction_manifest"
] as const;

/**
 * Golden test: recompute bundle merkle root + bundle hash from
 * conformance_bundle_rb_v1_minimal_0001.json and match against
 * conformance_vector_tv_rb_v1_minimal_0001.json
 */
describe("Golden test: conformance_bundle_rb_v1_minimal_0001", () => {
  const vectorsDir = join(import.meta.dirname, "../../verifier/test/vectors");
  const bundlePath = join(vectorsDir, "conformance_bundle_rb_v1_minimal_0001.json");
  const vectorPath = join(vectorsDir, "conformance_vector_tv_rb_v1_minimal_0001.json");

  it("recomputes bundle merkle root and hash correctly", () => {
    const bundleJson = JSON.parse(readFileSync(bundlePath, "utf8"));
    const vectorJson = JSON.parse(readFileSync(vectorPath, "utf8"));

    // Extract expected values from vector
    const expectedMerkleRoot = vectorJson.merkle_root.replace("sha256:", "");
    const expectedBundleHash = vectorJson.bundle_hash.replace("sha256:", "");

    // Extract canonical values from vector (they're already sorted by path)
    const requiredLeaves = vectorJson.bundle_required_leaves_sorted as Array<{
      path: string;
      canonical: string;
      leaf_hash: string;
    }>;

    // Verify we have all required paths
    const pathsInVector = requiredLeaves.map((l) => l.path);
    for (const requiredPath of COMMITTED_LEAF_PATHS) {
      expect(pathsInVector).toContain(requiredPath);
    }

    // Compute leaf hashes from bundle JSON
    const leafHashes: Buffer[] = [];
    const leafHashesByPath: Record<string, Buffer> = {};

    for (const leaf of requiredLeaves) {
      // Extract value from bundle using JSON Pointer-style path
      const value = getValueByPath(bundleJson, leaf.path);
      const computedHash = leafHash(leaf.path, value);
      const expectedHashHex = leaf.leaf_hash.replace("sha256:", "");

      // Verify leaf hash matches
      expect(computedHash.toString("hex")).toBe(expectedHashHex);
      leafHashes.push(computedHash);
      leafHashesByPath[leaf.path] = computedHash;
    }

    // Use the exact order from the vector (already lexicographically sorted)
    const sortedLeafHashes = requiredLeaves.map((leaf) => {
      return leafHashesByPath[leaf.path];
    });

    // Compute merkle root
    const computedMerkleRoot = bundleMerkleRoot(sortedLeafHashes);
    expect(computedMerkleRoot.toString("hex")).toBe(expectedMerkleRoot);

    // Compute bundle hash
    const computedBundleHash = bundleHash(computedMerkleRoot);
    expect(computedBundleHash.toString("hex")).toBe(expectedBundleHash);

    // Verify formatted hashes match
    expect(formatHash(computedMerkleRoot.toString("hex"))).toBe(vectorJson.merkle_root);
    expect(formatHash(computedBundleHash.toString("hex"))).toBe(vectorJson.bundle_hash);
  });
});

/**
 * Extract value from nested object using JSON Pointer-style path.
 * Paths like "/query" or "/inquiry/questions" are supported.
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

