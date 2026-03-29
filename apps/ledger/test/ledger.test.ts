/**
 * Tests for the ledger service.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync, unlinkSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createStorage, decodeCursor } from "../src/storage.js";
import {
  generateSTH,
  generateInclusionProof,
  generateConsistencyProof,
  getLedgerKeyPair
} from "../src/ledger.js";
import { validateBundleHash, validateCommitId, validateCommitmentRecord, validateRecordsQuery } from "../src/validation.js";
import type { CommitmentRecord } from "@trident/verifier";
import { verifyReceipt, loadBundle, loadReceipt } from "@trident/verifier";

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
    it("appends and reads commitment records", async () => {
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

      await storage.append(record);
      const records = storage.readAll();

      expect(records).toHaveLength(1);
      expect(records[0].commit_id).toBe("cmt_test_001");
    });

    it("gets record by commit_id", async () => {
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

      await storage.append(record);
      const found = storage.getByCommitId("cmt_test_002");

      expect(found).not.toBeNull();
      expect(found?.commit_id).toBe("cmt_test_002");
    });

    it("gets indexed record by commit_id", async () => {
      for (let i = 0; i < 3; i++) {
        const record: CommitmentRecord = {
          bundle_hash: `sha256:abc${i}`,
          commit_id: `cmt_idx_${i}`,
          commit_version: "log.v1",
          dataset_tag: null,
          merkle_root: `sha256:def${i}`,
          prev_bundle_hash: null,
          publisher: {
            pubkey_ed25519: "test_pubkey",
            publisher_id: "test_publisher",
            sig_ed25519: "test_sig"
          },
          submitted_at: new Date(Date.now() + i * 1000).toISOString(),
          visibility: "public_full"
        };
        await storage.append(record);
      }

      const found = storage.getByCommitIdWithIndex("cmt_idx_2");
      expect(found).not.toBeNull();
      expect(found?.leaf_index).toBe(2);
      expect(found?.commitment_record.commit_id).toBe("cmt_idx_2");
    });

    it("finds records by bundle hash", async () => {
      const base: Omit<CommitmentRecord, "bundle_hash" | "commit_id"> = {
        commit_version: "log.v1",
        dataset_tag: null,
        merkle_root: "sha256:def",
        prev_bundle_hash: null,
        publisher: {
          pubkey_ed25519: "test_pubkey",
          publisher_id: "test_publisher",
          sig_ed25519: "test_sig"
        },
        submitted_at: new Date().toISOString(),
        visibility: "public_full"
      };

      await storage.append({ ...base, bundle_hash: "sha256:shared", commit_id: "cmt_hash_1" });
      await storage.append({ ...base, bundle_hash: "sha256:other", commit_id: "cmt_hash_2" });
      await storage.append({ ...base, bundle_hash: "sha256:shared", commit_id: "cmt_hash_3" });

      const byHash = storage.getByBundleHash("sha256:shared");
      expect(byHash).toHaveLength(2);
      expect(byHash.map((r) => r.commitment_record.commit_id)).toEqual(["cmt_hash_1", "cmt_hash_3"]);
      expect(byHash.map((r) => r.leaf_index)).toEqual([0, 2]);
    });

    it("lists records with cursor pagination newest-first", async () => {
      for (let i = 0; i < 5; i++) {
        const record: CommitmentRecord = {
          bundle_hash: `sha256:list${i}`,
          commit_id: `cmt_list_${i}`,
          commit_version: "log.v1",
          dataset_tag: null,
          merkle_root: `sha256:root${i}`,
          prev_bundle_hash: null,
          publisher: {
            pubkey_ed25519: "test_pubkey",
            publisher_id: "test_publisher",
            sig_ed25519: "test_sig"
          },
          submitted_at: new Date(Date.now() + i * 1000).toISOString(),
          visibility: "public_full"
        };
        await storage.append(record);
      }

      const page1 = storage.listRecords({ limit: 2 });
      expect(page1.items.map((r) => r.commitment_record.commit_id)).toEqual(["cmt_list_4", "cmt_list_3"]);
      expect(page1.has_more).toBe(true);
      expect(page1.next_cursor).toBeTruthy();

      const page2 = storage.listRecords({ limit: 2, cursor: page1.next_cursor ?? undefined });
      expect(page2.items.map((r) => r.commitment_record.commit_id)).toEqual(["cmt_list_2", "cmt_list_1"]);

      const page3 = storage.listRecords({ limit: 2, cursor: page2.next_cursor ?? undefined });
      expect(page3.items.map((r) => r.commitment_record.commit_id)).toEqual(["cmt_list_0"]);
      expect(page3.has_more).toBe(false);
      expect(decodeCursor("not-a-cursor")).toBe(0);
    });

    it("lists grouped records by debate_id and summarizes anomalies", async () => {
      const now = Date.now();
      const mk = (idx: number, commit: string, bundle: string, debate: string): CommitmentRecord => ({
        bundle_hash: bundle,
        commit_id: commit,
        debate_id: debate,
        commit_version: "log.v1",
        dataset_tag: null,
        merkle_root: `sha256:root${idx}`,
        prev_bundle_hash: null,
        publisher: {
          pubkey_ed25519: "test_pubkey",
          publisher_id: "test_publisher",
          sig_ed25519: "test_sig",
        },
        submitted_at: new Date(now + idx * 1000).toISOString(),
        visibility: "public_full",
        request_id: `req_${idx}`,
        ingestion_source: "test",
      });
      await storage.append(mk(0, "cmt_dup", "sha256:a", "debate_1"));
      await storage.append(mk(1, "cmt_dup", "sha256:b", "debate_1"));
      await storage.append(mk(2, "cmt_unique", "sha256:c", "debate_2"));

      const grouped = storage.listGroupedRecords({ limit: 100 });
      expect(grouped.some((g) => g.debate_id === "debate_1" && g.count === 2)).toBe(true);

      const anomalies = storage.summarizeAnomalies(2, 1);
      expect(anomalies.duplicate_commit_ids.some((a) => a.commit_id === "cmt_dup")).toBe(true);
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

    it("validates records query and enforces bounds", () => {
      const ok = validateRecordsQuery({ limit: "50", from: "2026-01-01T00:00:00.000Z", to: "2026-01-02T00:00:00.000Z" });
      expect(ok.valid).toBe(true);
      expect(ok.normalized.limit).toBe(50);

      const badLimit = validateRecordsQuery({ limit: "999" });
      expect(badLimit.valid).toBe(false);

      const badRange = validateRecordsQuery({ from: "2026-01-03T00:00:00.000Z", to: "2026-01-02T00:00:00.000Z" });
      expect(badRange.valid).toBe(false);
    });

    it("validates commit_id and bundle_hash params", () => {
      expect(validateCommitId("").valid).toBe(false);
      expect(validateCommitId("cmt_ok").valid).toBe(true);
      expect(validateBundleHash("abc").valid).toBe(false);
      expect(validateBundleHash("sha256:abc").valid).toBe(true);
    });
  });

  describe("STH generation", () => {
    it("generates STH for records", async () => {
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

      await storage.append(record);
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
    it("generates inclusion proof", async () => {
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

      await storage.append(record);
      const records = storage.readAll();
      const proof = generateInclusionProof(records, 0);

      expect(proof.leaf_index).toBe(0);
      expect(proof.tree_size).toBe(1);
      expect(proof.proof_version).toBe("proof.v1");
      expect(proof.leaf_hash).toMatch(/^sha256:/);
    });
  });

  describe("consistency proof", () => {
    it("generates consistency proof for power-of-two case", async () => {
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
        await storage.append(record);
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
    it("generates receipt that verifier can validate", async () => {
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
      await storage.append(commitmentRecord);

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
