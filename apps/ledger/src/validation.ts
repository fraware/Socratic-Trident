/**
 * Validation utilities for commitment records.
 */

import type { CommitmentRecord } from "@trident/verifier";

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
  if (r.debate_id !== undefined && typeof r.debate_id !== "string") {
    errors.push("debate_id must be a string when provided");
  }
  if (r.request_id !== undefined && typeof r.request_id !== "string") {
    errors.push("request_id must be a string when provided");
  }
  if (r.ingestion_source !== undefined && typeof r.ingestion_source !== "string") {
    errors.push("ingestion_source must be a string when provided");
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

export interface RecordsQuery {
  cursor?: string;
  limit?: string;
  from?: string;
  to?: string;
  commit_id?: string;
  bundle_hash?: string;
  visibility?: string;
  publisher_id?: string;
  debate_id?: string;
}

export function validateRecordsQuery(query: RecordsQuery): {
  valid: boolean;
  errors: string[];
  normalized: {
    cursor?: string;
    limit: number;
    from?: string;
    to?: string;
    commit_id?: string;
    bundle_hash?: string;
    visibility?: string;
    publisher_id?: string;
    debate_id?: string;
  };
} {
  const errors: string[] = [];
  const normalized: {
    cursor?: string;
    limit: number;
    from?: string;
    to?: string;
    commit_id?: string;
    bundle_hash?: string;
    visibility?: string;
    publisher_id?: string;
    debate_id?: string;
  } = { limit: 25 };

  if (query.limit !== undefined) {
    const parsed = Number.parseInt(query.limit, 10);
    if (!Number.isFinite(parsed) || Number.isNaN(parsed)) {
      errors.push("limit must be an integer");
    } else if (parsed < 1 || parsed > 100) {
      errors.push("limit must be between 1 and 100");
    } else {
      normalized.limit = parsed;
    }
  }

  if (query.cursor !== undefined && typeof query.cursor === "string" && query.cursor.trim() !== "") {
    normalized.cursor = query.cursor;
  }
  if (query.commit_id !== undefined && query.commit_id.trim() !== "") {
    normalized.commit_id = query.commit_id;
  }
  if (query.bundle_hash !== undefined && query.bundle_hash.trim() !== "") {
    if (!query.bundle_hash.startsWith("sha256:")) {
      errors.push("bundle_hash must be in format 'sha256:...'");
    } else {
      normalized.bundle_hash = query.bundle_hash;
    }
  }
  if (query.from !== undefined && query.from.trim() !== "") {
    const from = Date.parse(query.from);
    if (Number.isNaN(from)) {
      errors.push("from must be a valid ISO-8601 timestamp");
    } else {
      normalized.from = query.from;
    }
  }
  if (query.visibility !== undefined && query.visibility.trim() !== "") {
    normalized.visibility = query.visibility.trim();
  }
  if (query.publisher_id !== undefined && query.publisher_id.trim() !== "") {
    normalized.publisher_id = query.publisher_id.trim();
  }
  if (query.debate_id !== undefined && query.debate_id.trim() !== "") {
    normalized.debate_id = query.debate_id.trim();
  }
  if (query.to !== undefined && query.to.trim() !== "") {
    const to = Date.parse(query.to);
    if (Number.isNaN(to)) {
      errors.push("to must be a valid ISO-8601 timestamp");
    } else {
      normalized.to = query.to;
    }
  }

  if (normalized.from && normalized.to) {
    const from = Date.parse(normalized.from);
    const to = Date.parse(normalized.to);
    if (from > to) {
      errors.push("from must be less than or equal to to");
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    normalized,
  };
}

export function validateCommitId(commitId: string | undefined): {
  valid: boolean;
  errors: string[];
} {
  if (!commitId || commitId.trim() === "") {
    return { valid: false, errors: ["commit_id is required"] };
  }
  return { valid: true, errors: [] };
}

export function validateBundleHash(bundleHash: string | undefined): {
  valid: boolean;
  errors: string[];
} {
  if (!bundleHash || bundleHash.trim() === "") {
    return { valid: false, errors: ["bundle_hash is required"] };
  }
  if (!bundleHash.startsWith("sha256:")) {
    return { valid: false, errors: ["bundle_hash must be in format 'sha256:...'"] };
  }
  return { valid: true, errors: [] };
}
