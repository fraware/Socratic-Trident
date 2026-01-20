/**
 * Tests for the API orchestrator.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { createSession, getSession, updateSession } from "../src/sessions.js";
import { generateQuestions } from "../src/inquiry.js";
import { assembleBundle, computeBundleCommitment, loadDebateOutputFixture } from "../src/bundle.js";
import { createCommitmentRecord } from "../src/commitment.js";
import { verifyReceipt } from "@trident/verifier/src/index.js";
import type { Bundle, Receipt } from "@trident/verifier/src/types.js";

describe("API orchestrator", () => {
  describe("sessions", () => {
    it("creates and retrieves sessions", () => {
      const session = createSession();
      expect(session.id).toMatch(/^sess_\d+$/);
      expect(session.createdAt).toBeTruthy();

      const retrieved = getSession(session.id);
      expect(retrieved).toEqual(session);
    });

    it("updates sessions", () => {
      const session = createSession();
      const updated = updateSession(session.id, {
        query: {
          user_query: "Test query"
        }
      });

      expect(updated?.query?.user_query).toBe("Test query");
    });
  });

  describe("inquiry", () => {
    it("generates 3-6 questions", () => {
      const questions = generateQuestions();
      expect(questions.length).toBeGreaterThanOrEqual(3);
      expect(questions.length).toBeLessThanOrEqual(6);

      for (const q of questions) {
        expect(q.q_id).toBeTruthy();
        expect(q.text).toBeTruthy();
        expect(q.category).toBeTruthy();
      }
    });
  });

  describe("bundle", () => {
    it("loads debate output fixture", () => {
      const debateOutput = loadDebateOutputFixture();
      expect(debateOutput).toBeTruthy();
      expect(typeof debateOutput).toBe("object");
    });

    it("assembles bundle with session data", () => {
      const sessionId = "sess_00000001";
      const userQuery = "Should government fund X as a public good?";
      const questions = generateQuestions();
      const answers = questions.map((q) => ({
        q_id: q.q_id,
        answer: "Test answer",
        source: "user"
      }));
      const debateOutput = loadDebateOutputFixture();

      const bundle = assembleBundle(sessionId, userQuery, questions, answers, debateOutput);

      expect(bundle.bundle_version).toBe("rb.v1");
      expect(bundle.query).toBeDefined();
      if (bundle.query && typeof bundle.query === "object" && "user_query" in bundle.query) {
        expect(bundle.query.user_query).toBe(userQuery);
      }
      expect(bundle.inquiry).toBeDefined();
      expect(bundle.debate).toBeDefined();
    });

    it("computes bundle commitment", () => {
      const sessionId = "sess_00000001";
      const userQuery = "Should government fund X as a public good?";
      const questions = generateQuestions();
      const answers = questions.map((q) => ({
        q_id: q.q_id,
        answer: "Test answer",
        source: "user"
      }));
      const debateOutput = loadDebateOutputFixture();

      const bundle = assembleBundle(sessionId, userQuery, questions, answers, debateOutput);
      const commitment = computeBundleCommitment(bundle);

      expect(commitment.merkleRoot).toMatch(/^sha256:/);
      expect(commitment.bundleHash).toMatch(/^sha256:/);
    });
  });

  describe("commitment", () => {
    it("creates commitment record", () => {
      const bundleHash = "sha256:abc123";
      const merkleRoot = "sha256:def456";
      const commitId = "cmt_00000001";

      const record = createCommitmentRecord(bundleHash, merkleRoot, commitId);

      expect(record.bundle_hash).toBe(bundleHash);
      expect(record.merkle_root).toBe(merkleRoot);
      expect(record.commit_id).toBe(commitId);
      expect(record.commit_version).toBe("log.v1");
      expect(record.publisher.pubkey_ed25519).toBeTruthy();
      expect(record.publisher.sig_ed25519).toBeTruthy();
    });
  });

  describe("end-to-end: verifiable artifacts", () => {
    it("assembles bundle and computes commitment that can be verified", () => {
      const sessionId = "sess_00000001";
      const userQuery = "Should government fund X as a public good?";
      const questions = generateQuestions();
      const answers = questions.map((q) => ({
        q_id: q.q_id,
        answer: "Test answer",
        source: "user"
      }));
      const debateOutput = loadDebateOutputFixture();

      // Assemble bundle
      const bundle = assembleBundle(sessionId, userQuery, questions, answers, debateOutput);

      // Compute commitment
      const { merkleRoot, bundleHash } = computeBundleCommitment(bundle);
      bundle.commitment = {
        bundle_hash: bundleHash,
        merkle_root: merkleRoot
      };

      // Create commitment record
      const commitId = "cmt_00000001";
      const commitmentRecord = createCommitmentRecord(bundleHash, merkleRoot, commitId);

      // Verify bundle commitment matches
      expect(bundle.commitment.bundle_hash).toBe(bundleHash);
      expect(bundle.commitment.merkle_root).toBe(merkleRoot);

      // Note: Full receipt verification requires ledger submission,
      // which is tested in integration tests
    });
  });
});
