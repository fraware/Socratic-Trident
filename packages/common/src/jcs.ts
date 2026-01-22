import { createRequire } from "module";

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const canonicalize = require("canonicalize") as (input: unknown) => string | undefined;

/**
 * RFC 8785 JSON Canonicalization Scheme (JCS).
 * Returns a UTF-8 string; hashing/signing should be done over its UTF-8 bytes.
 */
export function jcsCanonicalize(value: unknown): string {
  // canonicalize returns string or undefined; undefined means non-JSON value.
  const out = canonicalize(value as any);
  if (typeof out !== "string") throw new Error("JCS canonicalization failed: value is not JSON-serializable");
  return out;
}


