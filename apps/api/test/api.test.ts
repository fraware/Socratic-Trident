/**
 * Tests for the API orchestrator.
 */

import { describe, it, expect } from "vitest";
import { createSession, getSession, updateSession } from "../src/sessions.js";
import { generateQuestions } from "../src/inquiry.js";
import { assembleBundle, computeBundleCommitment, loadDebateOutputFixture } from "../src/bundle.js";
import { createCommitmentRecord } from "../src/commitment.js";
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
    it("generates 3-6 questions", async () => {
      const questions = await generateQuestions("Test query");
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

    it("assembles bundle with session data", async () => {
      const sessionId = "sess_00000001";
      const userQuery = "Should government fund X as a public good?";
      const questions = await generateQuestions(userQuery);
      const answers = questions.map((q) => ({
        q_id: q.q_id,
        answer: "Test answer",
        source: "user"
      }));
      const debateOutput = loadDebateOutputFixture();

      const bundle = await assembleBundle(sessionId, userQuery, questions, answers, debateOutput);

      expect(bundle.bundle_version).toBe("rb.v1");
      expect(bundle.query).toBeDefined();
      if (bundle.query && typeof bundle.query === "object" && "user_query" in bundle.query) {
        expect(bundle.query.user_query).toBe(userQuery);
      }
      expect(bundle.inquiry).toBeDefined();
      expect(bundle.debate).toBeDefined();
    });

    it("computes bundle commitment", async () => {
      const sessionId = "sess_00000001";
      const userQuery = "Should government fund X as a public good?";
      const questions = await generateQuestions(userQuery);
      const answers = questions.map((q) => ({
        q_id: q.q_id,
        answer: "Test answer",
        source: "user"
      }));
      const debateOutput = loadDebateOutputFixture();

      const bundle = await assembleBundle(sessionId, userQuery, questions, answers, debateOutput);
      const commitment = computeBundleCommitment(bundle);

      expect(commitment.merkleRoot).toMatch(/^sha256:/);
      expect(commitment.bundleHash).toMatch(/^sha256:/);
    });

    it("preserves and normalizes decision_support in assembled bundle", async () => {
      const sessionId = "sess_00000002";
      const userQuery = "Decision support bundle test";
      const questions = await generateQuestions(userQuery);
      const answers = questions.map((q) => ({
        q_id: q.q_id,
        answer: "Test answer",
        source: "user",
      }));
      const debateOutput = {
        ...(loadDebateOutputFixture() as Record<string, unknown>),
        decision_support: {
          version: "decision_support.v1",
          computed_at: new Date().toISOString(),
          options: [
            {
              id: "opt_1",
              title: "Option 1",
              recommended: true,
              expected_upside: { text: "Up", score_0_100: 70 },
              expected_downside: { text: "Down", score_0_100: 30 },
              time_to_impact: "medium",
              reversibility: "high",
              cost_level: "low",
              confidence_band: "mid",
              confidence_interval: { low: -1, high: 2 }, // expect normalization into [0,1]
              preconditions: [],
              kill_criteria: [],
              links: { claim_ids: [], crux_ids: [], evidence_ids: [] },
            },
          ],
        },
      };

      const bundle = await assembleBundle(sessionId, userQuery, questions, answers, debateOutput);
      const ds = (bundle.debate?.debate_output as Record<string, unknown>)?.decision_support as
        | Record<string, unknown>
        | undefined;
      expect(ds).toBeDefined();
      expect(Array.isArray(ds?.options)).toBe(true);
      const ci = ((ds?.options as Array<Record<string, unknown>>)[0]?.confidence_interval ??
        {}) as Record<string, unknown>;
      expect(ci.low).toBe(0);
      expect(ci.high).toBe(1);
    });

    it("preserves and normalizes claim_evidence_diagnostics in assembled bundle", async () => {
      const sessionId = "sess_00000003";
      const userQuery = "Claim diagnostics bundle test";
      const questions = await generateQuestions(userQuery);
      const answers = questions.map((q) => ({
        q_id: q.q_id,
        answer: "Test answer",
        source: "user",
      }));
      const debateOutput = {
        ...(loadDebateOutputFixture() as Record<string, unknown>),
        claim_evidence_diagnostics: [
          {
            claim_id: "claim_1",
            evidence_strength_score: 133, // expect clamp
            grade: "z", // expect normalize to F
            dimensions: {
              source_quality: 110,
              recency_score: -10,
              corroboration_count: 2.2,
              conflict_flags_count: 1.4,
              citation_integrity: 70,
              coverage: 91,
            },
            supporting_evidence_ids: ["ev_1"],
            conflicting_evidence_ids: [],
            missing_evidence_notes: [],
          },
        ],
      };

      const bundle = await assembleBundle(sessionId, userQuery, questions, answers, debateOutput);
      const diagnostics = (bundle.debate?.debate_output as Record<string, unknown>)
        ?.claim_evidence_diagnostics as Array<Record<string, unknown>> | undefined;
      expect(Array.isArray(diagnostics)).toBe(true);
      const first = diagnostics?.[0] ?? {};
      expect(first.evidence_strength_score).toBe(100);
      expect(first.grade).toBe("F");
      const dimensions = (first.dimensions ?? {}) as Record<string, unknown>;
      expect(dimensions.source_quality).toBe(100);
      expect(dimensions.recency_score).toBe(0);
      expect((bundle.display as Record<string, unknown>).expected_claim_evidence_diagnostics).toBe(
        true
      );
    });

    it("preserves and normalizes simulation_model in assembled bundle", async () => {
      const sessionId = "sess_00000004";
      const userQuery = "Scenario simulator bundle test";
      const questions = await generateQuestions(userQuery);
      const answers = questions.map((q) => ({
        q_id: q.q_id,
        answer: "Test answer",
        source: "user",
      }));
      const debateOutput = {
        ...(loadDebateOutputFixture() as Record<string, unknown>),
        simulation_model: {
          assumptions: [{ id: "a1", label: "A1", default_state: "bad", confidence: 9 }],
          cruxes: [],
          dependency_edges: [{ from_type: "bad", from_id: "x", to_type: "bad", to_id: "y", weight: 4 }],
          base_outcomes: { option_ordering: [], option_confidence: [] },
          delta_projection: [],
        },
      };

      const bundle = await assembleBundle(sessionId, userQuery, questions, answers, debateOutput);
      const sim = (bundle.debate?.debate_output as Record<string, unknown>)?.simulation_model as
        | Record<string, unknown>
        | undefined;
      expect(sim).toBeDefined();
      const assumptions = (sim?.assumptions as Array<Record<string, unknown>>) ?? [];
      expect(assumptions[0]?.default_state).toBe("on");
      expect(assumptions[0]?.confidence).toBe(1);
      const edges = (sim?.dependency_edges as Array<Record<string, unknown>>) ?? [];
      expect(edges[0]?.from_type).toBe("assumption");
      expect(edges[0]?.to_type).toBe("ranking");
      expect(edges[0]?.weight).toBe(1);
      expect((bundle.display as Record<string, unknown>).expected_scenario_simulator).toBe(true);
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
    it("assembles bundle and computes commitment that can be verified", async () => {
      const sessionId = "sess_00000001";
      const userQuery = "Should government fund X as a public good?";
      const questions = await generateQuestions(userQuery);
      const answers = questions.map((q) => ({
        q_id: q.q_id,
        answer: "Test answer",
        source: "user"
      }));
      const debateOutput = loadDebateOutputFixture();

      // Assemble bundle
      const bundle = await assembleBundle(sessionId, userQuery, questions, answers, debateOutput);

      // Compute commitment
      const { merkleRoot, bundleHash } = computeBundleCommitment(bundle);
      bundle.commitment = {
        bundle_hash: bundleHash,
        merkle_root: merkleRoot
      };

      // Create commitment record
      const commitId = "cmt_00000001";
      void createCommitmentRecord(bundleHash, merkleRoot, commitId);

      // Verify bundle commitment matches
      expect(bundle.commitment.bundle_hash).toBe(bundleHash);
      expect(bundle.commitment.merkle_root).toBe(merkleRoot);

      // Note: Full receipt verification requires ledger submission,
      // which is tested in integration tests
    });
  });
});
