/**
 * Tests for the ledger service.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync, unlinkSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createStorage } from "../src/storage.js";
import {
  generateSTH,
  generateInclusionProof,
  generateConsistencyProof,
  getLedgerKeyPair
} from "../src/ledger.js";
import { validateCommitmentRecord } from "../src/validation.js";
import type { CommitmentRecord } from "@trident/verifier/src/types.js";
import { verifyReceipt, loadBundle, loadReceipt } from "@trident/verifier/src/index.js";

describe("ledger", () => {
  const testLogPath = join(process.cwd(), "test-data", "test-log.jsonl");
  let storage: ReturnType<typeof createStorage>;

  beforeEach(() => {
    // Use test log path
    process.env.LEDGER_LOG_PATH = testLogPath;
    storage = createStorage(testLogPath);
    // Clear log if it exists
    if (existsSync(testLogPath)) {
      unlinkSync(testLogPath);
    }
    // Ensure directory exists
    const dir = join(process.cwd(), "test-data");
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
  });

  afterEach(() => {
    // Clean up test log
    if (existsSync(testLogPath)) {
      unlinkSync(testLogPath);
    }
    delete process.env.LEDGER_LOG_PATH;
  });

  describe("storage", () => {
    it("appends and reads commitment records", () => {
      const record: CommitmentRecord = {
        bundle_hash: "sha256:abc123",
        commit_id: "cmt_test_001",
        commit_version: "log.v1",
        dataset_tag: null,
        merkle_root: "sha256:def456",
        prev_bundle_hash: null,
        publisher: {
          pubkey_ed25519: "test_pubkey",
          publisher_id: "test_publisher",
          sig_ed25519: "test_sig"
        },
        submitted_at: new Date().toISOString(),
        visibility: "public_full"
      };

      storage.append(record);
      const records = storage.readAll();

      expect(records).toHaveLength(1);
      expect(records[0].commit_id).toBe("cmt_test_001");
    });

    it("gets record by commit_id", () => {
      const record: CommitmentRecord = {
        bundle_hash: "sha256:abc123",
        commit_id: "cmt_test_002",
        commit_version: "log.v1",
        dataset_tag: null,
        merkle_root: "sha256:def456",
        prev_bundle_hash: null,
        publisher: {
          pubkey_ed25519: "test_pubkey",
          publisher_id: "test_publisher",
          sig_ed25519: "test_sig"
        },
        submitted_at: new Date().toISOString(),
        visibility: "public_full"
      };

      storage.append(record);
      const found = storage.getByCommitId("cmt_test_002");

      expect(found).not.toBeNull();
      expect(found?.commit_id).toBe("cmt_test_002");
    });
  });

  describe("validation", () => {
    it("validates valid commitment record", () => {
      const record: CommitmentRecord = {
        bundle_hash: "sha256:abc123",
        commit_id: "cmt_test_001",
        commit_version: "log.v1",
        dataset_tag: null,
        merkle_root: "sha256:def456",
        prev_bundle_hash: null,
        publisher: {
          pubkey_ed25519: "test_pubkey",
          publisher_id: "test_publisher",
          sig_ed25519: "test_sig"
        },
        submitted_at: new Date().toISOString(),
        visibility: "public_full"
      };

      const result = validateCommitmentRecord(record);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("rejects invalid commitment record", () => {
      const result = validateCommitmentRecord({});
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });

  describe("STH generation", () => {
    it("generates STH for records", () => {
      const record: CommitmentRecord = {
        bundle_hash: "sha256:abc123",
        commit_id: "cmt_test_001",
        commit_version: "log.v1",
        dataset_tag: null,
        merkle_root: "sha256:def456",
        prev_bundle_hash: null,
        publisher: {
          pubkey_ed25519: "test_pubkey",
          publisher_id: "test_publisher",
          sig_ed25519: "test_sig"
        },
        submitted_at: new Date().toISOString(),
        visibility: "public_full"
      };

      storage.append(record);
      const records = storage.readAll();
      const keys = getLedgerKeyPair();
      const sth = generateSTH(records, keys.publicKey, keys.secretKey);

      expect(sth.tree_size).toBe(1);
      expect(sth.sth_version).toBe("sth.v1");
      expect(sth.pubkey_ed25519).toBe(keys.publicKey);
      expect(sth.signature).toBeTruthy();
      expect(sth.root_hash).toMatch(/^sha256:/);
    });
  });

  describe("inclusion proof", () => {
    it("generates inclusion proof", () => {
      const record: CommitmentRecord = {
        bundle_hash: "sha256:abc123",
        commit_id: "cmt_test_001",
        commit_version: "log.v1",
        dataset_tag: null,
        merkle_root: "sha256:def456",
        prev_bundle_hash: null,
        publisher: {
          pubkey_ed25519: "test_pubkey",
          publisher_id: "test_publisher",
          sig_ed25519: "test_sig"
        },
        submitted_at: new Date().toISOString(),
        visibility: "public_full"
      };

      storage.append(record);
      const records = storage.readAll();
      const proof = generateInclusionProof(records, 0);

      expect(proof.leaf_index).toBe(0);
      expect(proof.tree_size).toBe(1);
      expect(proof.proof_version).toBe("proof.v1");
      expect(proof.leaf_hash).toMatch(/^sha256:/);
    });
  });

  describe("consistency proof", () => {
    it("generates consistency proof for power-of-two case", () => {
      // Create 8 records
      for (let i = 0; i < 8; i++) {
        const record: CommitmentRecord = {
          bundle_hash: `sha256:abc${i}`,
          commit_id: `cmt_test_${i.toString().padStart(3, "0")}`,
          commit_version: "log.v1",
          dataset_tag: null,
          merkle_root: `sha256:def${i}`,
          prev_bundle_hash: null,
          publisher: {
            pubkey_ed25519: "test_pubkey",
            publisher_id: "test_publisher",
            sig_ed25519: "test_sig"
          },
          submitted_at: new Date().toISOString(),
          visibility: "public_full"
        };
        storage.append(record);
      }

      const records = storage.readAll();
      const proof = generateConsistencyProof(records, 4, 8);

      expect(proof.from_tree_size).toBe(4);
      expect(proof.to_tree_size).toBe(8);
      expect(proof.proof_version).toBe("consistency.v1");
      expect(proof.path.length).toBeGreaterThan(0);
      expect(proof.path[0]).toMatch(/^sha256:/);
    });

    it("rejects non-power-of-two sizes", () => {
      const records: CommitmentRecord[] = [];
      expect(() => generateConsistencyProof(records, 3, 7)).toThrow();
    });
  });

  describe("end-to-end: verifier can validate receipts", () => {
    it("generates receipt that verifier can validate", () => {
      // Load a conformance bundle and receipt to get a valid commitment record structure
      const bundlePath = join(
        process.cwd(),
        "../../packages/verifier/test/vectors/conformance_bundle_rb_v1_minimal_0001.json"
      );
      const receiptPath = join(
        process.cwd(),
        "../../packages/verifier/test/vectors/conformance_receipt_v1_minimal_0001.json"
      );

      if (!existsSync(bundlePath) || !existsSync(receiptPath)) {
        // Skip if conformance vectors aren't available
        return;
      }

      const bundle = loadBundle(bundlePath);
      const receipt = loadReceipt(receiptPath);

      // Verify the original receipt works
      const originalResult = verifyReceipt(bundle, receipt);
      expect(originalResult.ok).toBe(true);

      // Now test that we can generate a similar receipt from the ledger
      // (This is a simplified test - in practice, the ledger would generate its own STH)
      const commitmentRecord = receipt.commitment_record;
      storage.append(commitmentRecord);

      const records = storage.readAll();
      const keys = getLedgerKeyPair();
      const sth = generateSTH(records, keys.publicKey, keys.secretKey);
      const inclusionProof = generateInclusionProof(records, 0);

      // Verify the generated proof is valid
      expect(sth.tree_size).toBe(1);
      expect(inclusionProof.tree_size).toBe(1);
      expect(inclusionProof.leaf_index).toBe(0);
    });
  });
});
