import { describe, it, expect } from "vitest";
import {
  leafHash,
  bundleNode,
  bundleMerkleRoot,
  bundleHash,
  merkleRoot,
  merkleProof,
  verifyProof
} from "../src/merkle.js";
import { sha256Hex } from "../src/sha256.js";

describe("Merkle tree operations", () => {
  describe("leafHash", () => {
    it("computes leaf hash with correct prefix", () => {
      const hash = leafHash("/test/path", { value: 42 });
      expect(hash).toBeInstanceOf(Buffer);
      expect(hash.length).toBe(32); // SHA-256 produces 32 bytes
    });

    it("produces deterministic hashes", () => {
      const hash1 = leafHash("/test", { a: 1 });
      const hash2 = leafHash("/test", { a: 1 });
      expect(hash1.equals(hash2)).toBe(true);
    });

    it("produces different hashes for different paths", () => {
      const hash1 = leafHash("/path1", { value: 1 });
      const hash2 = leafHash("/path2", { value: 1 });
      expect(hash1.equals(hash2)).toBe(false);
    });

    it("produces different hashes for different values", () => {
      const hash1 = leafHash("/path", { value: 1 });
      const hash2 = leafHash("/path", { value: 2 });
      expect(hash1.equals(hash2)).toBe(false);
    });
  });

  describe("bundleNode", () => {
    it("computes node hash from two children", () => {
      const left = Buffer.from("left", "utf8");
      const right = Buffer.from("right", "utf8");
      const node = bundleNode(left, right);
      expect(node).toBeInstanceOf(Buffer);
      expect(node.length).toBe(32);
    });

    it("is deterministic", () => {
      const left = Buffer.from("left", "utf8");
      const right = Buffer.from("right", "utf8");
      const node1 = bundleNode(left, right);
      const node2 = bundleNode(left, right);
      expect(node1.equals(node2)).toBe(true);
    });

    it("is order-sensitive", () => {
      const left = Buffer.from("left", "utf8");
      const right = Buffer.from("right", "utf8");
      const node1 = bundleNode(left, right);
      const node2 = bundleNode(right, left);
      expect(node1.equals(node2)).toBe(false);
    });
  });

  describe("merkleRoot with duplicate-last rule", () => {
    it("handles single leaf", () => {
      const leaf = Buffer.from("leaf", "utf8");
      const root = merkleRoot([leaf], bundleNode);
      expect(root.equals(leaf)).toBe(true);
    });

    it("handles two leaves", () => {
      const leaf1 = Buffer.from("leaf1", "utf8");
      const leaf2 = Buffer.from("leaf2", "utf8");
      const root = merkleRoot([leaf1, leaf2], bundleNode);
      const expected = bundleNode(leaf1, leaf2);
      expect(root.equals(expected)).toBe(true);
    });

    it("handles three leaves (duplicate-last rule)", () => {
      const leaf1 = Buffer.from("leaf1", "utf8");
      const leaf2 = Buffer.from("leaf2", "utf8");
      const leaf3 = Buffer.from("leaf3", "utf8");
      const root = merkleRoot([leaf1, leaf2, leaf3], bundleNode);

      // Level 1: (leaf1, leaf2) -> node1, (leaf3, leaf3) -> node2
      const node1 = bundleNode(leaf1, leaf2);
      const node2 = bundleNode(leaf3, leaf3);
      // Level 2: (node1, node2) -> root
      const expected = bundleNode(node1, node2);
      expect(root.equals(expected)).toBe(true);
    });

    it("handles five leaves (duplicate-last at multiple levels)", () => {
      const leaves = [
        Buffer.from("leaf1", "utf8"),
        Buffer.from("leaf2", "utf8"),
        Buffer.from("leaf3", "utf8"),
        Buffer.from("leaf4", "utf8"),
        Buffer.from("leaf5", "utf8")
      ];

      const root = merkleRoot(leaves, bundleNode);

      // Level 1: 5 leaves -> 3 nodes (duplicate last)
      const node1 = bundleNode(leaves[0], leaves[1]);
      const node2 = bundleNode(leaves[2], leaves[3]);
      const node3 = bundleNode(leaves[4], leaves[4]); // duplicate-last

      // Level 2: 3 nodes -> 2 nodes (duplicate last)
      const node4 = bundleNode(node1, node2);
      const node5 = bundleNode(node3, node3); // duplicate-last

      // Level 3: 2 nodes -> 1 root
      const expected = bundleNode(node4, node5);
      expect(root.equals(expected)).toBe(true);
    });

    it("handles empty array", () => {
      expect(() => merkleRoot([], bundleNode)).toThrow("empty tree");
    });
  });

  describe("merkleProof", () => {
    it("generates proof for first leaf in two-leaf tree", () => {
      const leaf1 = Buffer.from("leaf1", "utf8");
      const leaf2 = Buffer.from("leaf2", "utf8");
      const proof = merkleProof([leaf1, leaf2], 0, bundleNode);
      expect(proof).toHaveLength(1);
      expect(proof[0].equals(leaf2)).toBe(true);
    });

    it("generates proof for second leaf in two-leaf tree", () => {
      const leaf1 = Buffer.from("leaf1", "utf8");
      const leaf2 = Buffer.from("leaf2", "utf8");
      const proof = merkleProof([leaf1, leaf2], 1, bundleNode);
      expect(proof).toHaveLength(1);
      expect(proof[0].equals(leaf1)).toBe(true);
    });

    it("handles duplicate-last rule in proof generation", () => {
      const leaf1 = Buffer.from("leaf1", "utf8");
      const leaf2 = Buffer.from("leaf2", "utf8");
      const leaf3 = Buffer.from("leaf3", "utf8");
      const proof = merkleProof([leaf1, leaf2, leaf3], 2, bundleNode);
      // Leaf3 is last in odd level, so its sibling is itself (duplicate-last)
      expect(proof).toHaveLength(2);
      expect(proof[0].equals(leaf3)).toBe(true); // Sibling is itself
    });

    it("throws on invalid index", () => {
      const leaves = [Buffer.from("leaf1", "utf8"), Buffer.from("leaf2", "utf8")];
      expect(() => merkleProof(leaves, -1, bundleNode)).toThrow("out of bounds");
      expect(() => merkleProof(leaves, 2, bundleNode)).toThrow("out of bounds");
    });
  });

  describe("verifyProof", () => {
    it("verifies valid proof for two-leaf tree", () => {
      const leaf1 = Buffer.from("leaf1", "utf8");
      const leaf2 = Buffer.from("leaf2", "utf8");
      const root = merkleRoot([leaf1, leaf2], bundleNode);
      const proof = merkleProof([leaf1, leaf2], 0, bundleNode);

      expect(verifyProof(leaf1, root, proof, 0, 2, bundleNode)).toBe(true);
    });

    it("rejects invalid proof", () => {
      const leaf1 = Buffer.from("leaf1", "utf8");
      const leaf2 = Buffer.from("leaf2", "utf8");
      const root = merkleRoot([leaf1, leaf2], bundleNode);
      const wrongProof = [Buffer.from("wrong", "utf8")];

      expect(verifyProof(leaf1, root, wrongProof, 0, 2, bundleNode)).toBe(false);
    });

    it("verifies proof with duplicate-last rule", () => {
      const leaf1 = Buffer.from("leaf1", "utf8");
      const leaf2 = Buffer.from("leaf2", "utf8");
      const leaf3 = Buffer.from("leaf3", "utf8");
      const root = merkleRoot([leaf1, leaf2, leaf3], bundleNode);
      const proof = merkleProof([leaf1, leaf2, leaf3], 2, bundleNode);

      expect(verifyProof(leaf3, root, proof, 2, 3, bundleNode)).toBe(true);
    });

    it("rejects proof with wrong index", () => {
      const leaf1 = Buffer.from("leaf1", "utf8");
      const leaf2 = Buffer.from("leaf2", "utf8");
      const root = merkleRoot([leaf1, leaf2], bundleNode);
      const proof = merkleProof([leaf1, leaf2], 0, bundleNode);

      // Proof is for index 0, but we're verifying index 1
      expect(verifyProof(leaf2, root, proof, 1, 2, bundleNode)).toBe(false);
    });

    it("rejects proof with wrong root", () => {
      const leaf1 = Buffer.from("leaf1", "utf8");
      const leaf2 = Buffer.from("leaf2", "utf8");
      const root = merkleRoot([leaf1, leaf2], bundleNode);
      const proof = merkleProof([leaf1, leaf2], 0, bundleNode);
      const wrongRoot = Buffer.from("wrong", "utf8");

      expect(verifyProof(leaf1, wrongRoot, proof, 0, 2, bundleNode)).toBe(false);
    });
  });

  describe("bundleHash", () => {
    it("computes bundle hash from merkle root", () => {
      const leaf1 = Buffer.from("leaf1", "utf8");
      const leaf2 = Buffer.from("leaf2", "utf8");
      const merkleRoot = bundleMerkleRoot([leaf1, leaf2]);
      const hash = bundleHash(merkleRoot);
      expect(hash).toBeInstanceOf(Buffer);
      expect(hash.length).toBe(32);
    });

    it("produces different hash for different roots", () => {
      const root1 = Buffer.from("root1", "utf8");
      const root2 = Buffer.from("root2", "utf8");
      const hash1 = bundleHash(root1);
      const hash2 = bundleHash(root2);
      expect(hash1.equals(hash2)).toBe(false);
    });
  });
});

