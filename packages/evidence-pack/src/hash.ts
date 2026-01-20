/**
 * Content-addressed hashing for evidence items.
 */

import { sha256 } from "@trident/canonical";

/**
 * Compute hash of evidence content/snippet for integrity checking.
 */
export function hashEvidenceContent(snippet: string | null | undefined): string {
  const content = snippet || "";
  const hash = sha256(Buffer.from(content, "utf-8"));
  // Format as lowercase hex string
  return hash.toString("hex");
}

/**
 * Generate evidence_id from hash (for content-addressed IDs).
 */
export function evidenceIdFromHash(hash: string, prefix = "ev"): string {
  return `${prefix}_${hash.slice(0, 16)}`;
}
