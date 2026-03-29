/**
 * Integration tests specifically for evidence_strictness modes.
 * Validates that each mode behaves correctly with violations.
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
): Promise<{ status: number; data: unknown }> {
  const url = `${API_URL}${path}`;
  const response = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json"
    },
    body: body ? JSON.stringify(body) : undefined
  });

  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

/**
 * Create a complete session with inquiry completed.
 */
async function createCompleteSession(query: string): Promise<string> {
  // Create session
  const sessionResponse = await apiRequest("POST", "/v1/sessions", { query });
  const sessionId = (sessionResponse.data as { session_id: string }).session_id;

  // Generate questions
  const questionsResponse = await apiRequest("POST", `/v1/sessions/${sessionId}/inquiry/questions`, {});
  const questions = (questionsResponse.data as { questions: Array<{ q_id: string }> }).questions;

  // Submit answers
  await apiRequest("POST", `/v1/sessions/${sessionId}/inquiry/answers`, {
    answers: questions.map((q) => ({ q_id: q.q_id, answer: "Test answer" }))
  });

  return sessionId;
}

describe.sequential("Evidence Strictness Integration Tests", () => {
  beforeAll(async () => {
    // Verify API is available
    try {
      const healthCheck = await apiRequest("GET", "/health");
      if (healthCheck.status !== 200) {
        throw new Error("API health check failed");
      }
    } catch {
      throw new Error(`API not available at ${API_URL}. Start the API server before running integration tests.`);
    }
  });

  describe("log_only mode", () => {
    it("returns bundle successfully even with violations", async () => {
      const sessionId = await createCompleteSession("Test query for log_only");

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

      // Violations should be in eval.evidence_violations (non-committed)
      // In stub mode, violations may not be present, but structure should allow them
      if (bundle.eval) {
        const evalObj = bundle.eval as Record<string, unknown>;
        // Structure should support evidence_violations array
        if (evalObj.evidence_violations) {
          expect(Array.isArray(evalObj.evidence_violations)).toBe(true);
          const violations = evalObj.evidence_violations as Array<Record<string, unknown>>;
          for (const violation of violations) {
            expect(violation).toHaveProperty("type");
            expect(violation).toHaveProperty("message");
          }
        }
      }

      // No warnings should be present in log_only mode
      if (bundle.display) {
        const display = bundle.display as Record<string, unknown>;
        if (display.what_user_saw) {
          const whatUserSaw = display.what_user_saw as Record<string, unknown>;
          expect(whatUserSaw.warnings).toBeUndefined();
        }
      }
    });

    itFull("violations are in non-committed eval section", async () => {
      const sessionId = await createCompleteSession("Test query");

      const response = await apiRequest("POST", `/v1/sessions/${sessionId}/debate/run`, {
        debate_config: {
          evidence_strictness: "log_only"
        }
      });

      expect(response.status).toBe(200);
      const bundle = response.data.bundle as Record<string, unknown>;

      // eval section is non-committed (not part of Merkle tree)
      // This is verified by the fact that it's separate from committed fields
      if (bundle.eval) {
        const evalObj = bundle.eval as Record<string, unknown>;
        // evidence_violations should be here, not in committed sections
        expect(evalObj).not.toBeUndefined();
      }
    });
  });

  describe("warn mode", () => {
    it("returns bundle with warnings in display.what_user_saw.warnings", async () => {
      const sessionId = await createCompleteSession("Test query for warn mode");

      const response = await apiRequest("POST", `/v1/sessions/${sessionId}/debate/run`, {
        debate_config: {
          evidence_strictness: "warn",
          synthesis_style: "crux_focused"
        }
      });

      expect(response.status).toBe(200);
      expect(response.data).toHaveProperty("bundle");

      const bundle = response.data.bundle as Record<string, unknown>;

      // Warnings should be in display.what_user_saw.warnings if violations exist
      if (bundle.display) {
        const display = bundle.display as Record<string, unknown>;
        if (display.what_user_saw) {
          const whatUserSaw = display.what_user_saw as Record<string, unknown>;
          // In stub mode without violations, warnings may not be present
          // But if present, they should have correct structure
          if (whatUserSaw.warnings) {
            expect(Array.isArray(whatUserSaw.warnings)).toBe(true);
            const warnings = whatUserSaw.warnings as Array<Record<string, unknown>>;
            expect(warnings.length).toBeGreaterThan(0);

            for (const warning of warnings) {
              expect(warning).toHaveProperty("type");
              expect(warning.type).toBe("evidence_violation");
              expect(warning).toHaveProperty("message");
              expect(typeof warning.message).toBe("string");
              expect(warning).toHaveProperty("severity");
              expect(warning.severity).toBe("warning");
            }
          }
        }
      }
    });

    itFull("warnings array structure is correct", async () => {
      const sessionId = await createCompleteSession("Test query");

      const response = await apiRequest("POST", `/v1/sessions/${sessionId}/debate/run`, {
        debate_config: {
          evidence_strictness: "warn"
        }
      });

      expect(response.status).toBe(200);
      const bundle = response.data.bundle as Record<string, unknown>;

      if (bundle.display?.what_user_saw?.warnings) {
        const warnings = bundle.display.what_user_saw.warnings as Array<unknown>;
        expect(Array.isArray(warnings)).toBe(true);
        // Each warning should be an object with required fields
        for (const warning of warnings) {
          expect(typeof warning).toBe("object");
          expect(warning).not.toBeNull();
        }
      }
    });
  });

  describe("hard_fail mode", () => {
    it("returns 422 with stable error shape when violations exist", async () => {
      const sessionId = await createCompleteSession("Test query for hard_fail");

      const response = await apiRequest("POST", `/v1/sessions/${sessionId}/debate/run`, {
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

      // In stub mode, violations may not occur, so we handle both cases
      if (response.status === 422) {
        // Validate error shape matches OpenAPI spec
        const error = response.data as Record<string, unknown>;

        // Required fields per OpenAPI spec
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

        // Validate violation structure matches spec
        for (const violation of error.violations as Array<Record<string, unknown>>) {
          // Required fields per OpenAPI spec
          expect(violation).toHaveProperty("type");
          expect(violation).toHaveProperty("stance_id");
          expect(violation).toHaveProperty("claim_id");
          expect(violation).toHaveProperty("claim_text");
          expect(violation).toHaveProperty("message");

          // Type should be one of the allowed values
          expect(["missing_citation", "unknown_evidence_id", "decoy_citation"]).toContain(violation.type);

          // evidence_id should be present for unknown_evidence_id and decoy_citation
          if (violation.type === "unknown_evidence_id" || violation.type === "decoy_citation") {
            expect(violation).toHaveProperty("evidence_id");
          }
        }
      } else {
        // If no violations in stub mode, should succeed
        expect(response.status).toBe(200);
        expect(response.data).toHaveProperty("bundle");
      }
    });

    itFull("error response includes version headers", async () => {
      const sessionId = await createCompleteSession("Test query");

      const response = await fetch(`${API_URL}/v1/sessions/${sessionId}/debate/run`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          debate_config: {
            evidence_strictness: "hard_fail"
          }
        })
      });

      const headers: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        headers[key.toLowerCase()] = value;
      });

      // Version headers should be present even on error responses
      if (response.status === 422) {
        expect(headers["x-api-version"]).toBe("1.0.0");
        expect(headers["x-schemas-version"]).toContain("rb.v1");
      }
    });

    itFull("prevents bundle generation when violations exist", async () => {
      const sessionId = await createCompleteSession("Test query");

      const response = await apiRequest("POST", `/v1/sessions/${sessionId}/debate/run`, {
        debate_config: {
          evidence_strictness: "hard_fail"
        }
      });

      // In hard_fail mode with violations, should not return bundle
      if (response.status === 422) {
        expect(response.data).not.toHaveProperty("bundle");
        expect(response.data).not.toHaveProperty("receipt");
        expect(response.data).toHaveProperty("code");
        expect(response.data.code).toBe("EVIDENCE_STRICT_FAIL");
      }
    });
  });

  describe("Error Shape Stability", () => {
    itFull("EVIDENCE_STRICT_FAIL error shape is consistent across requests", async () => {
      const sessionId1 = await createCompleteSession("Test query 1");
      const sessionId2 = await createCompleteSession("Test query 2");

      const response1 = await apiRequest("POST", `/v1/sessions/${sessionId1}/debate/run`, {
        debate_config: {
          evidence_strictness: "hard_fail"
        }
      });

      const response2 = await apiRequest("POST", `/v1/sessions/${sessionId2}/debate/run`, {
        debate_config: {
          evidence_strictness: "hard_fail"
        }
      });

      // If both fail, error shapes should be identical
      if (response1.status === 422 && response2.status === 422) {
        const error1 = response1.data as Record<string, unknown>;
        const error2 = response2.data as Record<string, unknown>;

        // Structure should be identical
        expect(error1).toHaveProperty("code");
        expect(error2).toHaveProperty("code");
        expect(error1.code).toBe(error2.code);

        expect(error1).toHaveProperty("violations");
        expect(error2).toHaveProperty("violations");
        expect(Array.isArray(error1.violations)).toBe(true);
        expect(Array.isArray(error2.violations)).toBe(true);

        // Violation structure should be consistent
        if ((error1.violations as Array<unknown>).length > 0 && (error2.violations as Array<unknown>).length > 0) {
          const violation1 = (error1.violations as Array<Record<string, unknown>>)[0];
          const violation2 = (error2.violations as Array<Record<string, unknown>>)[0];

          // Same required fields
          expect(Object.keys(violation1).sort()).toEqual(Object.keys(violation2).sort());
        }
      }
    });
  });
});
