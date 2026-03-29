/**
 * Centralized environment variable validation.
 * Provides schema-based validation with aggregated error reporting.
 */

export type EnvMode = "development" | "test" | "production";

export type EnvVarType = "string" | "number" | "boolean" | "url" | "base64url" | "comma-separated";

export interface EnvVarSchema {
  /** Environment variable name */
  name: string;
  /** Variable type for validation */
  type: EnvVarType;
  /** Required in these modes (default: ["production"]) */
  requiredIn?: EnvMode[];
  /** Optional: custom validation function */
  validate?: (value: string) => string | null; // Returns error message or null if valid
  /** Optional: description for error messages */
  description?: string;
  /** Optional: default value (makes var optional) */
  default?: string;
  /** Optional: reject if value matches dev patterns */
  rejectDevMarkers?: boolean;
}

export interface ValidationError {
  name: string;
  message: string;
  description?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

/**
 * Get current environment mode.
 */
export function getEnvMode(): EnvMode {
  const nodeEnv = process.env.NODE_ENV || "development";
  if (nodeEnv === "production" || nodeEnv === "test" || nodeEnv === "development") {
    return nodeEnv;
  }
  return "development";
}

/**
 * Check if a value matches dev key patterns.
 */
function isDevKey(value: string): boolean {
  const devMarkers = ["dev_", "test_", "example_", "TEST_", "EXAMPLE_"];
  return devMarkers.some((marker) => value.startsWith(marker));
}

/**
 * Validate a single environment variable value (type and format only).
 * Presence is checked in validateEnv() before calling this.
 */
function validateValue(
  name: string,
  value: string,
  schema: EnvVarSchema
): string | null {
  // This function assumes value is non-empty (presence checked in validateEnv)
  const trimmedValue = value.trim();
  const mode = getEnvMode();

  // Reject dev markers if configured
  if (schema.rejectDevMarkers && mode === "production") {
    if (isDevKey(trimmedValue)) {
      return `contains dev key marker but NODE_ENV=production. Dev keys are only allowed in development/test environments.`;
    }
  }

  // Type validation
  switch (schema.type) {
    case "string":
      // Any non-empty string is valid
      break;

    case "number":
      if (isNaN(Number(trimmedValue))) {
        return `must be a number but got: ${trimmedValue}`;
      }
      break;

    case "boolean":
      if (trimmedValue !== "true" && trimmedValue !== "false") {
        return `must be "true" or "false" but got: ${trimmedValue}`;
      }
      break;

    case "url":
      try {
        new URL(trimmedValue);
      } catch {
        return `must be a valid URL but got: ${trimmedValue}`;
      }
      break;

    case "base64url":
      // Base64url: A-Z, a-z, 0-9, -, _ (no padding)
      if (!/^[A-Za-z0-9_-]+$/.test(trimmedValue)) {
        return `must be base64url-encoded (A-Z, a-z, 0-9, -, _ only, no padding)`;
      }
      break;

    case "comma-separated":
      // Must contain at least one non-empty value
      const parts = trimmedValue.split(",").map((s) => s.trim()).filter((s) => s.length > 0);
      if (parts.length === 0) {
        return `must contain at least one comma-separated value`;
      }
      break;

    default:
      return `unknown type: ${schema.type}`;
  }

  return null;
}

/**
 * Validate environment variables against a schema.
 * Aggregates all errors and returns them at once.
 */
export function validateEnv(schema: EnvVarSchema[]): ValidationResult {
  const errors: ValidationError[] = [];
  const mode = getEnvMode();

  for (const varSchema of schema) {
    const value = process.env[varSchema.name];
    const requiredIn = varSchema.requiredIn || ["production"];
    const isRequired = requiredIn.includes(mode);

    // If custom validation exists, run it first (handles conditional requirements)
    // Custom validation can check other env vars (e.g., AUTH_TOKENS when AUTH_ENABLED=true)
    if (varSchema.validate) {
      const trimmedValue = value?.trim() || "";
      const customError = varSchema.validate(trimmedValue);
      if (customError) {
        const error: ValidationError = {
          name: varSchema.name,
          message: customError
        };
        if (varSchema.description !== undefined) {
          error.description = varSchema.description;
        }
        errors.push(error);
      }
      // Continue to type validation if value exists
      if (!value || trimmedValue === "") {
        continue; // Custom validation handled empty case
      }
    } else {
      // No custom validation: required only when the variable is unset (undefined).
      // Empty string is still "set" and should get type-specific errors (e.g. comma-separated).
      if (isRequired && value === undefined) {
        const error: ValidationError = {
          name: varSchema.name,
          message: `is required in ${mode} mode but not set`
        };
        if (varSchema.description !== undefined) {
          error.description = varSchema.description;
        }
        errors.push(error);
        continue;
      }
      if (!isRequired && (value === undefined || value.trim() === "")) {
        continue;
      }
    }

    // If value exists, validate type and format
    if (value !== undefined) {
      const error = validateValue(varSchema.name, value, varSchema);
      if (error) {
        const validationError: ValidationError = {
          name: varSchema.name,
          message: error
        };
        if (varSchema.description !== undefined) {
          validationError.description = varSchema.description;
        }
        errors.push(validationError);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Format validation errors as a human-readable message.
 */
export function formatValidationErrors(result: ValidationResult): string {
  if (result.valid) {
    return "";
  }

  const lines: string[] = [];
  lines.push("Environment variable validation failed:");
  lines.push("");

  for (const error of result.errors) {
    lines.push(`  ✗ ${error.name}: ${error.message}`);
    if (error.description) {
      lines.push(`    ${error.description}`);
    }
  }

  lines.push("");
  lines.push(`Total errors: ${result.errors.length}`);

  return lines.join("\n");
}

/**
 * Validate environment and throw if invalid.
 * Use this at application startup before binding ports.
 */
export function validateEnvOrThrow(schema: EnvVarSchema[]): void {
  const result = validateEnv(schema);
  if (!result.valid) {
    const message = formatValidationErrors(result);
    throw new Error(message);
  }
}
