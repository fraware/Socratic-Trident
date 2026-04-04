import { afterEach, describe, expect, it, vi } from "vitest";
import { PrimeIntellectProvider } from "../src/prime-intellect.js";

describe("PrimeIntellectProvider", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("requires PRIME_INTELLECT_API_KEY", () => {
    delete process.env.PRIME_INTELLECT_API_KEY;
    expect(() => new PrimeIntellectProvider()).toThrow("PRIME_INTELLECT_API_KEY");
  });

  it("retries transient failures within budget", async () => {
    process.env.PRIME_INTELLECT_API_KEY = "test-key";
    process.env.PRIME_INTELLECT_MAX_RETRIES = "1";
    const provider = new PrimeIntellectProvider();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response("rate limit", { status: 429 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ choices: [{ message: { content: "{\"ok\":true}" } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    const result = await provider.generateJSON({
      system: "system",
      user: "user",
      schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
      model: "openai/gpt-4o-mini",
      timeout_ms: 2000
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.provider).toBe("prime_intellect");
    expect(result.json).toEqual({ ok: true });
  });

  it("uses message.parsed when content is empty (structured output shape)", async () => {
    process.env.PRIME_INTELLECT_API_KEY = "test-key";
    process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
    const provider = new PrimeIntellectProvider();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: { role: "assistant", content: "", parsed: { ok: true } },
              finish_reason: "stop"
            }
          ]
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const result = await provider.generateJSON({
      system: "system",
      user: "user",
      schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
      model: "openai/gpt-4o-mini",
      timeout_ms: 5000
    });

    expect(result.json).toEqual({ ok: true });
  });

  it("treats zero-width-only message content as empty and uses json_object fallback", async () => {
    process.env.PRIME_INTELLECT_API_KEY = "test-key";
    process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
    const provider = new PrimeIntellectProvider();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "\u200b\u200b" } }]
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"z":9}' } }]
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    const result = await provider.generateJSON({
      system: "s",
      user: "u",
      schema: { type: "object", properties: { z: { type: "number" } } },
      model: "m",
      timeout_ms: 8000
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.json).toEqual({ z: 9 });
  });

  it("falls back to json_object when json_schema returns empty content", async () => {
    process.env.PRIME_INTELLECT_API_KEY = "test-key";
    process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
    const provider = new PrimeIntellectProvider();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "" }, finish_reason: "stop" }]
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"x":1}' } }]
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    const result = await provider.generateJSON({
      system: "s",
      user: "u",
      schema: { type: "object", properties: { x: { type: "number" } } },
      model: "m",
      timeout_ms: 8000
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse((fetchMock.mock.calls[1][1] as RequestInit).body as string);
    expect(secondBody.response_format).toEqual({ type: "json_object" });
    expect(result.json).toEqual({ x: 1 });
  });

  it("parses JSON embedded after prose (balanced extraction)", async () => {
    process.env.PRIME_INTELLECT_API_KEY = "test-key";
    process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
    const provider = new PrimeIntellectProvider();
    const payload = {
      ok: true,
      nested: { a: 1, t: "brace } in string" }
    };
    const assistant =
      "Here is my analysis.\n\n" +
      "Not json: { this is not valid }.\n\n" +
      JSON.stringify(payload) +
      "\n\nDone.";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ choices: [{ message: { content: assistant } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })
    );

    const result = await provider.generateJSON({
      system: "s",
      user: "u",
      schema: { type: "object", properties: { ok: { type: "boolean" } } },
      model: "m",
      timeout_ms: 8000
    });

    expect(result.json).toEqual(payload);
  });

  it("parses double-encoded JSON string responses", async () => {
    process.env.PRIME_INTELLECT_API_KEY = "test-key";
    process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
    const provider = new PrimeIntellectProvider();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ z: 2 }) } }]
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const result = await provider.generateJSON({
      system: "s",
      user: "u",
      schema: { type: "object", properties: { z: { type: "number" } } },
      model: "m",
      timeout_ms: 8000
    });

    expect(result.json).toEqual({ z: 2 });
  });

  it("strips BOM and parses JSON", async () => {
    process.env.PRIME_INTELLECT_API_KEY = "test-key";
    process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
    const provider = new PrimeIntellectProvider();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: `\uFEFF{"bom":true}` } }]
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const result = await provider.generateJSON({
      system: "s",
      user: "u",
      schema: { type: "object", properties: { bom: { type: "boolean" } } },
      model: "m",
      timeout_ms: 8000
    });

    expect(result.json).toEqual({ bom: true });
  });

  it("rejects HTML bodies with a clear error (avoids opaque parse failures)", async () => {
    process.env.PRIME_INTELLECT_API_KEY = "test-key";
    process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
    const provider = new PrimeIntellectProvider();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: "<!DOCTYPE html><html><body>502 Bad Gateway</body></html>"
              }
            }
          ]
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    await expect(
      provider.generateJSON({
        system: "s",
        user: "u",
        schema: { type: "object", properties: { x: { type: "number" } } },
        model: "m",
        timeout_ms: 8000
      })
    ).rejects.toThrow("HTML instead of JSON");
  });

  it("repairs minor JSON malformations (e.g. trailing comma) via jsonrepair", async () => {
    process.env.PRIME_INTELLECT_API_KEY = "test-key";
    process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
    const provider = new PrimeIntellectProvider();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"x":1,}' } }]
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const result = await provider.generateJSON({
      system: "s",
      user: "u",
      schema: { type: "object", properties: { x: { type: "number" } } },
      model: "m",
      timeout_ms: 8000
    });

    expect(result.json).toEqual({ x: 1 });
  });

  it("json_object_only: retries once with higher max_tokens when finish_reason is length and parse fails", async () => {
    process.env.PRIME_INTELLECT_API_KEY = "test-key";
    process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
    process.env.PRIME_INTELLECT_POSITION_TRUNCATION_RETRY_EXTRA_TOKENS = "500";
    process.env.PRIME_INTELLECT_POSITION_TRUNCATION_RETRY_MAX_TOKENS = "99999";
    const provider = new PrimeIntellectProvider();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                // Prose without JSON-like delimiters: parse fails, jsonrepair must not invent a full object.
                message: { content: "### not json\n\n(no braces)" },
                finish_reason: "length"
              }
            ]
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"truncated":true}', finish_reason: "stop" } }]
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    const result = await provider.generateJSON({
      system: "s",
      user: "u",
      schema: { type: "object", properties: { truncated: { type: "boolean" } } },
      model: "m",
      max_tokens: 80,
      json_object_only: true,
      timeout_ms: 8000
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse((fetchMock.mock.calls[1][1] as RequestInit).body as string);
    expect(secondBody.max_tokens).toBe(580);
    expect(result.json).toEqual({ truncated: true });
  });

  it("json_object_only: parses JSON embedded in message.reasoning when content is null", async () => {
    process.env.PRIME_INTELLECT_API_KEY = "test-key";
    process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
    const provider = new PrimeIntellectProvider();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: null,
                reasoning:
                  "**Thinking**\n\nThe user wants JSON.\n\nFinal object:\n```json\n{\"from_reasoning\":42}\n```"
              },
              finish_reason: "stop"
            }
          ]
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const result = await provider.generateJSON({
      system: "s",
      user: "u",
      schema: { type: "object", properties: { from_reasoning: { type: "number" } } },
      model: "m",
      json_object_only: true,
      max_tokens: 200,
      timeout_ms: 8000
    });

    expect(result.json).toEqual({ from_reasoning: 42 });
  });

  it("json_object_only: bumps max_tokens when content and reasoning are empty but finish_reason is length", async () => {
    process.env.PRIME_INTELLECT_API_KEY = "test-key";
    process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
    process.env.PRIME_INTELLECT_POSITION_TRUNCATION_RETRY_EXTRA_TOKENS = "100";
    process.env.PRIME_INTELLECT_POSITION_TRUNCATION_RETRY_MAX_TOKENS = "99999";
    process.env.PRIME_INTELLECT_EMPTY_CONTENT_MAX_BUMPS = "2";
    const provider = new PrimeIntellectProvider();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: { content: null, reasoning: null },
                finish_reason: "length"
              }
            ]
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: { content: '{"after_bump":true}' },
                finish_reason: "stop"
              }
            ]
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    const result = await provider.generateJSON({
      system: "s",
      user: "u",
      schema: { type: "object", properties: { after_bump: { type: "boolean" } } },
      model: "m",
      max_tokens: 50,
      json_object_only: true,
      timeout_ms: 8000
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse((fetchMock.mock.calls[1][1] as RequestInit).body as string);
    expect(secondBody.max_tokens).toBe(150);
    expect(result.json).toEqual({ after_bump: true });
  });

  it("json_object_only: surfaces refusal without parsing", async () => {
    process.env.PRIME_INTELLECT_API_KEY = "test-key";
    process.env.PRIME_INTELLECT_MAX_RETRIES = "0";
    const provider = new PrimeIntellectProvider();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: { refusal: "Policy block.", content: "" },
              finish_reason: "stop"
            }
          ]
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    await expect(
      provider.generateJSON({
        system: "s",
        user: "u",
        schema: { type: "object", properties: { x: { type: "number" } } },
        model: "m",
        json_object_only: true,
        timeout_ms: 8000
      })
    ).rejects.toThrow(/refusal/i);
  });
});
