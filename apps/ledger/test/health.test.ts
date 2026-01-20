import { describe, it, expect, beforeAll, afterAll } from "vitest";
import Fastify from "fastify";

describe("ledger health", () => {
  const app = Fastify();

  beforeAll(async () => {
    app.get("/health", async () => ({ status: "ok" }));
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it("returns ok", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });
});


