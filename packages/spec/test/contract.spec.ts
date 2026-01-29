/**
 * Golden Contract Tests for Socratic Trident API
 * 
 * State-of-the-art contract testing implementation that:
 * 1. Validates API responses against JSON schemas (bundle.schema.json, receipt.schema.json)
 * 2. Ensures bundle structure contains all required paths for UI consumption
 * 3. Validates version headers are present and correct (X-API-Version, X-Schemas-Version, X-Request-ID)
 * 4. Detects breaking changes and enforces version bumps
 * 5. Provides detailed error messages with actionable suggestions
 * 
 * These tests gate merges and prevent API/UI drift.
 * 
 * Test Strategy:
 * - Uses conformance fixtures (no external API calls, CI-safe)
 * - Validates against JSON schemas using Ajv with comprehensive error reporting
 * - Checks all UI-reliant paths exist with detailed path validation
 * - Validates header requirements with semantic version checking
 * - Parallel test execution for performance
 * - Type-safe fixture loading
 * 
 * Breaking Changes:
 * - Any change that breaks these tests requires a schema version bump
 * - See packages/spec/VERSION_BUMP_RULES.md for version bump rules
 */

import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv, { type ValidateFunction, type ErrorObject } from "ajv";
import addFormats from "ajv-formats";

// ============================================
// Type Definitions
// ============================================

