import { describe, it, expect } from "vitest";
import { jcs } from "../src/jcs.js";
import { sha256Hex } from "../src/sha256.js";

describe("canonical primitives", () => {
  it("canonicalizes and hashes deterministically", () => {
    const c1 = jcs({ b: 2, a: 1 });
    const c2 = jcs({ a: 1, b: 2 });
    expect(c1).toBe(c2);
    const h1 = sha256Hex(new TextEncoder().encode(c1));
    const h2 = sha256Hex(new TextEncoder().encode(c2));
    expect(h1).toBe(h2);
  });
});


