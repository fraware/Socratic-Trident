import { describe, it, expect } from "vitest";
import { parseErrorResponse } from "./api";

describe("parseErrorResponse", () => {
  it("prefers message string", async () => {
    const r = new Response(JSON.stringify({ message: "Hello" }), { status: 400 });
    const e = await parseErrorResponse(r);
    expect(e.message).toBe("Hello");
    expect(e.status).toBe(400);
  });

  it("uses error string when message missing", async () => {
    const r = new Response(JSON.stringify({ error: "Failed to create session" }), { status: 500 });
    const e = await parseErrorResponse(r);
    expect(e.message).toBe("Failed to create session");
  });

  it("uses details string when message and error missing", async () => {
    const r = new Response(JSON.stringify({ details: "column missing" }), { status: 500 });
    const e = await parseErrorResponse(r);
    expect(e.message).toBe("column missing");
  });

  it("falls back to HTTP status line when body is empty JSON", async () => {
    const r = new Response("{}", {
      status: 500,
      statusText: "Internal Server Error",
    });
    const e = await parseErrorResponse(r);
    expect(e.message).toBe("HTTP 500: Internal Server Error");
  });

  it("reads request_id from JSON body", async () => {
    const r = new Response(JSON.stringify({ error: "x", request_id: "rid-1" }), {
      status: 500,
      headers: { "X-Request-ID": "rid-h" },
    });
    const e = await parseErrorResponse(r);
    expect(e.requestId).toBe("rid-h");
  });

  it("generates a client request id when server sends none", async () => {
    const r = new Response("{}", { status: 500, statusText: "Internal Server Error" });
    const e = await parseErrorResponse(r);
    expect(e.requestId).toMatch(/^client-[0-9a-f-]{36}$/i);
  });

  it("appends proxy/API hint when 500 has no response body", async () => {
    const r = new Response("", { status: 500, statusText: "Internal Server Error" });
    const e = await parseErrorResponse(r);
    expect(e.message).toContain("empty response body");
    expect(e.message).toContain("localhost:4000");
  });
});
