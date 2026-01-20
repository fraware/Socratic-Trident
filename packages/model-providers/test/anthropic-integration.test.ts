/**
 * Anthropic provider integration test (skipped by default).
 * Set USE_REAL_MODELS=true and ANTHROPIC_API_KEY to run.
 */

import { describe, it, expect } from "vitest";
import { AnthropicMessagesProvider } from "../src/anthropic.js";

const hasApiKey = !!process.env.ANTHROPIC_API_KEY;
const useRealModels = process.env.USE_REAL_MODELS === "true";

describe.skipIf(!hasApiKey || !useRealModels)("Anthropic Provider Integration", () => {
  it("generates schema-valid JSON without repair loops", async () => {
    const provider = new AnthropicMessagesProvider();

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
      model: "claude-3-5-sonnet-20241022", // Use latest Claude model
      temperature: 0.7,
      max_tokens: 100
    });

    // Verify response structure
    expect(response.json).toBeDefined();
    expect(response.repairs).toBe(0); // Structured outputs via tool_choice guarantee schema compliance
    expect(response.provider).toBe("anthropic");
    expect(response.latency_ms).toBeGreaterThan(0);

    // Verify JSON matches schema
    const json = response.json as Record<string, unknown>;
    expect(json.test_field).toBe("hello");
    expect(json.optional_field).toBe(42);
  }, 30000); // 30 second timeout for API call

  it("generates plain text", async () => {
    const provider = new AnthropicMessagesProvider();

    const response = await provider.generateText({
      system: "You are a test assistant.",
      user: "Say 'Hello, world!'",
      model: "claude-3-5-sonnet-20241022",
      temperature: 0.7,
      max_tokens: 50
    });

    expect(response.text).toBeDefined();
    expect(response.text).toContain("Hello");
    expect(response.repairs).toBe(0);
    expect(response.provider).toBe("anthropic");
  }, 30000);
});
