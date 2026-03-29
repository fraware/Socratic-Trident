/**
 * Optional live calls to Prime Intellect (real network + API key).
 *
 * Run:
 *   PRIME_INTELLECT_LIVE=1 pnpm --filter @trident/model-providers test:live
 *
 * On Windows PowerShell:
 *   $env:PRIME_INTELLECT_LIVE="1"; pnpm --filter @trident/model-providers test:live
 *
 * Requires PRIME_INTELLECT_API_KEY. Optional: PRIME_INTELLECT_LIVE_MODEL (default: env PRIME_INTELLECT_MODEL or openai/gpt-5).
 */
import { describe, expect, it } from "vitest";
import { PrimeIntellectProvider } from "../src/prime-intellect.js";

const liveEnabled =
  process.env.PRIME_INTELLECT_LIVE === "1" && Boolean(process.env.PRIME_INTELLECT_API_KEY?.trim());

const liveModel =
  process.env.PRIME_INTELLECT_LIVE_MODEL?.trim() ||
  process.env.PRIME_INTELLECT_MODEL?.trim() ||
  process.env.MODEL_NAME?.trim() ||
  "openai/gpt-5";

describe.skipIf(!liveEnabled)(
  "PrimeIntellectProvider LIVE (real API)",
  { timeout: 240_000 },
  () => {
    const helloSchema = {
      type: "object",
      properties: {
        hello: { type: "string" },
        n: { type: "number" }
      },
      required: ["hello", "n"],
      additionalProperties: false
    } as const;

    it("generateJSON: json_schema path returns structured object", async () => {
      const provider = new PrimeIntellectProvider();
      const r = await provider.generateJSON({
        system:
          "You are a test harness. Respond only with JSON matching the schema. Use hello=world and n=42.",
        user: "Produce the JSON now.",
        schema: helloSchema as unknown as Record<string, unknown>,
        model: liveModel,
        temperature: 0,
        timeout_ms: 180_000
      });
      expect(r.json).toEqual(
        expect.objectContaining({
          hello: expect.any(String),
          n: expect.any(Number)
        })
      );
      expect((r.json as { hello: string }).hello.length).toBeGreaterThan(0);
    });

    it("generateText: returns non-empty assistant text", async () => {
      const provider = new PrimeIntellectProvider();
      const r = await provider.generateText({
        system: "Answer with exactly: OK",
        user: "Output exactly OK",
        model: liveModel,
        temperature: 0,
        timeout_ms: 120_000
      });
      expect(r.text.trim().length).toBeGreaterThan(0);
    });
  }
);
