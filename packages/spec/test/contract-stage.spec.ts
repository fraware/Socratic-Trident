/**
 * Stage Contract Tests for Socratic Trident API
 * 
 * Tests deployed API endpoints against JSON schemas to ensure contract compliance.
 * Unlike fixture-based contract tests, these tests run against a live deployed API.
 * 
 * Usage:
 *   STAGE_SMOKE_API_URL=https://api.example.com/v1 pnpm test:contract:stage
 */

import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv, { type ValidateFunction } from "ajv";
import addFormats from "ajv-formats";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const specRoot = join(__dirname, "..");
const schemasDir = join(specRoot, "ui-contract");

// Load JSON schemas
const bundleSchema = JSON.parse(
  readFileSync(join(schemasDir, "bundle.schema.json"), "utf-8")
) as Record<string, unknown>;
const receiptSchema = JSON.parse(
  readFileSync(join(schemasDir, "receipt.schema.json"), "utf-8")
) as Record<string, unknown>;

// Initialize Ajv
const ajv = new Ajv({
  allErrors: true,
  verbose: true,
  strict: false,
  validateFormats: true,
  coerceTypes: false,
});

addFormats(ajv);

// Compile validators
let validateBundle: ValidateFunction;
let validateReceipt: ValidateFunction;

beforeAll(() => {
  validateBundle = ajv.compile(bundleSchema);
  validateReceipt = ajv.compile(receiptSchema);
});

// Get API URL from environment
const API_URL = process.env.STAGE_SMOKE_API_URL || process.env.TRIDENT_API_BASE_URL;
const AUTH_TOKEN = process.env.STAGE_SMOKE_AUTH_TOKEN || process.env.TRIDENT_AUTH_TOKEN;

// Skip tests if API URL is not set (expected in local development)
const shouldSkip = !API_URL;

// Helper to make API requests
async function apiRequest(method: string, path: string, body?: unknown): Promise<Response> {
  if (!API_URL) {
    throw new Error("API_URL is required but not set");
  }
  const url = `${API_URL}${path}`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (AUTH_TOKEN) {
    headers["Authorization"] = `Bearer ${AUTH_TOKEN}`;
  }

  const options: RequestInit = {
    method,
    headers,
  };

  if (body) {
    options.body = JSON.stringify(body);
  }

  const response = await fetch(url, options);
  if (!response.ok) {
    throw new Error(`API request failed: ${method} ${url} - ${response.status} ${response.statusText}`);
  }

  return response;
}

describe.skipIf(shouldSkip)("Stage Contract Tests", () => {
  it("should create a session and return valid response", async () => {
    const response = await apiRequest("POST", "/sessions", {
      query: "Stage smoke test query",
    });

    const data = (await response.json()) as { session_id?: string };
    expect(data).toHaveProperty("session_id");
    expect(typeof data.session_id).toBe("string");
  });

  it("should generate inquiry questions with valid structure", async () => {
    // Create session first
    const sessionResponse = await apiRequest("POST", "/sessions", {
      query: "Stage smoke test query",
    });
    const session = (await sessionResponse.json()) as { session_id: string };
    const sessionId = session.session_id;

    // Get questions
    const questionsResponse = await apiRequest("POST", `/sessions/${sessionId}/inquiry/questions`);
    const questionsData = (await questionsResponse.json()) as { questions?: unknown[] };

    expect(questionsData).toHaveProperty("questions");
    expect(Array.isArray(questionsData.questions)).toBe(true);
  });

  it("should return valid bundle and receipt structure", async () => {
    // Create session
    const sessionResponse = await apiRequest("POST", "/sessions", {
      query: "Stage smoke test query",
    });
    const session = (await sessionResponse.json()) as { session_id: string };
    const sessionId = session.session_id;

    // Get questions
    const questionsResponse = await apiRequest("POST", `/sessions/${sessionId}/inquiry/questions`);
    const questionsData = (await questionsResponse.json()) as { questions?: { q_id: string }[] };
    const questions = questionsData.questions || [];

    // Submit answers
    const answers = questions.slice(0, 3).map((q: { q_id: string }) => ({
      q_id: q.q_id,
      answer: "Stage smoke test answer",
      source: "stage-smoke",
    }));

    if (answers.length > 0) {
      await apiRequest("POST", `/sessions/${sessionId}/inquiry/answers`, answers);
    }

    // Run debate
    const debateResponse = await apiRequest("POST", `/sessions/${sessionId}/debate/run`, {
      debate_config: {
        evidence_strictness: "log_only",
        synthesis_style: "minimal",
      },
    });

    const debateData = (await debateResponse.json()) as {
      bundle: Record<string, unknown>;
      receipt: Record<string, unknown>;
    };

    // Validate bundle structure
    expect(debateData).toHaveProperty("bundle");
    const bundle = debateData.bundle;

    const bundleValid = validateBundle(bundle);
    if (!bundleValid) {
      console.error("Bundle validation errors:", validateBundle.errors);
    }
    expect(bundleValid).toBe(true);

    // Validate receipt structure
    expect(debateData).toHaveProperty("receipt");
    const receipt = debateData.receipt;

    const receiptValid = validateReceipt(receipt);
    if (!receiptValid) {
      console.error("Receipt validation errors:", validateReceipt.errors);
    }
    expect(receiptValid).toBe(true);

    // Validate required bundle fields
    expect(bundle).toHaveProperty("bundle_id");
    expect(bundle).toHaveProperty("bundle_version");
    expect(bundle.bundle_version).toBe("rb.v1");

    // Validate rounds field if multi-round mode is enabled
    const bundleDebate = bundle.debate as { debate_output?: { rounds?: unknown[] } } | undefined;
    if (bundleDebate?.debate_output?.rounds) {
      const rounds = bundleDebate.debate_output.rounds;
      expect(Array.isArray(rounds)).toBe(true);
      for (const round of rounds) {
        expect(round).toHaveProperty("round_number");
        expect(round).toHaveProperty("round_type");
        expect(round).toHaveProperty("timestamp");
        expect(round).toHaveProperty("model_run_lock");
        expect(round).toHaveProperty("prompt_version");
        expect(round).toHaveProperty("outputs");
      }
    }

    // Validate required receipt fields
    expect(receipt).toHaveProperty("receipt_version");
    expect(receipt).toHaveProperty("bundle_hash");
    expect(receipt).toHaveProperty("commit_id");
  });

  it("should include required headers in responses", async () => {
    const response = await apiRequest("POST", "/sessions", {
      query: "Stage smoke test query",
    });

    // Check for X-Request-ID header
    const requestId = response.headers.get("X-Request-ID");
    expect(requestId).toBeTruthy();
    expect(typeof requestId).toBe("string");

    // Check for version headers
    const apiVersion = response.headers.get("X-API-Version");
    const schemasVersion = response.headers.get("X-Schemas-Version");

    // Version headers should be present (may be null in some cases, but header should exist)
    expect(response.headers.has("X-API-Version") || apiVersion !== null).toBe(true);
    expect(response.headers.has("X-Schemas-Version") || schemasVersion !== null).toBe(true);
  });
});
