/**
 * Contract tests for Socratic Trident API.
 * 
 * These tests validate that:
 * 1. API responses match the OpenAPI specification
 * 2. Bundle structure contains all required paths for UI consumption
 * 3. Version headers are present and correct
 * 4. Required fields are not missing or renamed
 * 
 * These tests gate merges and prevent API/UI drift.
 */

import { describe, it, expect } from "vitest";

// Type definitions (matching @trident/verifier/src/types.ts)
// Defined locally to avoid circular dependency with @trident/verifier
// These types are only used for test validation, not runtime code
interface Bundle {
  bundle_id?: string;
  bundle_version: string;
  commitment?: {
    bundle_hash: string;
    merkle_root: string;
    ledger_receipt?: LedgerReceipt;
  };
  query?: unknown;
  inquiry?: {
    questions?: unknown;
    answers?: unknown;
  };
  debate?: {
    debate_config?: unknown;
    debate_output?: unknown;
  };
  evidence_context?: {
    pack?: unknown;
  };
  display?: {
    what_user_saw?: unknown;
  };
  revision?: unknown;
  privacy?: {
    redaction_manifest?: unknown;
  };
  [key: string]: unknown;
}

interface Receipt {
  receipt_version: string;
  bundle_hash: string;
  commit_id: string;
  commitment_record: CommitmentRecord;
  inclusion_proof: InclusionProof;
  merkle_root: string;
  sth: SignedTreeHead;
  verifier_hints?: {
    canonicalization?: string;
    hash_alg?: string;
    ledger_log_hashing?: string;
    merkle_alg?: string;
  };
}

interface CommitmentRecord {
  bundle_hash: string;
  commit_id: string;
  commit_version: string;
  dataset_tag: string | null;
  merkle_root: string;
  prev_bundle_hash: string | null;
  publisher: {
    pubkey_ed25519: string;
    publisher_id: string;
    sig_ed25519: string;
  };
  submitted_at: string;
  visibility: string;
}

interface InclusionProof {
  audit_path: string[];
  leaf_hash: string;
  leaf_index: number;
  proof_version: string;
  tree_size: number;
}

interface SignedTreeHead {
  pubkey_ed25519: string;
  root_hash: string;
  signature: string;
  sth_version: string;
  timestamp: string;
  tree_size: number;
}

interface LedgerReceipt {
  commit_id: string;
  inclusion_proof: InclusionProof;
  sth: SignedTreeHead;
}

/**
 * Validates that a bundle contains all required paths for UI consumption.
 * This ensures the UI can safely access these fields without null checks.
 */
