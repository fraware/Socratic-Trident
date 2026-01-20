/**
 * Schema repair logic: attempts to fix invalid JSON using repair prompt.
 */

import { getPrompt, PROMPTS } from "@trident/prompts";
import { callModel, parseModelResponse, type ModelCallOptions } from "./model.js";
import { validatePositionSchema, validateSynthesisSchema, formatValidationErrors } from "./validation.js";
import type { Position, Synthesis } from "./types.js";

const MAX_REPAIR_ATTEMPTS = 2;

export interface RepairResult<T> {
  success: boolean;
  result: T | undefined;
  errors: string[];
  repairAttempts: number;
}

/**
 * Attempt to repair a Position using schema repair prompt.
 */
export async function repairPosition(
  invalidPosition: unknown,
  validationErrors: string[],
  modelOptions: ModelCallOptions
): Promise<RepairResult<Position>> {
  const repairPrompt = getPrompt("SCHEMA_REPAIR");
  const errorsText = formatValidationErrors(validationErrors);
  const invalidJson = JSON.stringify(invalidPosition, null, 2);

  const filledPrompt = repairPrompt
    .replace("{{SCHEMA_NAME}}", "Position")
    .replace("{{VALIDATION_ERRORS}}", errorsText)
    .replace("{{INVALID_JSON}}", invalidJson);

  try {
    const response = await callModel({
      ...modelOptions,
      userPrompt: filledPrompt
    });

    const repaired = parseModelResponse(response.content) as Position;
    const validation = validatePositionSchema(repaired);

    if (validation.valid) {
      return {
        success: true,
        result: repaired,
        errors: [],
        repairAttempts: 1
      };
    } else {
      return {
        success: false,
        result: undefined,
        errors: validation.errors,
        repairAttempts: 1
      };
    }
  } catch (error) {
    return {
      success: false,
      result: undefined,
      errors: [error instanceof Error ? error.message : String(error)],
      repairAttempts: 1
    };
  }
}

/**
 * Attempt to repair a Synthesis using schema repair prompt.
 */
export async function repairSynthesis(
  invalidSynthesis: unknown,
  validationErrors: string[],
  modelOptions: ModelCallOptions
): Promise<RepairResult<Synthesis>> {
  const repairPrompt = getPrompt("SCHEMA_REPAIR");
  const errorsText = formatValidationErrors(validationErrors);
  const invalidJson = JSON.stringify(invalidSynthesis, null, 2);

  const filledPrompt = repairPrompt
    .replace("{{SCHEMA_NAME}}", "Synthesis")
    .replace("{{VALIDATION_ERRORS}}", errorsText)
    .replace("{{INVALID_JSON}}", invalidJson);

  try {
    const response = await callModel({
      ...modelOptions,
      userPrompt: filledPrompt
    });

    const repaired = parseModelResponse(response.content) as Synthesis;
    const validation = validateSynthesisSchema(repaired);

    if (validation.valid) {
      return {
        success: true,
        result: repaired,
        errors: [],
        repairAttempts: 1
      };
    } else {
      return {
        success: false,
        result: undefined,
        errors: validation.errors,
        repairAttempts: 1
      };
    }
  } catch (error) {
    return {
      success: false,
      result: undefined,
      errors: [error instanceof Error ? error.message : String(error)],
      repairAttempts: 1
    };
  }
}

/**
 * Validate and repair a Position with retry logic.
 */
export async function validateAndRepairPosition(
  position: unknown,
  modelOptions: ModelCallOptions,
  maxAttempts: number = MAX_REPAIR_ATTEMPTS
): Promise<RepairResult<Position>> {
  let current = position;
  let attempts = 0;

  while (attempts < maxAttempts) {
    const validation = validatePositionSchema(current);

    if (validation.valid) {
      return {
        success: true,
        result: current as Position,
        errors: [],
        repairAttempts: attempts
      };
    }

    // Attempt repair
    attempts++;
    const repairResult = await repairPosition(current, validation.errors, modelOptions);

    if (repairResult.success && repairResult.result) {
      current = repairResult.result;
      // Validate again
      const revalidation = validatePositionSchema(current);
      if (revalidation.valid) {
        return {
          success: true,
          result: current as Position,
          errors: [],
          repairAttempts: attempts
        };
      }
      // If still invalid, try again
    } else {
      return {
        success: false,
        result: undefined,
        errors: repairResult.errors,
        repairAttempts: attempts
      };
    }
  }

  // Final validation
  const finalValidation = validatePositionSchema(current);
  return {
    success: finalValidation.valid,
    result: finalValidation.valid ? (current as Position) : undefined,
    errors: finalValidation.errors,
    repairAttempts: attempts
  };
}

/**
 * Validate and repair a Synthesis with retry logic.
 */
export async function validateAndRepairSynthesis(
  synthesis: unknown,
  modelOptions: ModelCallOptions,
  maxAttempts: number = MAX_REPAIR_ATTEMPTS
): Promise<RepairResult<Synthesis>> {
  let current = synthesis;
  let attempts = 0;

  while (attempts < maxAttempts) {
    const validation = validateSynthesisSchema(current);

    if (validation.valid) {
      return {
        success: true,
        result: current as Synthesis,
        errors: [],
        repairAttempts: attempts
      };
    }

    // Attempt repair
    attempts++;
    const repairResult = await repairSynthesis(current, validation.errors, modelOptions);

    if (repairResult.success && repairResult.result) {
      current = repairResult.result;
      // Validate again
      const revalidation = validateSynthesisSchema(current);
      if (revalidation.valid) {
        return {
          success: true,
          result: current as Synthesis,
          errors: [],
          repairAttempts: attempts
        };
      }
      // If still invalid, try again
    } else {
      return {
        success: false,
        result: undefined,
        errors: repairResult.errors,
        repairAttempts: attempts
      };
    }
  }

  // Final validation
  const finalValidation = validateSynthesisSchema(current);
  return {
    success: finalValidation.valid,
    result: finalValidation.valid ? (current as Synthesis) : undefined,
    errors: finalValidation.errors,
    repairAttempts: attempts
  };
}
