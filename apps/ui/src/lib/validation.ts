/**
 * Socratic Trident Contract Validation
 * Centralized Ajv-based runtime validation for API responses
 * 
 * NOTE: Contracts are currently kept local in apps/ui/src/contracts/ for v0.
 * These should match the canonical schemas in packages/spec/ui-contract/:
 * - bundle.contract.json should be compatible with bundle.schema.json
 * - receipt.contract.json should be compatible with receipt.schema.json
 * 
 * TODO: Migrate to Option B - import directly from packages/spec/ui-contract/
 * This requires ensuring Vite can resolve workspace imports correctly.
 * 
 * For now, ensure contracts match by:
 * 1. Comparing schema IDs and required fields
 * 2. Running CI validation (to be added)
 * 3. Manual review when backend schemas change
 */

import Ajv, { ErrorObject } from "ajv";
// TODO: Import from monorepo once Vite workspace resolution is configured:
// import bundleSchema from "@trident/spec/ui-contract/bundle.schema.json";
// import receiptSchema from "@trident/spec/ui-contract/receipt.schema.json";
import bundleSchema from "@/contracts/bundle.contract.json";
import receiptSchema from "@/contracts/receipt.contract.json";
import evidenceStrictFailSchema from "@/contracts/evidence-strict-fail.contract.json";
import type { ResponseBundle, CommitReceipt, EvidenceStrictFailResponse } from "./types";

// ============================================
// Ajv Instance (singleton)
// ============================================

const ajv = new Ajv({
  allErrors: true, // Collect all errors, not just the first
  verbose: true, // Include data in errors for debugging
  strict: false, // Allow additional properties by default
});

// Compile schemas once
const validateBundle = ajv.compile(bundleSchema);
const validateReceipt = ajv.compile(receiptSchema);
const validateEvidenceStrictFail = ajv.compile(evidenceStrictFailSchema);

// ============================================
// Validation Result Types
// ============================================

export interface ContractValidationError {
  path: string;
  message: string;
  keyword: string;
  params?: Record<string, unknown>;
}

export interface ContractValidationResult {
  valid: boolean;
  errors: ContractValidationError[];
  schemaId: string;
}

// ============================================
// Error Formatting
// ============================================

function formatAjvErrors(errors: ErrorObject[] | null | undefined): ContractValidationError[] {
  if (!errors) return [];

  return errors.map((err) => ({
    path: err.instancePath || "(root)",
    message: err.message || "Validation failed",
    keyword: err.keyword,
    params: err.params as Record<string, unknown>,
  }));
}

// ============================================
// Validation Functions
// ============================================

/**
 * Validate a ResponseBundle against its contract
 */
export function validateBundleContract(bundle: unknown): ContractValidationResult {
  const valid = validateBundle(bundle);
  return {
    valid,
    errors: formatAjvErrors(validateBundle.errors),
    schemaId: "socratic-trident/bundle",
  };
}

/**
 * Validate a CommitReceipt against its contract
 */
export function validateReceiptContract(receipt: unknown): ContractValidationResult {
  const valid = validateReceipt(receipt);
  return {
    valid,
    errors: formatAjvErrors(validateReceipt.errors),
    schemaId: "socratic-trident/receipt",
  };
}

/**
 * Validate an EvidenceStrictFailResponse against its contract
 */
export function validateEvidenceStrictFailContract(response: unknown): ContractValidationResult {
  const valid = validateEvidenceStrictFail(response);
  return {
    valid,
    errors: formatAjvErrors(validateEvidenceStrictFail.errors),
    schemaId: "socratic-trident/evidence-strict-fail",
  };
}

/**
 * Validate a complete debate response (bundle + receipt)
 */
export function validateDebateResponse(
  bundle: unknown,
  receipt: unknown
): {
  bundleResult: ContractValidationResult;
  receiptResult: ContractValidationResult;
  allValid: boolean;
  allErrors: ContractValidationError[];
} {
  const bundleResult = validateBundleContract(bundle);
  const receiptResult = validateReceiptContract(receipt);

  return {
    bundleResult,
    receiptResult,
    allValid: bundleResult.valid && receiptResult.valid,
    allErrors: [
      ...bundleResult.errors.map((e) => ({ ...e, path: `bundle${e.path}` })),
      ...receiptResult.errors.map((e) => ({ ...e, path: `receipt${e.path}` })),
    ],
  };
}

// ============================================
// Type Guards with Validation
// ============================================

/**
 * Validate and narrow type to ResponseBundle
 */
export function isValidBundle(data: unknown): data is ResponseBundle {
  return validateBundleContract(data).valid;
}

/**
 * Validate and narrow type to CommitReceipt
 */
export function isValidReceipt(data: unknown): data is CommitReceipt {
  return validateReceiptContract(data).valid;
}

/**
 * Validate and narrow type to EvidenceStrictFailResponse
 */
export function isValidEvidenceStrictFail(data: unknown): data is EvidenceStrictFailResponse {
  return validateEvidenceStrictFailContract(data).valid;
}