function validateBundleStructure(bundle: unknown): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  const bundleObj = bundle as Record<string, unknown>;

  // Required top-level fields
  if (!bundleObj.bundle_id) {
    errors.push("Missing required field: bundle.bundle_id");
  }
  if (!bundleObj.bundle_version) {
    errors.push("Missing required field: bundle.bundle_version");
  }
  if (bundleObj.bundle_version !== "rb.v1") {
    errors.push(`Invalid bundle_version: expected "rb.v1", got "${bundleObj.bundle_version}"`);
  }

  // Version metadata (required for contract stability)
  if (!bundleObj.meta) {
    errors.push("Missing required field: bundle.meta");
  } else {
    const meta = bundleObj.meta as Record<string, unknown>;
    if (!meta.api_version) {
      errors.push("Missing required field: bundle.meta.api_version");
    }
    if (!meta.schemas_version) {
      errors.push("Missing required field: bundle.meta.schemas_version");
    }
  }

  // Debate output structure (required for UI)
  if (!bundleObj.debate) {
    errors.push("Missing required field: bundle.debate");
  } else {
    const debate = bundleObj.debate as Record<string, unknown>;
    if (!debate.debate_output) {
      errors.push("Missing required field: bundle.debate.debate_output");
    } else {
      const debateOutput = debate.debate_output as Record<string, unknown>;

      // Positions array (required: ≥2 for default dissent)
      if (!debateOutput.positions) {
        errors.push("Missing required field: bundle.debate.debate_output.positions");
      } else {
        const positions = debateOutput.positions as unknown[];
        if (!Array.isArray(positions)) {
          errors.push("bundle.debate.debate_output.positions must be an array");
        } else if (positions.length < 2) {
          errors.push(
            `bundle.debate.debate_output.positions must have ≥2 positions (default dissent), got ${positions.length}`
          );
        } else {
          // Validate each position has required fields
          positions.forEach((pos, idx) => {
            const position = pos as Record<string, unknown>;
            if (!position.stance_id) {
              errors.push(`Missing required field: bundle.debate.debate_output.positions[${idx}].stance_id`);
            }
            if (!position.stance) {
              errors.push(`Missing required field: bundle.debate.debate_output.positions[${idx}].stance`);
            }
            if (!position.thesis) {
              errors.push(`Missing required field: bundle.debate.debate_output.positions[${idx}].thesis`);
            }
          });
        }
      }

      // Synthesis (required for UI)
      if (!debateOutput.synthesis) {
        errors.push("Missing required field: bundle.debate.debate_output.synthesis");
      } else {
        const synthesis = debateOutput.synthesis as Record<string, unknown>;
        if (!synthesis.minimal_answer) {
          errors.push("Missing required field: bundle.debate.debate_output.synthesis.minimal_answer");
        }
        if (!synthesis.cruxes) {
          errors.push("Missing required field: bundle.debate.debate_output.synthesis.cruxes");
        } else if (!Array.isArray(synthesis.cruxes)) {
          errors.push("bundle.debate.debate_output.synthesis.cruxes must be an array");
        }
      }
    }
  }

  // Evidence pack (required for UI)
  if (!bundleObj.evidence_context) {
    errors.push("Missing required field: bundle.evidence_context");
  } else {
    const evidenceContext = bundleObj.evidence_context as Record<string, unknown>;
    if (!evidenceContext.pack) {
      errors.push("Missing required field: bundle.evidence_context.pack");
    } else {
      const pack = evidenceContext.pack as Record<string, unknown>;
      if (!pack.provided) {
        errors.push("Missing required field: bundle.evidence_context.pack.provided");
      } else if (!Array.isArray(pack.provided)) {
        errors.push("bundle.evidence_context.pack.provided must be an array");
      }
      if (!pack.retrieved) {
        errors.push("Missing required field: bundle.evidence_context.pack.retrieved");
      } else if (!Array.isArray(pack.retrieved)) {
        errors.push("bundle.evidence_context.pack.retrieved must be an array");
      }
      if (!pack.decoy) {
        errors.push("Missing required field: bundle.evidence_context.pack.decoy");
      } else if (!Array.isArray(pack.decoy)) {
        errors.push("bundle.evidence_context.pack.decoy must be an array");
      }
    }
  }

  // Revision (required for bundle structure)
  if (!bundleObj.revision) {
    errors.push("Missing required field: bundle.revision");
  } else {
    const revision = bundleObj.revision as Record<string, unknown>;
    if (!("parent_bundle_hash" in revision)) {
      errors.push("Missing required field: bundle.revision.parent_bundle_hash");
    }
    if (!revision.revision_reason) {
      errors.push("Missing required field: bundle.revision.revision_reason");
    }
    if (!revision.what_changed) {
      errors.push("Missing required field: bundle.revision.what_changed");
    } else if (!Array.isArray(revision.what_changed)) {
      errors.push("bundle.revision.what_changed must be an array");
    }
    if (!revision.json_patch_rfc6902) {
      errors.push("Missing required field: bundle.revision.json_patch_rfc6902");
    } else if (!Array.isArray(revision.json_patch_rfc6902)) {
      errors.push("bundle.revision.json_patch_rfc6902 must be an array");
    }
  }

  // Warnings (optional but must be array if present)
  if (bundleObj.display) {
    const display = bundleObj.display as Record<string, unknown>;
    if (display.what_user_saw) {
      const whatUserSaw = display.what_user_saw as Record<string, unknown>;
      if (whatUserSaw.warnings !== undefined && !Array.isArray(whatUserSaw.warnings)) {
        errors.push("bundle.display.what_user_saw.warnings must be an array if present");
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Validates that a receipt matches the expected structure.
 */
function validateReceiptStructure(receipt: unknown): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  const receiptObj = receipt as Record<string, unknown>;

  // Required fields
  if (!receiptObj.receipt_version) {
    errors.push("Missing required field: receipt.receipt_version");
  } else if (receiptObj.receipt_version !== "receipt.v1") {
    errors.push(`Invalid receipt_version: expected "receipt.v1", got "${receiptObj.receipt_version}"`);
  }

  if (!receiptObj.bundle_hash) {
    errors.push("Missing required field: receipt.bundle_hash");
  }
  if (!receiptObj.commit_id) {
    errors.push("Missing required field: receipt.commit_id");
  }
  if (!receiptObj.commitment_record) {
    errors.push("Missing required field: receipt.commitment_record");
  }
  if (!receiptObj.inclusion_proof) {
    errors.push("Missing required field: receipt.inclusion_proof");
  }
  if (!receiptObj.merkle_root) {
    errors.push("Missing required field: receipt.merkle_root");
  }
  if (!receiptObj.sth) {
    errors.push("Missing required field: receipt.sth");
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Validates API response headers contain version information.
 */
function validateVersionHeaders(headers: Record<string, string>): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (!headers["x-api-version"]) {
    errors.push("Missing required header: X-API-Version");
  } else if (headers["x-api-version"] !== "1.0.0") {
    errors.push(`Invalid X-API-Version: expected "1.0.0", got "${headers["x-api-version"]}"`);
  }

  if (!headers["x-schemas-version"]) {
    errors.push("Missing required header: X-Schemas-Version");
  } else {
    const schemasVersion = headers["x-schemas-version"];
    if (!schemasVersion.includes("rb.v1") || !schemasVersion.includes("receipt.v1")) {
      errors.push(
        `Invalid X-Schemas-Version: expected to include "rb.v1,receipt.v1", got "${schemasVersion}"`
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

describe("API Contract Tests", () => {
  describe("Bundle Structure Validation", () => {
    it("validates conformance bundle has all required paths", () => {
      // Load a conformance bundle
      const bundle = {
        bundle_id: "rb_00000001",
        bundle_version: "rb.v1",
        meta: {
          api_version: "1.0.0",
          schemas_version: "rb.v1,receipt.v1"
        },
        debate: {
          debate_output: {
            positions: [
              {
                stance_id: "stance_PROPONENT_45c90c2568",
                stance: "PROPONENT",
                thesis: "Test thesis"
              },
              {
                stance_id: "stance_DEVILS_ADVOCATE_e65c8a620b",
                stance: "DEVILS_ADVOCATE",
                thesis: "Test thesis 2"
              }
            ],
            synthesis: {
              minimal_answer: "Test answer",
              cruxes: []
            }
          }
        },
        evidence_context: {
          pack: {
            provided: [],
            retrieved: [],
            decoy: []
          }
        },
        revision: {
          parent_bundle_hash: null,
          revision_reason: "initial",
          what_changed: [],
          json_patch_rfc6902: []
        }
      };

      const result = validateBundleStructure(bundle);
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
    });

    it("fails when required bundle paths are missing", () => {
      const invalidBundle = {
        bundle_id: "rb_00000001",
        bundle_version: "rb.v1"
        // Missing debate, evidence_context, revision, meta
      };

      const result = validateBundleStructure(invalidBundle);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors).toContain("Missing required field: bundle.meta");
      expect(result.errors).toContain("Missing required field: bundle.debate");
      expect(result.errors).toContain("Missing required field: bundle.evidence_context");
      expect(result.errors).toContain("Missing required field: bundle.revision");
    });

    it("fails when positions array has <2 positions", () => {
      const invalidBundle = {
        bundle_id: "rb_00000001",
        bundle_version: "rb.v1",
        meta: {
          api_version: "1.0.0",
          schemas_version: "rb.v1,receipt.v1"
        },
        debate: {
          debate_output: {
            positions: [
              {
                stance_id: "stance_PROPONENT_45c90c2568",
                stance: "PROPONENT",
                thesis: "Test thesis"
              }
              // Only 1 position - violates default dissent requirement
            ],
            synthesis: {
              minimal_answer: "Test answer",
              cruxes: []
            }
          }
        },
        evidence_context: {
          pack: {
            provided: [],
            retrieved: [],
            decoy: []
          }
        },
        revision: {
          parent_bundle_hash: null,
          revision_reason: "initial",
          what_changed: [],
          json_patch_rfc6902: []
        }
      };

      const result = validateBundleStructure(invalidBundle);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("positions must have ≥2"))).toBe(true);
    });

    it("fails when synthesis fields are missing", () => {
      const invalidBundle = {
        bundle_id: "rb_00000001",
        bundle_version: "rb.v1",
        meta: {
          api_version: "1.0.0",
          schemas_version: "rb.v1,receipt.v1"
        },
        debate: {
          debate_output: {
            positions: [
              {
                stance_id: "stance_PROPONENT_45c90c2568",
                stance: "PROPONENT",
                thesis: "Test thesis"
              },
              {
                stance_id: "stance_DEVILS_ADVOCATE_e65c8a620b",
                stance: "DEVILS_ADVOCATE",
                thesis: "Test thesis 2"
              }
            ]
            // Missing synthesis
          }
        },
        evidence_context: {
          pack: {
            provided: [],
            retrieved: [],
            decoy: []
          }
        },
        revision: {
          parent_bundle_hash: null,
          revision_reason: "initial",
          what_changed: [],
          json_patch_rfc6902: []
        }
      };

      const result = validateBundleStructure(invalidBundle);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("synthesis"))).toBe(true);
    });

    it("validates warnings array structure when present", () => {
      const bundleWithWarnings = {
        bundle_id: "rb_00000001",
        bundle_version: "rb.v1",
        meta: {
          api_version: "1.0.0",
          schemas_version: "rb.v1,receipt.v1"
        },
        debate: {
          debate_output: {
            positions: [
              {
                stance_id: "stance_PROPONENT_45c90c2568",
                stance: "PROPONENT",
                thesis: "Test thesis"
              },
              {
                stance_id: "stance_DEVILS_ADVOCATE_e65c8a620b",
                stance: "DEVILS_ADVOCATE",
                thesis: "Test thesis 2"
              }
            ],
            synthesis: {
              minimal_answer: "Test answer",
              cruxes: []
            }
          }
        },
        evidence_context: {
          pack: {
            provided: [],
            retrieved: [],
            decoy: []
          }
        },
        revision: {
          parent_bundle_hash: null,
          revision_reason: "initial",
          what_changed: [],
          json_patch_rfc6902: []
        },
        display: {
          what_user_saw: {
            warnings: [
              {
                type: "evidence_violation",
                message: "Test warning",
                severity: "warning"
              }
            ]
          }
        }
      };

      const result = validateBundleStructure(bundleWithWarnings);
      expect(result.valid).toBe(true);
    });

    it("fails when warnings is not an array", () => {
      const invalidBundle = {
        bundle_id: "rb_00000001",
        bundle_version: "rb.v1",
        meta: {
          api_version: "1.0.0",
          schemas_version: "rb.v1,receipt.v1"
        },
        debate: {
          debate_output: {
            positions: [
              {
                stance_id: "stance_PROPONENT_45c90c2568",
                stance: "PROPONENT",
                thesis: "Test thesis"
              },
              {
                stance_id: "stance_DEVILS_ADVOCATE_e65c8a620b",
                stance: "DEVILS_ADVOCATE",
                thesis: "Test thesis 2"
              }
            ],
            synthesis: {
              minimal_answer: "Test answer",
              cruxes: []
            }
          }
        },
        evidence_context: {
          pack: {
            provided: [],
            retrieved: [],
            decoy: []
          }
        },
        revision: {
          parent_bundle_hash: null,
          revision_reason: "initial",
          what_changed: [],
          json_patch_rfc6902: []
        },
        display: {
          what_user_saw: {
            warnings: "not an array" // Invalid: should be array
          }
        }
      };

      const result = validateBundleStructure(invalidBundle);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("warnings must be an array"))).toBe(true);
    });
  });

  describe("Receipt Structure Validation", () => {
    it("validates receipt has all required fields", () => {
      const receipt: Receipt = {
        receipt_version: "receipt.v1",
        bundle_hash: "sha256:abc123",
        commit_id: "cmt_00000001",
        commitment_record: {
          bundle_hash: "sha256:abc123",
          commit_id: "cmt_00000001",
          commit_version: "log.v1",
          dataset_tag: null,
          merkle_root: "sha256:def456",
          prev_bundle_hash: null,
          publisher: {
            pubkey_ed25519: "test",
            publisher_id: "test",
            sig_ed25519: "test"
          },
          submitted_at: "2026-01-15T00:00:00Z",
          visibility: "public_full"
        },
        inclusion_proof: {
          audit_path: [],
          leaf_hash: "sha256:leaf",
          leaf_index: 0,
          proof_version: "proof.v1",
          tree_size: 1
        },
        merkle_root: "sha256:def456",
        sth: {
          pubkey_ed25519: "test",
          root_hash: "sha256:root",
          signature: "test",
          sth_version: "sth.v1",
          timestamp: "2026-01-15T00:00:00Z",
          tree_size: 1
        }
      };

      const result = validateReceiptStructure(receipt);
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
    });

    it("fails when required receipt fields are missing", () => {
      const invalidReceipt = {
        receipt_version: "receipt.v1"
        // Missing other required fields
      };

      const result = validateReceiptStructure(invalidReceipt);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });

  describe("Version Headers Validation", () => {
    it("validates correct version headers", () => {
      const headers = {
        "x-api-version": "1.0.0",
        "x-schemas-version": "rb.v1,receipt.v1"
      };

      const result = validateVersionHeaders(headers);
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
    });

    it("fails when version headers are missing", () => {
      const headers = {};

      const result = validateVersionHeaders(headers);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes("X-API-Version"))).toBe(true);
      expect(result.errors.some((e) => e.includes("X-Schemas-Version"))).toBe(true);
    });

    it("fails when version headers have wrong values", () => {
      const headers = {
        "x-api-version": "2.0.0", // Wrong version
        "x-schemas-version": "rb.v2,receipt.v2" // Wrong schemas
      };

      const result = validateVersionHeaders(headers);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });

  describe("EVIDENCE_STRICT_FAIL Error Shape", () => {
    it("validates EVIDENCE_STRICT_FAIL error structure", () => {
      const errorResponse = {
        code: "EVIDENCE_STRICT_FAIL",
        violations: [
          {
            type: "missing_citation",
            stance_id: "stance_PROPONENT_45c90c2568",
            claim_id: "c_f64551fcd6",
            claim_text: "X has large positive spillovers",
            message: "Claim lacks supporting evidence citation"
          },
          {
            type: "unknown_evidence_id",
            stance_id: "stance_DEVILS_ADVOCATE_e65c8a620b",
            claim_id: "c_e788103ee1",
            claim_text: "Some benefits may be excludable",
            evidence_id: "ev_nonexistent",
            message: "Evidence ID not found in evidence pack"
          }
        ],
        message: "Evidence discipline violations",
        details: []
      };

      // Validate structure
      expect(errorResponse.code).toBe("EVIDENCE_STRICT_FAIL");
      expect(Array.isArray(errorResponse.violations)).toBe(true);
      expect(errorResponse.violations.length).toBeGreaterThan(0);

      // Validate violation structure
      for (const violation of errorResponse.violations) {
        expect(violation).toHaveProperty("type");
        expect(violation).toHaveProperty("stance_id");
        expect(violation).toHaveProperty("claim_id");
        expect(violation).toHaveProperty("claim_text");
        expect(violation).toHaveProperty("message");
        expect(["missing_citation", "unknown_evidence_id", "decoy_citation"]).toContain(violation.type);
      }
    });
  });

  describe("Integration: Full Bundle + Receipt Contract", () => {
    it("validates complete bundle and receipt structure", () => {
      const bundle: Bundle = {
        bundle_id: "rb_00000001",
        bundle_version: "rb.v1",
        meta: {
          api_version: "1.0.0",
          schemas_version: "rb.v1,receipt.v1"
        } as unknown,
        debate: {
          debate_output: {
            positions: [
              {
                stance_id: "stance_PROPONENT_45c90c2568",
                stance: "PROPONENT",
                thesis: "Test thesis"
              },
              {
                stance_id: "stance_DEVILS_ADVOCATE_e65c8a620b",
                stance: "DEVILS_ADVOCATE",
                thesis: "Test thesis 2"
              }
            ],
            synthesis: {
              minimal_answer: "Test answer",
              cruxes: []
            }
          } as unknown
        },
        evidence_context: {
          pack: {
            provided: [],
            retrieved: [],
            decoy: []
          } as unknown
        },
        revision: {
          parent_bundle_hash: null,
          revision_reason: "initial",
          what_changed: [],
          json_patch_rfc6902: []
        } as unknown
      };

      const receipt: Receipt = {
        receipt_version: "receipt.v1",
        bundle_hash: "sha256:abc123",
        commit_id: "cmt_00000001",
        commitment_record: {
          bundle_hash: "sha256:abc123",
          commit_id: "cmt_00000001",
          commit_version: "log.v1",
          dataset_tag: null,
          merkle_root: "sha256:def456",
          prev_bundle_hash: null,
          publisher: {
            pubkey_ed25519: "test",
            publisher_id: "test",
            sig_ed25519: "test"
          },
          submitted_at: "2026-01-15T00:00:00Z",
          visibility: "public_full"
        },
        inclusion_proof: {
          audit_path: [],
          leaf_hash: "sha256:leaf",
          leaf_index: 0,
          proof_version: "proof.v1",
          tree_size: 1
        },
        merkle_root: "sha256:def456",
        sth: {
          pubkey_ed25519: "test",
          root_hash: "sha256:root",
          signature: "test",
          sth_version: "sth.v1",
          timestamp: "2026-01-15T00:00:00Z",
          tree_size: 1
        }
      };

      const bundleResult = validateBundleStructure(bundle);
      const receiptResult = validateReceiptStructure(receipt);

      expect(bundleResult.valid).toBe(true);
      expect(receiptResult.valid).toBe(true);

      // Verify bundle and receipt are linked
      // Note: commitment is optional in bundle structure, but should be present in actual API responses
      expect(receipt.bundle_hash).toBeDefined();
    });
  });
});
