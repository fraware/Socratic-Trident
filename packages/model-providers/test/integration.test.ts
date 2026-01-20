/**
 * Provider integration test (skipped by default).
 * Set USE_REAL_MODELS=true and OPENAI_API_KEY to run.
 */

import { describe, it, expect, skipIf } from "vitest";
import { OpenAIProvider } from "../src/openai.js";

const hasApiKey = !!process.env.OPENAI_API_KEY;
const useRealModels = process.env.USE_REAL_MODELS === "true";

describe.skipIf(!hasApiKey || !useRealModels)("OpenAI Provider Integration", () => {
  it("generates schema-valid JSON without repair loops", async () => {
    const provider = new OpenAIProvider();

    // Minimal schema for testing
    const testSchema = {
      type: "object",
      required: ["test_field"],
      properties: {
        test_field: { type: "string" },
        optional_field: { type: "number" }
      }
    };

    const response = await provider.generateJSON({
      system: "You are a test assistant. Return valid JSON matching the schema.",
      user: "Return a JSON object with test_field='hello' and optional_field=42",
      schema: testSchema,
      model: "gpt-4o-mini", // Use cheaper model for testing
      temperature: 0.7,
      max_tokens: 100
    });

    // Verify response structure
    expect(response.json).toBeDefined();
    expect(response.repairs).toBe(0); // Structured Outputs should guarantee schema compliance
    expect(response.provider).toBe("openai");
    expect(response.latency_ms).toBeGreaterThan(0);

    // Verify JSON matches schema
    const json = response.json as Record<string, unknown>;
    expect(json.test_field).toBe("hello");
    expect(json.optional_field).toBe(42);
  }, 30000); // 30 second timeout for API call

  it("generates plain text", async () => {
    const provider = new OpenAIProvider();

    const response = await provider.generateText({
      system: "You are a test assistant.",
      user: "Say 'Hello, world!'",
      model: "gpt-4o-mini",
      temperature: 0.7,
      max_tokens: 50
    });

    expect(response.text).toBeDefined();
    expect(response.text).toContain("Hello");
    expect(response.repairs).toBe(0);
    expect(response.provider).toBe("openai");
  }, 30000);
});