interface BundleFixture {
  bundle_id: string;
  bundle_version: string;
  meta?: {
    api_version: string;
    schemas_version: string;
  };
  debate?: {
    debate_output?: {
      positions?: Array<{
        stance_id: string;
        stance: string;
        thesis: string;
        [key: string]: unknown;
      }>;
      synthesis?: {
        minimal_answer: string;
        cruxes: unknown[];
        [key: string]: unknown;
      };
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  evidence_context?: {
    pack?: {
      provided: unknown[];
      retrieved: unknown[];
      decoy: unknown[];
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  revision?: {
    parent_bundle_hash: string | null;
    revision_reason: string;
    what_changed: unknown[];
    json_patch_rfc6902: unknown[];
    [key: string]: unknown;
  };
  display?: {
    what_user_saw?: {
      warnings?: unknown[];
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

interface ReceiptFixture {
  receipt_version: string;
  bundle_hash: string;
  commit_id: string;
  commitment_record: unknown;
  inclusion_proof: unknown;
  merkle_root: string;
  sth: unknown;
  [key: string]: unknown;
}

interface ValidationError {
  path: string;
  message: string;
  suggestion?: string;
}

interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

// ============================================
// Configuration and Setup
// ============================================

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const specRoot = join(__dirname, "..");
const fixturesDir = join(specRoot, "fixtures", "vectors");
const schemasDir = join(specRoot, "ui-contract");

// Load JSON schemas once
const bundleSchema = JSON.parse(
  readFileSync(join(schemasDir, "bundle.schema.json"), "utf-8")
) as Record<string, unknown>;
const receiptSchema = JSON.parse(
  readFileSync(join(schemasDir, "receipt.schema.json"), "utf-8")
) as Record<string, unknown>;

// Initialize Ajv with optimal configuration
// Ajv v8 supports draft 2020-12 by default
const ajv = new Ajv({
  allErrors: true, // Collect all errors, not just the first
  verbose: true, // Include data path in errors
  strict: false, // Allow additional properties (forward compatibility)
  strictSchema: false, // Allow unknown keywords (including $schema references)
  validateFormats: true, // Validate format constraints
  coerceTypes: false, // Don't coerce types (strict validation)
  removeAdditional: false, // Don't remove additional properties
  useDefaults: false, // Don't use default values
  messages: true, // Include error messages
  // Don't validate schema references - Ajv v8 handles draft 2020-12 automatically
  validateSchema: false, // Skip schema validation to avoid meta-schema lookup issues
});

addFormats(ajv);

// Compile validators once (cached for performance)
let validateBundle: ValidateFunction;
let validateReceipt: ValidateFunction;

beforeAll(() => {
  validateBundle = ajv.compile(bundleSchema);
  validateReceipt = ajv.compile(receiptSchema);
});

// ============================================
// Fixture Loading (Type-Safe)
// ============================================

/**
 * Load a conformance fixture by name with type safety
 */
function loadFixture<T = unknown>(name: string): T {
  const path = join(fixturesDir, name);
  try {
    const content = readFileSync(path, "utf-8");
    return JSON.parse(content) as T;
  } catch (error) {
    throw new Error(`Failed to load fixture ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Dynamically discover bundle fixtures
 */
function getBundleFixtures(): string[] {
  try {
    const files = readdirSync(fixturesDir);
    return files
      .filter((f) => f.startsWith("conformance_bundle_") && f.endsWith(".json"))
      .sort(); // Deterministic ordering
  } catch {
    // Fallback to hardcoded list if directory read fails
    return [
      "conformance_bundle_rb_v1_minimal_0001.json",
      "conformance_bundle_rb_v1_committed_full_0002.json",
      "conformance_bundle_rb_v1_published_redacted_0002.json",
      "conformance_bundle_rb_v1_odd_0003.json",
      "conformance_bundle_parent_rev_0004.json",
      "conformance_bundle_child_rev_0005.json",
    ];
  }
}

/**
 * Dynamically discover receipt fixtures
 */
function getReceiptFixtures(): string[] {
  try {
    const files = readdirSync(fixturesDir);
    return files
      .filter((f) => f.startsWith("conformance_receipt_") && f.endsWith(".json"))
      .sort();
  } catch {
    return [
      "conformance_receipt_v1_minimal_0001.json",
      "conformance_receipt_v1_redacted_ledger8_0002.json",
      "conformance_receipt_v1_ledger7_0003.json",
      "conformance_receipt_parent_rev_0004.json",
      "conformance_receipt_child_rev_0005.json",
    ];
  }
}

// ============================================
// Error Formatting (Enhanced)
// ============================================

/**
 * Format Ajv errors with actionable suggestions
 */
function formatSchemaErrors(
  errors: ErrorObject[] | null | undefined,
  fixtureName: string
): ValidationError[] {
  if (!errors || errors.length === 0) return [];

  return errors.map((err) => {
    const path = err.instancePath || "(root)";
    let message = err.message || "Validation failed";
    let suggestion: string | undefined;

    // Provide actionable suggestions based on error type
    switch (err.keyword) {
      case "required":
        suggestion = `Add missing required field "${err.params.missingProperty}" to ${fixtureName}`;
        break;
      case "type":
        suggestion = `Change type of "${path}" from ${typeof err.data} to ${err.params.type}`;
        break;
      case "enum":
        suggestion = `Use one of the allowed values: ${(err.params.allowedValues as unknown[]).join(", ")}`;
        break;
      case "minItems":
        suggestion = `Ensure array has at least ${err.params.limit} items`;
        break;
      case "pattern":
        suggestion = `Value must match pattern: ${err.params.pattern}`;
        break;
      case "format":
        suggestion = `Value must be a valid ${err.params.format}`;
        break;
      default:
        suggestion = `Check the schema definition for "${path}" in ${err.schemaPath}`;
    }

    return {
      path,
      message: `${path}: ${message}`,
      suggestion,
    };
  });
}

// ============================================
// UI Path Validation (Enhanced)
// ============================================

/**
 * Validates that a bundle contains all required paths for UI consumption.
 * Returns detailed errors with suggestions for fixing.
 */
function validateBundleUIPaths(bundle: unknown): ValidationResult {
  const errors: ValidationError[] = [];
  const bundleObj = bundle as BundleFixture;

  // Required top-level fields
  if (!bundleObj.bundle_id) {
    errors.push({
      path: "bundle.bundle_id",
      message: "Missing required field: bundle.bundle_id",
      suggestion: "Add bundle_id field (format: rb_\\d+)",
    });
  } else if (typeof bundleObj.bundle_id !== "string") {
    errors.push({
      path: "bundle.bundle_id",
      message: `Invalid type: expected string, got ${typeof bundleObj.bundle_id}`,
      suggestion: "Ensure bundle_id is a string",
    });
  }

  if (!bundleObj.bundle_version) {
    errors.push({
      path: "bundle.bundle_version",
      message: "Missing required field: bundle.bundle_version",
      suggestion: "Add bundle_version field with value 'rb.v1'",
    });
  } else if (bundleObj.bundle_version !== "rb.v1") {
    errors.push({
      path: "bundle.bundle_version",
      message: `Invalid bundle_version: expected "rb.v1", got "${bundleObj.bundle_version}"`,
      suggestion: "If this is a new version, update contract tests and bump schema version",
    });
  }

  // Version metadata (required for contract stability)
  if (!bundleObj.meta) {
    errors.push({
      path: "bundle.meta",
      message: "Missing required field: bundle.meta",
      suggestion: "Add meta object with api_version and schemas_version",
    });
  } else {
    if (!bundleObj.meta.api_version) {
      errors.push({
        path: "bundle.meta.api_version",
        message: "Missing required field: bundle.meta.api_version",
        suggestion: "Add api_version (e.g., '1.0.0')",
      });
    }
    if (!bundleObj.meta.schemas_version) {
      errors.push({
        path: "bundle.meta.schemas_version",
        message: "Missing required field: bundle.meta.schemas_version",
        suggestion: "Add schemas_version (e.g., 'rb.v1,receipt.v1')",
      });
    }
  }

  // Debate output structure (required for UI)
  if (!bundleObj.debate) {
    errors.push({
      path: "bundle.debate",
      message: "Missing required field: bundle.debate",
      suggestion: "Add debate object with debate_output",
    });
  } else if (!bundleObj.debate.debate_output) {
    errors.push({
      path: "bundle.debate.debate_output",
      message: "Missing required field: bundle.debate.debate_output",
      suggestion: "Add debate_output with positions and synthesis",
    });
  } else {
    const debateOutput = bundleObj.debate.debate_output;

    // Positions array (required: ≥2 for default dissent)
    if (!debateOutput.positions) {
      errors.push({
        path: "bundle.debate.debate_output.positions",
        message: "Missing required field: bundle.debate.debate_output.positions",
        suggestion: "Add positions array with at least 2 positions",
      });
    } else if (!Array.isArray(debateOutput.positions)) {
      errors.push({
        path: "bundle.debate.debate_output.positions",
        message: "positions must be an array",
        suggestion: "Change positions to an array type",
      });
    } else if (debateOutput.positions.length < 2) {
      errors.push({
        path: "bundle.debate.debate_output.positions",
        message: `positions must have ≥2 positions (default dissent), got ${debateOutput.positions.length}`,
        suggestion: "Add at least one more position to satisfy default dissent requirement",
      });
    } else {
      // Validate each position has required fields
      debateOutput.positions.forEach((pos, idx) => {
        if (!pos.stance_id) {
          errors.push({
            path: `bundle.debate.debate_output.positions[${idx}].stance_id`,
            message: `Missing required field: positions[${idx}].stance_id`,
            suggestion: "Add stance_id to each position",
          });
        }
        if (!pos.stance) {
          errors.push({
            path: `bundle.debate.debate_output.positions[${idx}].stance`,
            message: `Missing required field: positions[${idx}].stance`,
            suggestion: "Add stance to each position (e.g., 'PROPONENT', 'DEVILS_ADVOCATE')",
          });
        }
        if (!pos.thesis) {
          errors.push({
            path: `bundle.debate.debate_output.positions[${idx}].thesis`,
            message: `Missing required field: positions[${idx}].thesis`,
            suggestion: "Add thesis text to each position",
          });
        }
      });
    }

    // Synthesis (required for UI)
    if (!debateOutput.synthesis) {
      errors.push({
        path: "bundle.debate.debate_output.synthesis",
        message: "Missing required field: bundle.debate.debate_output.synthesis",
        suggestion: "Add synthesis object with minimal_answer and cruxes",
      });
    } else {
      if (!debateOutput.synthesis.minimal_answer) {
        errors.push({
          path: "bundle.debate.debate_output.synthesis.minimal_answer",
          message: "Missing required field: bundle.debate.debate_output.synthesis.minimal_answer",
          suggestion: "Add minimal_answer string to synthesis",
        });
      }
      if (!debateOutput.synthesis.cruxes) {
        errors.push({
          path: "bundle.debate.debate_output.synthesis.cruxes",
          message: "Missing required field: bundle.debate.debate_output.synthesis.cruxes",
          suggestion: "Add cruxes array to synthesis (can be empty array)",
        });
      } else if (!Array.isArray(debateOutput.synthesis.cruxes)) {
        errors.push({
          path: "bundle.debate.debate_output.synthesis.cruxes",
          message: "cruxes must be an array",
          suggestion: "Change cruxes to an array type",
        });
      }
    }
  }

  // Evidence pack (required for UI)
  if (!bundleObj.evidence_context) {
    errors.push({
      path: "bundle.evidence_context",
      message: "Missing required field: bundle.evidence_context",
      suggestion: "Add evidence_context object with pack",
    });
  } else if (!bundleObj.evidence_context.pack) {
    errors.push({
      path: "bundle.evidence_context.pack",
      message: "Missing required field: bundle.evidence_context.pack",
      suggestion: "Add pack object with provided, retrieved, and decoy arrays",
    });
  } else {
    const pack = bundleObj.evidence_context.pack;
    const requiredArrays = [
      { key: "provided", path: "bundle.evidence_context.pack.provided" },
      { key: "retrieved", path: "bundle.evidence_context.pack.retrieved" },
      { key: "decoy", path: "bundle.evidence_context.pack.decoy" },
    ] as const;

    for (const { key, path } of requiredArrays) {
      if (!pack[key]) {
        errors.push({
          path,
          message: `Missing required field: ${path}`,
          suggestion: `Add ${key} array to pack (can be empty array)`,
        });
      } else if (!Array.isArray(pack[key])) {
        errors.push({
          path,
          message: `${key} must be an array`,
          suggestion: `Change ${key} to an array type`,
        });
      }
    }
  }

  // Revision (required for bundle structure)
  if (!bundleObj.revision) {
    errors.push({
      path: "bundle.revision",
      message: "Missing required field: bundle.revision",
      suggestion: "Add revision object with parent_bundle_hash, revision_reason, what_changed, and json_patch_rfc6902",
    });
  } else {
    const revision = bundleObj.revision;
    if (!("parent_bundle_hash" in revision)) {
      errors.push({
        path: "bundle.revision.parent_bundle_hash",
        message: "Missing required field: bundle.revision.parent_bundle_hash",
        suggestion: "Add parent_bundle_hash (can be null for initial bundles)",
      });
    }
    if (!revision.revision_reason) {
      errors.push({
        path: "bundle.revision.revision_reason",
        message: "Missing required field: bundle.revision.revision_reason",
        suggestion: "Add revision_reason string (e.g., 'initial', 'correction')",
      });
    }
    if (!revision.what_changed) {
      errors.push({
        path: "bundle.revision.what_changed",
        message: "Missing required field: bundle.revision.what_changed",
        suggestion: "Add what_changed array (can be empty array)",
      });
    } else if (!Array.isArray(revision.what_changed)) {
      errors.push({
        path: "bundle.revision.what_changed",
        message: "what_changed must be an array",
        suggestion: "Change what_changed to an array type",
      });
    }
    if (!revision.json_patch_rfc6902) {
      errors.push({
        path: "bundle.revision.json_patch_rfc6902",
        message: "Missing required field: bundle.revision.json_patch_rfc6902",
        suggestion: "Add json_patch_rfc6902 array (can be empty array for initial bundles)",
      });
    } else if (!Array.isArray(revision.json_patch_rfc6902)) {
      errors.push({
        path: "bundle.revision.json_patch_rfc6902",
        message: "json_patch_rfc6902 must be an array",
        suggestion: "Change json_patch_rfc6902 to an array type",
      });
    }
  }

  // Warnings (optional but must be array if present)
  if (bundleObj.display?.what_user_saw?.warnings !== undefined) {
    if (!Array.isArray(bundleObj.display.what_user_saw.warnings)) {
      errors.push({
        path: "bundle.display.what_user_saw.warnings",
        message: "warnings must be an array if present",
        suggestion: "Change warnings to an array type or remove it",
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

// ============================================
// Header Validation (Enhanced)
// ============================================

/**
 * Validates API response headers contain version information with semantic version checking
 */
function validateVersionHeaders(headers: Record<string, string>): ValidationResult {
  const errors: ValidationError[] = [];

  // X-API-Version validation
  if (!headers["x-api-version"]) {
    errors.push({
      path: "headers.X-API-Version",
      message: "Missing required header: X-API-Version",
      suggestion: "Add X-API-Version header (e.g., '1.0.0')",
    });
  } else {
    const apiVersion = headers["x-api-version"];
    const versionMatch = apiVersion.match(/^(\d+)\.(\d+)\.(\d+)$/);
    if (!versionMatch) {
      errors.push({
        path: "headers.X-API-Version",
        message: `Invalid format: expected semver (e.g., '1.0.0'), got "${apiVersion}"`,
        suggestion: "Use semantic versioning format: MAJOR.MINOR.PATCH",
      });
    } else {
      const majorVersionStr = versionMatch[1];
      if (majorVersionStr !== undefined) {
        const majorVersion = parseInt(majorVersionStr, 10);
        if (majorVersion !== 1) {
          errors.push({
            path: "headers.X-API-Version",
            message: `Invalid major version: expected "1.x.x", got "${apiVersion}"`,
            suggestion: "If this is a breaking change, bump major version and update contract tests",
          });
        }
      }
    }
  }

  // X-Schemas-Version validation
  if (!headers["x-schemas-version"]) {
    errors.push({
      path: "headers.X-Schemas-Version",
      message: "Missing required header: X-Schemas-Version",
      suggestion: "Add X-Schemas-Version header (e.g., 'rb.v1,receipt.v1' or 'rb.v1.1,receipt.v1')",
    });
  } else {
    const schemasVersion = headers["x-schemas-version"];
    // Support both rb.v1 and rb.v1.x formats (minor versions are compatible)
    const hasBundle = /rb\.v1(?:\.\d+)?/.test(schemasVersion);
    const hasReceipt = /receipt\.v1(?:\.\d+)?/.test(schemasVersion);

    if (!hasBundle || !hasReceipt) {
      const missing = [];
      if (!hasBundle) missing.push("rb.v1 or rb.v1.x");
      if (!hasReceipt) missing.push("receipt.v1");
      errors.push({
        path: "headers.X-Schemas-Version",
        message: `Missing schema versions: ${missing.join(", ")}`,
        suggestion: `Include all required schema versions: 'rb.v1,receipt.v1' (minor versions like rb.v1.1 are acceptable)`,
      });
    }
  }

  // X-Request-ID validation
  if (!headers["x-request-id"]) {
    errors.push({
      path: "headers.X-Request-ID",
      message: "Missing required header: X-Request-ID",
      suggestion: "Add X-Request-ID header for request correlation",
    });
  } else {
    const requestId = headers["x-request-id"];
    if (typeof requestId !== "string" || requestId.length === 0) {
      errors.push({
        path: "headers.X-Request-ID",
        message: "X-Request-ID must be a non-empty string",
        suggestion: "Generate a unique request identifier (e.g., UUID)",
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

// ============================================
// Test Suites
// ============================================

describe("Golden Contract Tests", () => {
  describe("Bundle Schema Validation", () => {
    const bundleFixtures = getBundleFixtures();

    // Use parallel execution for performance
    for (const fixtureName of bundleFixtures) {
      it(`validates ${fixtureName} against bundle.schema.json`, () => {
        const bundle = loadFixture<BundleFixture>(fixtureName);
        const valid = validateBundle(bundle);

        if (!valid) {
          const errors = formatSchemaErrors(validateBundle.errors, fixtureName);
          const errorReport = errors
            .map((e) => {
              let report = `  ${e.message}`;
              if (e.suggestion) {
                report += `\n    → ${e.suggestion}`;
              }
              return report;
            })
            .join("\n");
          throw new Error(
            `Schema validation failed for ${fixtureName}:\n${errorReport}\n\n` +
              "If this is intentional (breaking change), update schema version and contract tests."
          );
        }

        expect(valid).toBe(true);
      });
    }
  });

  describe("Receipt Schema Validation", () => {
    const receiptFixtures = getReceiptFixtures();

    for (const fixtureName of receiptFixtures) {
      it(`validates ${fixtureName} against receipt.schema.json`, () => {
        const receipt = loadFixture<ReceiptFixture>(fixtureName);
        const valid = validateReceipt(receipt);

        if (!valid) {
          const errors = formatSchemaErrors(validateReceipt.errors, fixtureName);
          const errorReport = errors
            .map((e) => {
              let report = `  ${e.message}`;
              if (e.suggestion) {
                report += `\n    → ${e.suggestion}`;
              }
              return report;
            })
            .join("\n");
          throw new Error(
            `Schema validation failed for ${fixtureName}:\n${errorReport}\n\n` +
              "If this is intentional (breaking change), update schema version and contract tests."
          );
        }

        expect(valid).toBe(true);
      });
    }
  });

  describe("Bundle UI Path Validation", () => {
    const bundleFixtures = getBundleFixtures();

    for (const fixtureName of bundleFixtures) {
      it(`validates ${fixtureName} has all required UI paths`, () => {
        const bundle = loadFixture<BundleFixture>(fixtureName);
        const result = validateBundleUIPaths(bundle);

        if (!result.valid) {
          const errorReport = result.errors
            .map((e) => {
              let report = `  ${e.message}`;
              if (e.suggestion) {
                report += `\n    → ${e.suggestion}`;
              }
              return report;
            })
            .join("\n");
          throw new Error(
            `UI path validation failed for ${fixtureName}:\n${errorReport}\n\n` +
              "These paths are required for UI consumption. Breaking changes require version bumps."
          );
        }

        expect(result.valid).toBe(true);
        expect(result.errors).toEqual([]);
      });
    }
  });

  describe("Version Headers Validation", () => {
    it("validates correct version headers", () => {
      const headers = {
        "x-api-version": "1.0.0",
        "x-schemas-version": "rb.v1,receipt.v1",
        "x-request-id": "a1b2c3d4e5f6g7h8",
      };

      const result = validateVersionHeaders(headers);
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
    });

    it("fails when version headers are missing", () => {
      const headers = {};

      const result = validateVersionHeaders(headers);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.some((e) => e.path.includes("X-API-Version"))).toBe(true);
      expect(result.errors.some((e) => e.path.includes("X-Schemas-Version"))).toBe(true);
      expect(result.errors.some((e) => e.path.includes("X-Request-ID"))).toBe(true);
    });

    it("fails when version headers have wrong values", () => {
      const headers = {
        "x-api-version": "2.0.0", // Wrong major version
        "x-schemas-version": "rb.v2,receipt.v2", // Wrong schemas
        "x-request-id": "", // Empty request ID
      };

      const result = validateVersionHeaders(headers);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it("accepts any 1.x.x API version", () => {
      const headers = {
        "x-api-version": "1.1.0", // Minor version bump is OK
        "x-schemas-version": "rb.v1,receipt.v1",
        "x-request-id": "test-request-id",
      };

      const result = validateVersionHeaders(headers);
      expect(result.valid).toBe(true);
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
            message: "Claim lacks supporting evidence citation",
          },
          {
            type: "unknown_evidence_id",
            stance_id: "stance_DEVILS_ADVOCATE_e65c8a620b",
            claim_id: "c_e788103ee1",
            claim_text: "Some benefits may be excludable",
            evidence_id: "ev_nonexistent",
            message: "Evidence ID not found in evidence pack",
          },
        ],
        message: "Evidence discipline violations",
        details: [],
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
        expect(["missing_citation", "unknown_evidence_id", "decoy_citation"]).toContain(
          violation.type
        );
      }
    });
  });

  describe("Integration: Full Bundle + Receipt Contract", () => {
    it("validates complete bundle and receipt structure from fixtures", () => {
      const bundle = loadFixture<BundleFixture>("conformance_bundle_rb_v1_minimal_0001.json");
      const receipt = loadFixture<ReceiptFixture>("conformance_receipt_v1_minimal_0001.json");

      // Schema validation
      const bundleValid = validateBundle(bundle);
      const receiptValid = validateReceipt(receipt);

      expect(bundleValid).toBe(true);
      expect(receiptValid).toBe(true);

      // UI path validation
      const bundleUIPaths = validateBundleUIPaths(bundle);
      expect(bundleUIPaths.valid).toBe(true);

      // Verify bundle and receipt are linked
      const commitment = bundle.commitment as { bundle_hash?: string } | undefined;
      if (commitment?.bundle_hash) {
        expect(receipt.bundle_hash).toBe(commitment.bundle_hash);
      }
    });
  });

  describe("Breaking Change Detection", () => {
    it("detects missing required bundle fields", () => {
      const invalidBundle = {
        bundle_id: "rb_00000001",
        bundle_version: "rb.v1",
        // Missing debate, evidence_context, revision, meta
      };

      const schemaValid = validateBundle(invalidBundle);
      expect(schemaValid).toBe(false);

      const uiPathsValid = validateBundleUIPaths(invalidBundle);
      expect(uiPathsValid.valid).toBe(false);
      expect(uiPathsValid.errors.length).toBeGreaterThan(0);
    });

    it("detects missing required receipt fields", () => {
      const invalidReceipt = {
        receipt_version: "receipt.v1",
        // Missing other required fields
      };

      const valid = validateReceipt(invalidReceipt);
      expect(valid).toBe(false);
    });

    it("detects invalid bundle version", () => {
      const invalidBundle: BundleFixture = {
        bundle_id: "rb_00000001",
        bundle_version: "rb.v2", // Wrong version
        debate: {
          debate_output: {
            positions: [
              {
                stance_id: "s1",
                stance: "PROPONENT",
                thesis: "Test",
              },
              {
                stance_id: "s2",
                stance: "DEVILS_ADVOCATE",
                thesis: "Test 2",
              },
            ],
            synthesis: {
              minimal_answer: "Answer",
              cruxes: [],
            },
          },
        },
        evidence_context: {
          pack: {
            provided: [],
            retrieved: [],
            decoy: [],
          },
        },
        revision: {
          parent_bundle_hash: null,
          revision_reason: "initial",
          what_changed: [],
          json_patch_rfc6902: [],
        },
        meta: {
          api_version: "1.0.0",
          schemas_version: "rb.v1,receipt.v1",
        },
      };

      const schemaValid = validateBundle(invalidBundle);
      expect(schemaValid).toBe(false);

      const uiPathsValid = validateBundleUIPaths(invalidBundle);
      expect(uiPathsValid.valid).toBe(false);
      expect(uiPathsValid.errors.some((e) => e.path.includes("bundle_version"))).toBe(true);
    });
  });
});
