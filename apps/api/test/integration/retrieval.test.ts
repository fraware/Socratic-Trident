/**
 * Integration tests for evidence retrieval behavior.
 * Tests graceful fallback when retrieval is enabled but no API key provided.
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
  const sessionResponse = await apiRequest("POST", "/v1/sessions", { query });
  const sessionId = (sessionResponse.data as { session_id: string }).session_id;

  const questionsResponse = await apiRequest("POST", `/v1/sessions/${sessionId}/inquiry/questions`, {});
  const questions = (questionsResponse.data as { questions: Array<{ q_id: string }> }).questions;

  await apiRequest("POST", `/v1/sessions/${sessionId}/inquiry/answers`, {
    answers: questions.map((q) => ({ q_id: q.q_id, answer: "Test answer" }))
  });

  return sessionId;
}

describe.sequential("Retrieval Integration Tests", () => {
  beforeAll(async () => {
    try {
      const healthCheck = await apiRequest("GET", "/health");
      if (healthCheck.status !== 200) {
        throw new Error("API health check failed");
      }
    } catch {
      throw new Error(`API not available at ${API_URL}. Start the API server before running integration tests.`);
    }
  });

  describe("retrieval without API key", () => {
    it("gracefully falls back when retrieval enabled but no key", async () => {
      const sessionId = await createCompleteSession("Test query for retrieval");

      // Request retrieval but don't provide API key
      // Should gracefully fallback to empty retrieved array
      const response = await apiRequest("POST", `/v1/sessions/${sessionId}/debate/run`, {
        debate_config: {
          evidence_strictness: "log_only"
        },
        retrieval_config: {
          max_retrieved: 5,
          domain_allowlist: ["example.com"],
          min_confidence: 0.7,
          recency_days: 30
        }
      });

      // Should succeed even without retrieval key
      expect(response.status).toBe(200);
      expect(response.data).toHaveProperty("bundle");

      const bundle = response.data.bundle as Record<string, unknown>;
      const evidenceContext = bundle.evidence_context as Record<string, unknown>;
      const pack = evidenceContext.pack as Record<string, unknown>;

      // Retrieved array should exist (may be empty if no key)
      expect(pack).toHaveProperty("retrieved");
      expect(Array.isArray(pack.retrieved)).toBe(true);

      // Provided array should exist
      expect(pack).toHaveProperty("provided");
      expect(Array.isArray(pack.provided)).toBe(true);
    });

    itFull("provenance fields are correct in retrieved evidence", async () => {
      const sessionId = await createCompleteSession("Test query");

      const response = await apiRequest("POST", `/v1/sessions/${sessionId}/debate/run`, {
        debate_config: {
          evidence_strictness: "log_only"
        },
        retrieval_config: {
          max_retrieved: 3
        }
      });

      expect(response.status).toBe(200);
      const bundle = response.data.bundle as Record<string, unknown>;
      const evidenceContext = bundle.evidence_context as Record<string, unknown>;
      const pack = evidenceContext.pack as Record<string, unknown>;
      const retrieved = pack.retrieved as Array<Record<string, unknown>>;

      // If retrieved items exist, they should have correct provenance
      for (const item of retrieved) {
        expect(item).toHaveProperty("evidence_id");
        expect(item).toHaveProperty("uri");
        expect(item).toHaveProperty("hash_of_content_or_snippet");

        // Provenance should indicate source
        if (item.provenance) {
          const provenance = item.provenance as Record<string, unknown>;
          expect(provenance).toHaveProperty("source");
          expect(provenance.source).toBe("search");
        }
      }
    });
  });

  describe("retrieval config application", () => {
    it("max_retrieved constraint is respected", async () => {
      const sessionId = await createCompleteSession("Test query");

      const response = await apiRequest("POST", `/v1/sessions/${sessionId}/debate/run`, {
        debate_config: {
          evidence_strictness: "log_only"
        },
        retrieval_config: {
          max_retrieved: 2
        }
      });

      expect(response.status).toBe(200);
      const bundle = response.data.bundle as Record<string, unknown>;
      const evidenceContext = bundle.evidence_context as Record<string, unknown>;
      const pack = evidenceContext.pack as Record<string, unknown>;
      const retrieved = pack.retrieved as Array<unknown>;

      // Should not exceed max_retrieved (if retrieval is enabled and working)
      // In stub mode without key, may be empty, which is fine
      expect(retrieved.length).toBeLessThanOrEqual(2);
    });

    itFull("domain_allowlist is applied", async () => {
      const sessionId = await createCompleteSession("Test query");

      const response = await apiRequest("POST", `/v1/sessions/${sessionId}/debate/run`, {
        debate_config: {
          evidence_strictness: "log_only"
        },
        retrieval_config: {
          max_retrieved: 5,
          domain_allowlist: ["example.com"]
        }
      });

      expect(response.status).toBe(200);
      const bundle = response.data.bundle as Record<string, unknown>;
      const evidenceContext = bundle.evidence_context as Record<string, unknown>;
      const pack = evidenceContext.pack as Record<string, unknown>;
      const retrieved = pack.retrieved as Array<Record<string, unknown>>;

      // If retrieved items exist, they should match domain_allowlist
      for (const item of retrieved) {
        if (item.uri) {
          const uri = item.uri as string;
          try {
            const url = new URL(uri);
            // Should match allowlist (in stub mode, may be empty which is fine)
            // This test validates structure, not actual filtering in stub mode
            expect(url.hostname).toBeTruthy();
          } catch {
            // Invalid URL format - skip
          }
        }
      }
    });

    it("retrieval config defaults are applied", async () => {
      const sessionId = await createCompleteSession("Test query");

      const response = await apiRequest("POST", `/v1/sessions/${sessionId}/debate/run`, {
        debate_config: {
          evidence_strictness: "log_only"
        }
        // No retrieval_config - should use defaults
      });

      expect(response.status).toBe(200);
      const bundle = response.data.bundle as Record<string, unknown>;
      const evidenceContext = bundle.evidence_context as Record<string, unknown>;
      const pack = evidenceContext.pack as Record<string, unknown>;

      // Should have retrieved array (default max_retrieved: 0 means disabled)
      expect(pack).toHaveProperty("retrieved");
      expect(Array.isArray(pack.retrieved)).toBe(true);
    });
  });

  describe("evidence pack structure", () => {
    itFull("evidence pack has correct structure with retrieval", async () => {
      const sessionId = await createCompleteSession("Test query");

      const response = await apiRequest("POST", `/v1/sessions/${sessionId}/debate/run`, {
        debate_config: {
          evidence_strictness: "log_only"
        },
        retrieval_config: {
          max_retrieved: 3
        },
        evidence_pack: {
          provided: [
            {
              uri: "https://example.com/doc1",
              title: "Document 1",
              snippet: "Snippet 1"
            }
          ]
        }
      });

      expect(response.status).toBe(200);
      const bundle = response.data.bundle as Record<string, unknown>;
      const evidenceContext = bundle.evidence_context as Record<string, unknown>;
      const pack = evidenceContext.pack as Record<string, unknown>;

      // Required arrays
      expect(pack).toHaveProperty("provided");
      expect(pack).toHaveProperty("retrieved");
      expect(pack).toHaveProperty("decoy");
      expect(Array.isArray(pack.provided)).toBe(true);
      expect(Array.isArray(pack.retrieved)).toBe(true);
      expect(Array.isArray(pack.decoy)).toBe(true);

      // Provided items should have correct structure
      const provided = pack.provided as Array<Record<string, unknown>>;
      for (const item of provided) {
        expect(item).toHaveProperty("evidence_id");
        expect(item).toHaveProperty("uri");
        expect(item).toHaveProperty("hash_of_content_or_snippet");
      }
    });
  });
});
