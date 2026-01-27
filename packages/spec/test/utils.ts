/**
 * Contract Test Utilities
 * 
 * Shared utilities for contract testing including error formatting,
 * fixture discovery, and validation helpers.
 */

import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { ErrorObject } from "ajv";

export interface ValidationError {
  path: string;
  message: string;
  suggestion?: string;
}

/**
 * Format Ajv errors with actionable suggestions
 */
export function formatSchemaErrors(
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

/**
 * Format validation errors into a readable report
 */
export function formatErrorReport(errors: ValidationError[]): string {
  return errors
    .map((e) => {
      let report = `  ${e.message}`;
      if (e.suggestion) {
        report += `\n    → ${e.suggestion}`;
      }
      return report;
    })
    .join("\n");
}

/**
 * Dynamically discover fixture files matching a pattern
 */
export function discoverFixtures(
  fixturesDir: string,
  pattern: RegExp,
  fallback: string[] = []
): string[] {
  try {
    const files = readdirSync(fixturesDir);
    return files.filter((f) => pattern.test(f)).sort();
  } catch {
    return fallback;
  }
}

/**
 * Assert that a validation result is valid, throwing a detailed error if not
 */
export function assertValid(
  result: { valid: boolean; errors: ValidationError[] },
  context: string
): asserts result is { valid: true; errors: [] } {
  if (!result.valid) {
    const errorReport = formatErrorReport(result.errors);
    throw new Error(`${context}:\n${errorReport}`);
  }
}
