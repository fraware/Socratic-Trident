/**
 * Integration tests for API orchestrator with ledger.
 * These tests require the ledger service to be running.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { submitToLedger, createCommitmentRecord } from "../src/commitment.js";
import { assembleBundle, computeBundleCommitment, loadDebateOutputFixture } from "../src/bundle.js";
import { generateQuestions } from "../src/inquiry.js";
import { verifyReceipt } from "@trident/verifier/src/index.js";
import type { Bundle, Receipt } from "@trident/verifier/src/types.js";

const LEDGER_URL = process.env.TRIDENT_LEDGER_BASE_URL || process.env.LEDGER_URL || "http://localhost:4001";

describe("API integration with ledger", () => {
  let ledgerAvailable = false;

  beforeAll(async () => {
    try {
      const response = await fetch(`${LEDGER_URL}/health`);
      ledgerAvailable = response.ok;
    } catch {
      ledgerAvailable = false;
    }
    if (!ledgerAvailable) {
      console.warn(`Ledger not available at ${LEDGER_URL}, skipping integration tests`);
    }
  });

  it.skipIf(() => !ledgerAvailable)(
    "end-to-end: session → inquiry answers → debate/run returns verifiable bundle+receipt",
    async () => {
      // 1. Assemble bundle
      const sessionId = "sess_test_001";
      const userQuery = "Should government fund X as a public good?";
      const questions = generateQuestions();
      const answers = questions.map((q) => ({
        q_id: q.q_id,
        answer: "Test answer",
        source: "user"
      }));
      const debateOutput = loadDebateOutputFixture();

      const bundle = assembleBundle(sessionId, userQuery, questions, answers, debateOutput);

      // 2. Compute commitment
      const { merkleRoot, bundleHash } = computeBundleCommitment(bundle);
      bundle.commitment = {
        bundle_hash: bundleHash,
        merkle_root: merkleRoot
      };

      // 3. Create commitment record
      const commitId = `cmt_${sessionId.replace("sess_", "").padStart(8, "0")}`;
      const commitmentRecord = createCommitmentRecord(bundleHash, merkleRoot, commitId);

      // 4. Submit to ledger
      const ledgerResponse = await submitToLedger(commitmentRecord, LEDGER_URL);

      // 5. Construct receipt
      const receipt: Receipt = {
        receipt_version: "receipt.v1",
        bundle_hash: bundleHash,
        commit_id: commitId,
        commitment_record: commitmentRecord,
        inclusion_proof: ledgerResponse.inclusion_proof as Receipt["inclusion_proof"],
        merkle_root: merkleRoot,
        sth: ledgerResponse.sth as Receipt["sth"],
        verifier_hints: {
          canonicalization: "RFC8785_JCS",
          hash_alg: "SHA-256",
          ledger_log_hashing: "LOGLEAF_V1/LOGNODE_V1",
          merkle_alg: "MERKLE_V1"
        }
      };

      // 6. Verify receipt
      const verificationResult = verifyReceipt(bundle, receipt);

      expect(verificationResult.ok).toBe(true);
      expect(verificationResult.errors).toHaveLength(0);
    },
    { timeout: 10000 }
  );
});
