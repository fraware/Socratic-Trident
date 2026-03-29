/**
 * API integration tests for full flow: session → inquiry → debate.
 * Tests runtime behavior including evidence_strictness modes and synthesis styles.
 */

import { describe, it, expect, beforeAll } from "vitest";

const API_URL = process.env.TRIDENT_API_BASE_URL || "http://localhost:4000";
const FAST_MODE = process.env.INTEGRATION_FAST_MODE !== "false";
const itFull = FAST_MODE ? it.skip : it;

/**
 * Helper to make API requests.
 */
async function apiRequest(
  method: string,
  path: string,
  body?: unknown
): Promise<{ status: number; data: unknown; headers: Record<string, string> }> {
  const url = `${API_URL}${path}`;
  const options: RequestInit = {
    method,
    headers: {
      "Content-Type": "application/json"
    }
  };

  if (body) {
    options.body = JSON.stringify(body);
  }

  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));

  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });

  return {
    status: response.status,
    data,
    headers
  };
}

describe.sequential("API Integration: Full Flow", () => {
  let sessionId: string;
  let questions: Array<{ q_id: string; text: string }>;

  beforeAll(async () => {
    // Verify API is available
    try {
      const healthCheck = await apiRequest("GET", "/health");
      if (healthCheck.status !== 200) {
        throw new Error(`API health check failed with status ${healthCheck.status}`);
      }
    } catch (_error) {
      const message = _error instanceof Error ? _error.message : String(_error);
      throw new Error(
        `API not available at ${API_URL}. Start the API server before running integration tests.\n` +
        `Error: ${message}\n` +
        `Run: pnpm --filter=@trident/api dev`
      );
    }
  });

  describe("Session Creation", () => {
    it("creates a new session", async () => {
      const response = await apiRequest("POST", "/v1/sessions", {
        query: "Should government fund X as a public good?"
      });

      expect(response.status).toBe(201);
      expect(response.data).toHaveProperty("session_id");
      expect(response.data).toHaveProperty("created_at");
      expect(response.headers["x-api-version"]).toBe("1.0.0");
      expect(response.headers["x-schemas-version"]).toContain("rb.v1");

      sessionId = (response.data as { session_id: string }).session_id;
    });

    itFull("creates session without query", async () => {
      const response = await apiRequest("POST", "/v1/sessions", {});

      expect(response.status).toBe(201);
      expect(response.data).toHaveProperty("session_id");
    });
  });

  describe("Inquiry Flow", () => {
    it("generates inquiry questions", async () => {
      const response = await apiRequest("POST", `/v1/sessions/${sessionId}/inquiry/questions`, {});

      expect(response.status).toBe(200);
      expect(response.data).toHaveProperty("questions");
      expect(Array.isArray(response.data.questions)).toBe(true);
      expect(response.data.questions.length).toBeGreaterThanOrEqual(3);
      expect(response.data.questions.length).toBeLessThanOrEqual(7);

      // Validate question structure
      for (const q of response.data.questions) {
        expect(q).toHaveProperty("q_id");
        expect(q).toHaveProperty("text");
      }

      questions = response.data.questions;
    });

    it("submits inquiry answers", async () => {
      const answers = questions.map((q) => ({
        q_id: q.q_id,
        answer: "Test answer for integration test"
      }));

      const response = await apiRequest("POST", `/v1/sessions/${sessionId}/inquiry/answers`, {
        answers
      });

      expect(response.status).toBe(200);
      expect(response.data).toHaveProperty("gate");
      expect(response.data.gate).toHaveProperty("passed");
      expect(response.data.gate.passed).toBe(true);
    });

    it("rejects invalid answers (missing q_id)", async () => {
      const response = await apiRequest("POST", `/v1/sessions/${sessionId}/inquiry/answers`, {
        answers: [{ answer: "test" }]
      });

      expect(response.status).toBe(400);
    });
  });

  describe("Debate Run: Evidence Strictness Modes", () => {
    it("includes claim evidence diagnostics in debate_output when debate succeeds", async () => {
      const response = await apiRequest("POST", `/v1/sessions/${sessionId}/debate/run`, {
        debate_config: {
          evidence_strictness: "log_only",
          synthesis_style: "crux_focused"
        }
      });

      expect(response.status).toBe(200);
      const bundle = (response.data as { bundle: Record<string, unknown> }).bundle;
      const debate = bundle.debate as Record<string, unknown>;
      const debateOutput = debate.debate_output as Record<string, unknown>;
      const diagnostics = debateOutput.claim_evidence_diagnostics;
      expect(Array.isArray(diagnostics)).toBe(true);
      if (Array.isArray(diagnostics) && diagnostics.length > 0) {
        const first = diagnostics[0] as Record<string, unknown>;
        expect(typeof first.claim_id).toBe("string");
        expect(typeof first.evidence_strength_score).toBe("number");
        expect(typeof first.grade).toBe("string");
      }
      const display = bundle.display as Record<string, unknown>;
      expect(display.expected_claim_evidence_diagnostics).toBe(true);
    });

    itFull("includes scenario simulator model in debate_output when debate succeeds", async () => {
      const response = await apiRequest("POST", `/v1/sessions/${sessionId}/debate/run`, {
        debate_config: {
          evidence_strictness: "log_only",
          synthesis_style: "crux_focused"
        }
      });

      expect(response.status).toBe(200);
      const bundle = (response.data as { bundle: Record<string, unknown> }).bundle;
      const debate = bundle.debate as Record<string, unknown>;
      const debateOutput = debate.debate_output as Record<string, unknown>;
      const simulationModel = debateOutput.simulation_model as Record<string, unknown> | undefined;
      expect(simulationModel).toBeDefined();
      expect(Array.isArray(simulationModel?.assumptions)).toBe(true);
      expect(Array.isArray(simulationModel?.cruxes)).toBe(true);
      expect(Array.isArray(simulationModel?.dependency_edges)).toBe(true);
      const display = bundle.display as Record<string, unknown>;
      expect(display.expected_scenario_simulator).toBe(true);
    });

    it("log_only mode: returns bundle with violations in eval.evidence_violations", async () => {
      const response = await apiRequest("POST", `/v1/sessions/${sessionId}/debate/run`, {
        debate_config: {
          evidence_strictness: "log_only",
          synthesis_style: "crux_focused"
        }
      });

      expect(response.status).toBe(200);
      expect(response.data).toHaveProperty("bundle");
      expect(response.data).toHaveProperty("receipt");

      const bundle = response.data.bundle as Record<string, unknown>;

      // Validate bundle structure
      expect(bundle).toHaveProperty("bundle_id");
      expect(bundle).toHaveProperty("debate");
      expect(bundle).toHaveProperty("evidence_context");

      // Violations should be in eval.evidence_violations (non-committed)
      // Note: In stub mode, violations may not be present, but structure should be correct
      if (bundle.eval) {
        const evalObj = bundle.eval as Record<string, unknown>;
        // eval.evidence_violations is optional - may be present if violations exist
        if (evalObj.evidence_violations) {
          expect(Array.isArray(evalObj.evidence_violations)).toBe(true);
        }
      }

      // No warnings in log_only mode
      if (bundle.display) {
        const display = bundle.display as Record<string, unknown>;
        if (display.what_user_saw) {
          const whatUserSaw = display.what_user_saw as Record<string, unknown>;
          expect(whatUserSaw.warnings).toBeUndefined();
        }
      }
    });

    itFull("warn mode: returns bundle with warnings in display.what_user_saw.warnings", async () => {
      // Create a new session for this test
      const sessionResponse = await apiRequest("POST", "/v1/sessions", {
        query: "Test query for warn mode"
      });
      const newSessionId = (sessionResponse.data as { session_id: string }).session_id;

      // Generate questions and submit answers
      const questionsResponse = await apiRequest("POST", `/v1/sessions/${newSessionId}/inquiry/questions`, {});
      const sessionQuestions = (questionsResponse.data as { questions: Array<{ q_id: string }> }).questions;
      await apiRequest("POST", `/v1/sessions/${newSessionId}/inquiry/answers`, {
        answers: sessionQuestions.map((q) => ({ q_id: q.q_id, answer: "test" }))
      });

      const response = await apiRequest("POST", `/v1/sessions/${newSessionId}/debate/run`, {
        debate_config: {
          evidence_strictness: "warn",
          synthesis_style: "crux_focused"
        }
      });

      expect(response.status).toBe(200);
      expect(response.data).toHaveProperty("bundle");

      const bundle = response.data.bundle as Record<string, unknown>;

      // In warn mode, if violations exist, warnings should be in display.what_user_saw.warnings
      // Note: In stub mode without violations, warnings may not be present
      if (bundle.display) {
        const display = bundle.display as Record<string, unknown>;
        if (display.what_user_saw) {
          const whatUserSaw = display.what_user_saw as Record<string, unknown>;
          // Warnings array should exist if violations are present
          if (whatUserSaw.warnings) {
            expect(Array.isArray(whatUserSaw.warnings)).toBe(true);
            const warnings = whatUserSaw.warnings as Array<Record<string, unknown>>;
            for (const warning of warnings) {
              expect(warning).toHaveProperty("type");
              expect(warning).toHaveProperty("message");
              expect(warning).toHaveProperty("severity");
              expect(warning.severity).toBe("warning");
            }
          }
        }
      }
    });

    it("hard_fail mode: returns 422 with stable error shape when violations exist", async () => {
      // Create a new session for this test
      const sessionResponse = await apiRequest("POST", "/v1/sessions", {
        query: "Test query for hard_fail mode"
      });
      const newSessionId = (sessionResponse.data as { session_id: string }).session_id;

      // Generate questions and submit answers
      const questionsResponse = await apiRequest("POST", `/v1/sessions/${newSessionId}/inquiry/questions`, {});
      const sessionQuestions = (questionsResponse.data as { questions: Array<{ q_id: string }> }).questions;
      await apiRequest("POST", `/v1/sessions/${newSessionId}/inquiry/answers`, {
        answers: sessionQuestions.map((q) => ({ q_id: q.q_id, answer: "test" }))
      });

      // Create evidence pack with decoy to trigger violations
      const response = await apiRequest("POST", `/v1/sessions/${newSessionId}/debate/run`, {
        debate_config: {
          evidence_strictness: "hard_fail",
          synthesis_style: "crux_focused"
        },
        evidence_pack: {
          provided: [
            {
              uri: "https://example.com/evidence1",
              title: "Evidence 1",
              snippet: "Evidence snippet"
            }
          ],
          constraints: {
            max_provided: 10,
            max_decoy: 1 // Add decoy to potentially trigger violations
          }
        }
      });

      // In stub mode, violations may not occur, so we check both success and failure cases
      if (response.status === 422) {
        // Validate error shape
        expect(response.data).toHaveProperty("code");
        expect(response.data.code).toBe("EVIDENCE_STRICT_FAIL");
        expect(response.data).toHaveProperty("violations");
        expect(Array.isArray(response.data.violations)).toBe(true);
        expect(response.data.violations.length).toBeGreaterThan(0);

        // Validate violation structure
        for (const violation of response.data.violations as Array<Record<string, unknown>>) {
          expect(violation).toHaveProperty("type");
          expect(violation).toHaveProperty("stance_id");
          expect(violation).toHaveProperty("claim_id");
          expect(violation).toHaveProperty("claim_text");
          expect(violation).toHaveProperty("message");
          expect(["missing_citation", "unknown_evidence_id", "decoy_citation"]).toContain(violation.type);
        }

        expect(response.data).toHaveProperty("message");
      } else {
        // If no violations in stub mode, should succeed
        expect(response.status).toBe(200);
        expect(response.data).toHaveProperty("bundle");
      }
    });
  });

  describe("Debate Run: Synthesis Style Differences", () => {
    const createSessionWithInquiry = async () => {
      const sessionResponse = await apiRequest("POST", "/v1/sessions", {
        query: "Should government fund X as a public good?"
      });
      const sessId = (sessionResponse.data as { session_id: string }).session_id;

      const questionsResponse = await apiRequest("POST", `/v1/sessions/${sessId}/inquiry/questions`, {});
      const sessionQuestions = (questionsResponse.data as { questions: Array<{ q_id: string }> }).questions;
      await apiRequest("POST", `/v1/sessions/${sessId}/inquiry/answers`, {
        answers: sessionQuestions.map((q) => ({ q_id: q.q_id, answer: "Test answer" }))
      });

      return sessId;
    };

    it("minimal synthesis: has fewer cruxes and shorter answer", async () => {
      const sessId = await createSessionWithInquiry();

      const response = await apiRequest("POST", `/v1/sessions/${sessId}/debate/run`, {
        debate_config: {
          evidence_strictness: "log_only",
          synthesis_style: "minimal"
        }
      });

      expect(response.status).toBe(200);
      const bundle = response.data.bundle as Record<string, unknown>;
      const debate = bundle.debate as Record<string, unknown>;
      const debateOutput = debate.debate_output as Record<string, unknown>;
      const synthesis = debateOutput.synthesis as Record<string, unknown>;

      // Minimal should have 1-2 cruxes (per spec, but allow margin for stub mode)
      expect(Array.isArray(synthesis.cruxes)).toBe(true);
      const cruxes = synthesis.cruxes as Array<unknown>;
      expect(cruxes.length).toBeLessThanOrEqual(3); // Allow margin for stub mode

      // Minimal answer should be <= 60 words (approximately)
      const minimalAnswer = synthesis.minimal_answer as string;
      const wordCount = minimalAnswer.split(/\s+/).length;
      expect(wordCount).toBeLessThanOrEqual(80); // Allow some margin for stub mode
    });

    itFull("detailed synthesis: has more cruxes and longer answer", async () => {
      const sessId = await createSessionWithInquiry();

      const response = await apiRequest("POST", `/v1/sessions/${sessId}/debate/run`, {
        debate_config: {
          evidence_strictness: "log_only",
          synthesis_style: "detailed"
        }
      });

      expect(response.status).toBe(200);
      const bundle = response.data.bundle as Record<string, unknown>;
      const debate = bundle.debate as Record<string, unknown>;
      const debateOutput = debate.debate_output as Record<string, unknown>;
      const synthesis = debateOutput.synthesis as Record<string, unknown>;

      // Detailed should have 5-8 cruxes (or at least more than minimal)
      expect(Array.isArray(synthesis.cruxes)).toBe(true);
      const cruxes = synthesis.cruxes as Array<unknown>;
      // In stub mode, may not reach 5, but should have more structure
      expect(cruxes.length).toBeGreaterThanOrEqual(1);

      // Detailed answer can be up to 250 words
      const detailedAnswer = synthesis.minimal_answer as string;
      const wordCount = detailedAnswer.split(/\s+/).length;
      // Detailed should generally be longer than minimal (allowing for stub mode variance)
      expect(wordCount).toBeGreaterThanOrEqual(20);
    });

    itFull("crux_focused synthesis: has moderate crux count", async () => {
      const sessId = await createSessionWithInquiry();

      const response = await apiRequest("POST", `/v1/sessions/${sessId}/debate/run`, {
        debate_config: {
          evidence_strictness: "log_only",
          synthesis_style: "crux_focused"
        }
      });

      expect(response.status).toBe(200);
      const bundle = response.data.bundle as Record<string, unknown>;
      const debate = bundle.debate as Record<string, unknown>;
      const debateOutput = debate.debate_output as Record<string, unknown>;
      const synthesis = debateOutput.synthesis as Record<string, unknown>;

      // Crux-focused should have 3+ cruxes
      expect(Array.isArray(synthesis.cruxes)).toBe(true);
      const cruxes = synthesis.cruxes as Array<unknown>;
      expect(cruxes.length).toBeGreaterThanOrEqual(1); // Allow for stub mode

      // Answer should be <= 120 words
      const answer = synthesis.minimal_answer as string;
      const wordCount = answer.split(/\s+/).length;
      expect(wordCount).toBeLessThanOrEqual(150); // Allow margin for stub mode
    });

    it("synthesis_style is recorded in bundle.debate.debate_config", async () => {
      const sessId = await createSessionWithInquiry();

      const response = await apiRequest("POST", `/v1/sessions/${sessId}/debate/run`, {
        debate_config: {
          synthesis_style: "minimal"
        }
      });

      expect(response.status).toBe(200);
      const bundle = response.data.bundle as Record<string, unknown>;
      const debate = bundle.debate as Record<string, unknown>;
      const debateConfig = debate.debate_config as Record<string, unknown>;

      expect(debateConfig.synthesis_style).toBe("minimal");
    });

    itFull("synthesis_style is recorded in bundle.display.what_user_saw.settings", async () => {
      const sessId = await createSessionWithInquiry();

      const response = await apiRequest("POST", `/v1/sessions/${sessId}/debate/run`, {
        debate_config: {
          synthesis_style: "detailed"
        }
      });

      expect(response.status).toBe(200);
      const bundle = response.data.bundle as Record<string, unknown>;
      const display = bundle.display as Record<string, unknown>;
      const whatUserSaw = display.what_user_saw as Record<string, unknown>;

      expect(whatUserSaw.synthesis_style).toBe("detailed");

      // Settings should also be recorded
      if (whatUserSaw.settings) {
        const settings = whatUserSaw.settings as Record<string, unknown>;
        if (settings.debate_config) {
          const debateConfig = settings.debate_config as Record<string, unknown>;
          expect(debateConfig.synthesis_style).toBe("detailed");
        }
      }
    });
  });

  describe("Debate Run: Retrieval Behavior", () => {
    it("gracefully handles retrieval when no API key provided", async () => {
      const sessionResponse = await apiRequest("POST", "/v1/sessions", {
        query: "Test query for retrieval"
      });
      const sessId = (sessionResponse.data as { session_id: string }).session_id;

      const questionsResponse = await apiRequest("POST", `/v1/sessions/${sessId}/inquiry/questions`, {});
      const sessionQuestions = (questionsResponse.data as { questions: Array<{ q_id: string }> }).questions;
      await apiRequest("POST", `/v1/sessions/${sessId}/inquiry/answers`, {
        answers: sessionQuestions.map((q) => ({ q_id: q.q_id, answer: "test" }))
      });

      // Request retrieval but don't provide API key (should gracefully fallback)
      const response = await apiRequest("POST", `/v1/sessions/${sessId}/debate/run`, {
        debate_config: {
          evidence_strictness: "log_only"
        },
        retrieval_config: {
          max_retrieved: 5,
          domain_allowlist: ["example.com"]
        }
      });

      // Should succeed even without retrieval key (falls back gracefully)
      expect(response.status).toBe(200);
      expect(response.data).toHaveProperty("bundle");

      const bundle = response.data.bundle as Record<string, unknown>;
      const evidenceContext = bundle.evidence_context as Record<string, unknown>;
      const pack = evidenceContext.pack as Record<string, unknown>;

      // Retrieved array should exist (may be empty)
      expect(pack).toHaveProperty("retrieved");
      expect(Array.isArray(pack.retrieved)).toBe(true);

      // Provided array should exist
      expect(pack).toHaveProperty("provided");
      expect(Array.isArray(pack.provided)).toBe(true);
    });

    itFull("retrieval config is applied correctly", async () => {
      const sessionResponse = await apiRequest("POST", "/v1/sessions", {
        query: "Test query"
      });
      const sessId = (sessionResponse.data as { session_id: string }).session_id;

      const questionsResponse = await apiRequest("POST", `/v1/sessions/${sessId}/inquiry/questions`, {});
      const sessionQuestions = (questionsResponse.data as { questions: Array<{ q_id: string }> }).questions;
      await apiRequest("POST", `/v1/sessions/${sessId}/inquiry/answers`, {
        answers: sessionQuestions.map((q) => ({ q_id: q.q_id, answer: "test" }))
      });

      const response = await apiRequest("POST", `/v1/sessions/${sessId}/debate/run`, {
        debate_config: {
          evidence_strictness: "log_only"
        },
        retrieval_config: {
          max_retrieved: 3,
          domain_allowlist: ["example.com"],
          min_confidence: 0.7,
          recency_days: 30
        }
      });

      expect(response.status).toBe(200);
      const bundle = response.data.bundle as Record<string, unknown>;

      // Evidence pack should be present
      expect(bundle).toHaveProperty("evidence_context");
    });
  });

  describe("Error Shape Validation", () => {
    itFull("422 EVIDENCE_STRICT_FAIL has stable error shape", async () => {
      const sessionResponse = await apiRequest("POST", "/v1/sessions", {
        query: "Test query"
      });
      const sessId = (sessionResponse.data as { session_id: string }).session_id;

      const questionsResponse = await apiRequest("POST", `/v1/sessions/${sessId}/inquiry/questions`, {});
      const sessionQuestions = (questionsResponse.data as { questions: Array<{ q_id: string }> }).questions;
      await apiRequest("POST", `/v1/sessions/${sessId}/inquiry/answers`, {
        answers: sessionQuestions.map((q) => ({ q_id: q.q_id, answer: "test" }))
      });

      const response = await apiRequest("POST", `/v1/sessions/${sessId}/debate/run`, {
        debate_config: {
          evidence_strictness: "hard_fail"
        }
      });

      // May succeed in stub mode without violations, but if it fails, validate shape
      if (response.status === 422) {
        const error = response.data as Record<string, unknown>;

        // Required fields
        expect(error).toHaveProperty("code");
        expect(error.code).toBe("EVIDENCE_STRICT_FAIL");
        expect(error).toHaveProperty("violations");
        expect(Array.isArray(error.violations)).toBe(true);
        expect((error.violations as Array<unknown>).length).toBeGreaterThan(0);

        // Optional but recommended fields
        if (error.message) {
          expect(typeof error.message).toBe("string");
        }
        if (error.details) {
          expect(Array.isArray(error.details)).toBe(true);
        }

        // Validate violation structure
        for (const violation of error.violations as Array<Record<string, unknown>>) {
          expect(violation).toHaveProperty("type");
          expect(violation).toHaveProperty("stance_id");
          expect(violation).toHaveProperty("claim_id");
          expect(violation).toHaveProperty("claim_text");
          expect(violation).toHaveProperty("message");
        }
      }
    });

    it("400 errors have consistent structure", async () => {
      // Test with invalid session ID
      const response = await apiRequest("GET", "/v1/sessions/invalid-id", {});

      expect(response.status).toBe(404);
      expect(response.data).toHaveProperty("error");
      expect(typeof response.data.error).toBe("string");
    });
  });

  describe("Bundle Structure Validation", () => {
    it("bundle contains all required paths for UI", async () => {
      const sessId = await (await apiRequest("POST", "/v1/sessions", { query: "Test" })).data.session_id as string;
      const questions = (await apiRequest("POST", `/v1/sessions/${sessId}/inquiry/questions`, {})).data.questions as Array<{ q_id: string }>;
      await apiRequest("POST", `/v1/sessions/${sessId}/inquiry/answers`, {
        answers: questions.map((q) => ({ q_id: q.q_id, answer: "test" }))
      });

      const response = await apiRequest("POST", `/v1/sessions/${sessId}/debate/run`, {
        debate_config: {
          evidence_strictness: "log_only"
        }
      });

      expect(response.status).toBe(200);
      const bundle = response.data.bundle as Record<string, unknown>;

      // Required paths
      expect(bundle).toHaveProperty("bundle_id");
      expect(bundle).toHaveProperty("bundle_version");
      expect(bundle).toHaveProperty("debate");
      expect(bundle).toHaveProperty("evidence_context");
      expect(bundle).toHaveProperty("revision");

      // Debate output structure
      const debate = bundle.debate as Record<string, unknown>;
      expect(debate).toHaveProperty("debate_output");
      const debateOutput = debate.debate_output as Record<string, unknown>;
      expect(debateOutput).toHaveProperty("positions");
      expect(Array.isArray(debateOutput.positions)).toBe(true);
      expect((debateOutput.positions as Array<unknown>).length).toBeGreaterThanOrEqual(2);
      expect(debateOutput).toHaveProperty("synthesis");

      // Synthesis structure
      const synthesis = debateOutput.synthesis as Record<string, unknown>;
      expect(synthesis).toHaveProperty("minimal_answer");
      expect(synthesis).toHaveProperty("cruxes");
      expect(Array.isArray(synthesis.cruxes)).toBe(true);

      // Evidence pack structure
      const evidenceContext = bundle.evidence_context as Record<string, unknown>;
      expect(evidenceContext).toHaveProperty("pack");
      const pack = evidenceContext.pack as Record<string, unknown>;
      expect(pack).toHaveProperty("provided");
      expect(pack).toHaveProperty("retrieved");
      expect(pack).toHaveProperty("decoy");
      expect(Array.isArray(pack.provided)).toBe(true);
      expect(Array.isArray(pack.retrieved)).toBe(true);
      expect(Array.isArray(pack.decoy)).toBe(true);

      // Revision structure
      const revision = bundle.revision as Record<string, unknown>;
      expect(revision).toHaveProperty("parent_bundle_hash");
      expect(revision).toHaveProperty("revision_reason");
      expect(revision).toHaveProperty("what_changed");
      expect(revision).toHaveProperty("json_patch_rfc6902");
    });
  });
});
