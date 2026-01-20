import { createHash } from "node:crypto";
import type { Sha256Digest } from "./types.js";

export function sha256Hex(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

export function sha256Digest(data: Uint8Array): Sha256Digest {
  return `sha256:${sha256Hex(data)}`;
}


