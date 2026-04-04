/**
 * Contract tests for Prime Intellect: timeouts, HTTP retries, response shapes
 * (content vs parsed vs tool_calls vs json_object fallback), and factory wiring.
 * All use mocked fetch unless noted.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createProviderInstance } from "../src/index.js";
import { PrimeIntellectProvider } from "../src/prime-intellect.js";

function jsonBody(obj: unknown): string {
  return JSON.stringify(obj);
}

function okJsonResponse(body: unknown): Response {
  return new Response(jsonBody(body), {
    status: 200,
    headers: { "Content-Type": "application/json" }
  });
}

const tinySchema = {
  type: "object",
  properties: { n: { type: "number" } },
  required: ["n"],
  additionalProperties: false
} as const;

describe("PrimeIntellectProvider contract (mocked fetch)", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  describe("HTTP and retry behavior", () => {
    it("does not retry non-retryable 401", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "2";
      const provider = new PrimeIntellectProvider();
      const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
        Promise.resolve(new Response("no", { status: 401 }))
      );
      await expect(
        provider.generateJSON({
          system: "s",
          user: "u",
          schema: tinySchema,
          model: "m",
          timeout_ms: 8000
        })
      ).rejects.toThrow(/HTTP 401/);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("retries 503 and then succeeds", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "1";
      const provider = new PrimeIntellectProvider();
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(new Response("bad", { status: 503 }))
        .mockResolvedValueOnce(
          okJsonResponse({ choices: [{ message: { content: '{"n":1}' } }] })
        );
      const r = await provider.generateJSON({
        system: "s",
        user: "u",
        schema: tinySchema,
        model: "m",
        timeout_ms: 15000
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(r.json).toEqual({ n: 1 });
    });

    it("retries when fetch rejects (e.g. transient network)", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "1";
      const provider = new PrimeIntellectProvider();
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockRejectedValueOnce(new Error("ECONNRESET"))
        .mockResolvedValueOnce(
          okJsonResponse({ choices: [{ message: { content: '{"n":2}' } }] })
        );
      const r = await provider.generateJSON({
        system: "s",
        user: "u",
        schema: tinySchema,
        model: "m",
        timeout_ms: 20000
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(r.json).toEqual({ n: 2 });
    });
  });

  describe("generateJSON response extraction", () => {
    it("uses legacy choice.text when set", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        okJsonResponse({
          choices: [{ text: '{"n":3}', message: { content: "" } }]
        })
      );
      const r = await provider.generateJSON({
        system: "s",
        user: "u",
        schema: tinySchema,
        model: "m",
        timeout_ms: 5000
      });
      expect(r.json).toEqual({ n: 3 });
    });

    it("concatenates multimodal content[] text parts", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        okJsonResponse({
          choices: [
            {
              message: {
                content: [
                  { type: "text", text: "" },
                  { type: "text", text: '{"n":' },
                  { type: "text", text: "4}" }
                ]
              }
            }
          ]
        })
      );
      const r = await provider.generateJSON({
        system: "s",
        user: "u",
        schema: tinySchema,
        model: "m",
        timeout_ms: 5000
      });
      expect(r.json).toEqual({ n: 4 });
    });

    it("reads tool_calls[0].function.arguments", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        okJsonResponse({
          choices: [
            {
              message: {
                content: "",
                tool_calls: [{ function: { name: "out", arguments: '{"n":5}' } }]
              }
            }
          ]
        })
      );
      const r = await provider.generateJSON({
        system: "s",
        user: "u",
        schema: tinySchema,
        model: "m",
        timeout_ms: 5000
      });
      expect(r.json).toEqual({ n: 5 });
    });

    it("prefers non-empty string content over parsed when both exist", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        okJsonResponse({
          choices: [
            {
              message: {
                content: '{"n":6}',
                parsed: { n: 99 }
              }
            }
          ]
        })
      );
      const r = await provider.generateJSON({
        system: "s",
        user: "u",
        schema: tinySchema,
        model: "m",
        timeout_ms: 5000
      });
      expect(r.json).toEqual({ n: 6 });
    });

    it("uses parsed when content is only whitespace", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        okJsonResponse({
          choices: [
            {
              message: {
                content: "   \n\t  ",
                parsed: { n: 7 }
              }
            }
          ]
        })
      );
      const r = await provider.generateJSON({
        system: "s",
        user: "u",
        schema: tinySchema,
        model: "m",
        timeout_ms: 5000
      });
      expect(r.json).toEqual({ n: 7 });
    });

    it("parses fenced ```json``` in content", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        okJsonResponse({
          choices: [
            {
              message: {
                content: 'Here:\n```json\n{"n":8}\n```\n'
              }
            }
          ]
        })
      );
      const r = await provider.generateJSON({
        system: "s",
        user: "u",
        schema: tinySchema,
        model: "m",
        timeout_ms: 5000
      });
      expect(r.json).toEqual({ n: 8 });
    });

    it("falls back to json_object when first response content is non-JSON", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          okJsonResponse({
            choices: [{ message: { content: "not json at all" } }]
          })
        )
        .mockResolvedValueOnce(
          okJsonResponse({
            choices: [{ message: { content: '{"n":10}' } }]
          })
        );
      const r = await provider.generateJSON({
        system: "s",
        user: "u",
        schema: tinySchema,
        model: "m",
        timeout_ms: 5000
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(r.json).toEqual({ n: 10 });
    });

    it("throws when both schema and json_object are non-JSON", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          okJsonResponse({
            choices: [{ message: { content: "not json at all" } }]
          })
        )
        .mockResolvedValueOnce(
          okJsonResponse({
            choices: [{ message: { content: "still not json" } }]
          })
        );
      await expect(
        provider.generateJSON({
          system: "s",
          user: "u",
          schema: tinySchema,
          model: "m",
          timeout_ms: 5000
        })
      ).rejects.toThrow(/non-JSON content/);
    });

    it("throws with finish_reason when both schema and json_object return empty", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      const empty = { choices: [{ message: { content: "" }, finish_reason: "length" }] };
      vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(okJsonResponse(empty))
        .mockResolvedValueOnce(okJsonResponse(empty));
      await expect(
        provider.generateJSON({
          system: "s",
          user: "u",
          schema: tinySchema,
          model: "m",
          timeout_ms: 20000
        })
      ).rejects.toThrow(/empty JSON content.*finish_reason=length/);
    });
  });

  describe("json_object fallback request shape", () => {
    it("second call uses json_object after empty first response", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          okJsonResponse({ choices: [{ message: { content: null }, finish_reason: "stop" }] })
        )
        .mockResolvedValueOnce(
          okJsonResponse({ choices: [{ message: { content: '{"n":9}' } }] })
        );
      const r = await provider.generateJSON({
        system: "s",
        user: "u",
        schema: tinySchema,
        model: "m",
        timeout_ms: 20000
      });
      expect(r.json).toEqual({ n: 9 });
      const first = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
      const second = JSON.parse((fetchMock.mock.calls[1][1] as RequestInit).body as string);
      expect(first.response_format.type).toBe("json_schema");
      expect(second.response_format).toEqual({ type: "json_object" });
    });

    it("json_object_only sends only json_object (no json_schema round-trip)", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        okJsonResponse({ choices: [{ message: { content: '{"ok":true}' } }] })
      );
      const r = await provider.generateJSON({
        system: "s",
        user: "u",
        schema: tinySchema,
        model: "m",
        timeout_ms: 5000,
        json_object_only: true
      });
      expect(r.json).toEqual({ ok: true });
      expect(fetchMock.mock.calls.length).toBe(1);
      const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
      expect(body.response_format).toEqual({ type: "json_object" });
    });
  });

  describe("request wiring", () => {
    it("sends X-Prime-Team-ID when PRIME_INTELLECT_TEAM_ID is set", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_TEAM_ID = "team-xyz";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        okJsonResponse({ choices: [{ message: { content: '{"n":1}' } }] })
      );
      await provider.generateJSON({
        system: "s",
        user: "u",
        schema: tinySchema,
        model: "m",
        timeout_ms: 5000
      });
      const init = fetchMock.mock.calls[0][1] as RequestInit;
      const headers = init.headers as Record<string, string>;
      expect(headers["X-Prime-Team-ID"]).toBe("team-xyz");
    });

    it("strips trailing slash from PRIME_INTELLECT_BASE_URL", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_BASE_URL = "https://example.test/v1/";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        okJsonResponse({ choices: [{ message: { content: '{"n":1}' } }] })
      );
      await provider.generateJSON({
        system: "s",
        user: "u",
        schema: tinySchema,
        model: "m",
        timeout_ms: 5000
      });
      expect(fetchMock.mock.calls[0][0]).toBe("https://example.test/v1/chat/completions");
    });

    it("applies PRIME_INTELLECT_JSON_MAX_TOKENS floor in generateJSON body", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_TOKENS = "100";
      process.env.PRIME_INTELLECT_JSON_MAX_TOKENS = "5000";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        okJsonResponse({ choices: [{ message: { content: '{"n":1}' } }] })
      );
      await provider.generateJSON({
        system: "s",
        user: "u",
        schema: tinySchema,
        model: "m",
        timeout_ms: 5000
      });
      const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
      expect(body.max_tokens).toBe(5000);
    });

    it("respects explicit options.max_tokens over JSON floor", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_TOKENS = "100";
      process.env.PRIME_INTELLECT_JSON_MAX_TOKENS = "5000";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        okJsonResponse({ choices: [{ message: { content: '{"n":1}' } }] })
      );
      await provider.generateJSON({
        system: "s",
        user: "u",
        schema: tinySchema,
        model: "m",
        max_tokens: 222,
        timeout_ms: 5000
      });
      const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
      expect(body.max_tokens).toBe(222);
    });

    it("does not send max_tokens when no token env or option is set", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      delete process.env.PRIME_INTELLECT_MAX_TOKENS;
      delete process.env.PRIME_INTELLECT_JSON_MAX_TOKENS;
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        okJsonResponse({ choices: [{ message: { content: '{"n":1}' } }] })
      );
      await provider.generateJSON({
        system: "s",
        user: "u",
        schema: tinySchema,
        model: "m",
        timeout_ms: 5000
      });
      const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
      expect("max_tokens" in body).toBe(false);
      expect(body.usage).toEqual({ include: true });
    });
  });

  describe("generateText", () => {
    it("returns joined text from multimodal content array", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      vi.spyOn(globalThis, "fetch").mockResolvedValue(
        okJsonResponse({
          choices: [
            {
              message: {
                content: [
                  { type: "text", text: "Hello " },
                  { type: "text", text: "world" }
                ]
              }
            }
          ]
        })
      );
      const r = await provider.generateText({
        system: "s",
        user: "u",
        model: "m",
        timeout_ms: 5000
      });
      expect(r.text).toBe("Hello world");
    });

    it("sends response_format json_object when json_mode is true", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        okJsonResponse({
          choices: [{ message: { content: '{"a":1}' } }]
        })
      );
      await provider.generateText({
        system: "s",
        user: "u",
        model: "m",
        timeout_ms: 5000,
        json_mode: true
      });
      const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
      expect(body.response_format).toEqual({ type: "json_object" });
    });

    it("extracts JSON from message.parsed when content is empty (generateText)", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      vi.spyOn(globalThis, "fetch").mockResolvedValue(
        okJsonResponse({
          choices: [{ message: { content: "", parsed: { thesis: "t" } } }]
        })
      );
      const r = await provider.generateText({
        system: "s",
        user: "u",
        model: "m",
        timeout_ms: 5000
      });
      expect(JSON.parse(r.text)).toEqual({ thesis: "t" });
    });

    it("uses message.reasoning when content is null (generateText)", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      vi.spyOn(globalThis, "fetch").mockResolvedValue(
        okJsonResponse({
          choices: [
            {
              message: {
                content: null,
                reasoning: '{"via":"reasoning"}'
              }
            }
          ]
        })
      );
      const r = await provider.generateText({
        system: "s",
        user: "u",
        model: "m",
        timeout_ms: 5000
      });
      expect(JSON.parse(r.text)).toEqual({ via: "reasoning" });
    });

    it("does not send max_tokens by default", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      delete process.env.PRIME_INTELLECT_MAX_TOKENS;
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        okJsonResponse({
          choices: [{ message: { content: [{ type: "text", text: "OK" }] } }]
        })
      );
      await provider.generateText({
        system: "s",
        user: "u",
        model: "m",
        timeout_ms: 5000
      });
      const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
      expect("max_tokens" in body).toBe(false);
      expect(body.usage).toEqual({ include: true });
    });

    it("allows disabling usage include payload via env", async () => {
      process.env.PRIME_INTELLECT_API_KEY = "k";
      process.env.PRIME_INTELLECT_INCLUDE_USAGE = "false";
      process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
      const provider = new PrimeIntellectProvider();
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        okJsonResponse({
          choices: [{ message: { content: [{ type: "text", text: "OK" }] } }]
        })
      );
      await provider.generateText({
        system: "s",
        user: "u",
        model: "m",
        timeout_ms: 5000
      });
      const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
      expect("usage" in body).toBe(false);
    });
  });

  describe("createProviderInstance(prime_intellect)", () => {
    it("returns Prime when USE_REAL_MODELS is true", () => {
      process.env.USE_REAL_MODELS = "true";
      process.env.PRIME_INTELLECT_API_KEY = "k";
      const p = createProviderInstance("prime_intellect");
      expect(p.name).toBe("prime_intellect");
      expect(p.supportsStructuredOutputs).toBe(true);
    });

    it("returns Stub when USE_REAL_MODELS is false even for prime_intellect", () => {
      process.env.USE_REAL_MODELS = "false";
      process.env.PRIME_INTELLECT_API_KEY = "k";
      const p = createProviderInstance("prime_intellect");
      expect(p.name).toBe("stub");
    });
  });
});
