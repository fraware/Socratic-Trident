import { describe, it, expect } from "vitest";
import { jcs } from "../src/jcs.js";

describe("JCS canonicalization", () => {
  it("sorts keys lexicographically", () => {
    const obj1 = { b: 2, a: 1, c: 3 };
    const obj2 = { c: 3, a: 1, b: 2 };
    expect(jcs(obj1)).toBe(jcs(obj2));
    expect(jcs(obj1)).toBe('{"a":1,"b":2,"c":3}');
  });

  it("removes whitespace", () => {
    const obj = { a: 1, b: 2 };
    const canonical = jcs(obj);
    expect(canonical).not.toContain(" ");
    expect(canonical).not.toContain("\n");
    expect(canonical).toBe('{"a":1,"b":2}');
  });

  it("normalizes strings to NFC", () => {
    // Example: é can be represented as U+00E9 (NFC) or U+0065 U+0301 (NFD)
    const nfc = "\u00E9"; // é in NFC
    const nfd = "\u0065\u0301"; // é in NFD

    const obj1 = { text: nfc };
    const obj2 = { text: nfd };

    // After normalization, both should produce the same canonical form
    const canonical1 = jcs(obj1);
    const canonical2 = jcs(obj2);
    expect(canonical1).toBe(canonical2);
    expect(canonical1).toContain("\u00E9"); // Should be NFC
  });

  it("rejects NUL characters in strings", () => {
    const obj = { text: "hello\u0000world" };
    expect(() => jcs(obj)).toThrow("NUL character");
  });

  it("rejects NUL characters in nested strings", () => {
    const obj = { nested: { text: "hello\u0000world" } };
    expect(() => jcs(obj)).toThrow("NUL character");
  });

  it("rejects NUL characters in arrays", () => {
    const obj = { items: ["a", "b\u0000c", "d"] };
    expect(() => jcs(obj)).toThrow("NUL character");
  });

  it("handles null and undefined", () => {
    expect(jcs(null)).toBe("null");
    const obj = { a: null, b: undefined };
    // undefined values are omitted in JSON
    expect(jcs(obj)).toBe('{"a":null}');
  });

  it("handles arrays", () => {
    const arr = [3, 1, 2];
    expect(jcs(arr)).toBe("[3,1,2]");
  });

  it("handles nested structures", () => {
    const obj = {
      b: 2,
      a: {
        z: 26,
        y: 25
      }
    };
    expect(jcs(obj)).toBe('{"a":{"y":25,"z":26},"b":2}');
  });
});

