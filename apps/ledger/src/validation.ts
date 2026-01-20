/**
 * Validation utilities for commitment records.
 */

import type { CommitmentRecord } from "@trident/verifier/src/types.js";

/**
 * Validate a commitment record has all required fields.
 */
export function validateCommitmentRecord(record: unknown): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (!record || typeof record !== "object") {
    return { valid: false, errors: ["commitment_record must be an object"] };
  }

  const r = record as Record<string, unknown>;

  // Required fields
  const requiredFields = [
    "bundle_hash",
    "commit_id",
    "commit_version",
    "merkle_root",
    "publisher",
    "submitted_at",
    "visibility"
  ];

  for (const field of requiredFields) {
    if (!(field in r)) {
      errors.push(`Missing required field: ${field}`);
    }
  }

  // Validate publisher object
  if (r.publisher) {
    if (typeof r.publisher !== "object" || r.publisher === null) {
      errors.push("publisher must be an object");
    } else {
      const pub = r.publisher as Record<string, unknown>;
      if (!pub.pubkey_ed25519 || typeof pub.pubkey_ed25519 !== "string") {
        errors.push("publisher.pubkey_ed25519 must be a string");
      }
      if (!pub.publisher_id || typeof pub.publisher_id !== "string") {
        errors.push("publisher.publisher_id must be a string");
      }
      if (!pub.sig_ed25519 || typeof pub.sig_ed25519 !== "string") {
        errors.push("publisher.sig_ed25519 must be a string");
      }
    }
  }

  // Validate hash formats (should start with "sha256:")
  if (r.bundle_hash && typeof r.bundle_hash === "string" && !r.bundle_hash.startsWith("sha256:")) {
    errors.push("bundle_hash must be in format 'sha256:...'");
  }
  if (r.merkle_root && typeof r.merkle_root === "string" && !r.merkle_root.startsWith("sha256:")) {
    errors.push("merkle_root must be in format 'sha256:...'");
  }

  // Validate timestamp format (RFC3339)
  if (r.submitted_at && typeof r.submitted_at === "string") {
    try {
      const date = new Date(r.submitted_at);
      if (isNaN(date.getTime())) {
        errors.push("submitted_at must be a valid RFC3339 timestamp");
      }
    } catch {
      errors.push("submitted_at must be a valid RFC3339 timestamp");
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}
