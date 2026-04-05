/**
 * Schema repair logic: attempts to fix invalid JSON using repair prompt.
 */

import { getPrompt } from "@trident/prompts";
import type { ModelProvider } from "@trident/model-providers";
import { parsePrimeIntellectModelJson } from "@trident/model-providers";
import { jsonrepair } from "jsonrepair";
import { callModel, type ModelCallOptions } from "./model.js";
import {
  coercePositionPayloadForValidation,
  type PositionCoercionIdentity
} from "./position-coerce.js";
import {
  validatePositionSchemaAndSubstance,
  validateSynthesisSchema,
  validateDecisionSupportSchema,
  formatValidationErrors,
  type DecisionSupportCoercionContext
} from "./validation.js";
import type { Position, Synthesis, DecisionSupportOutput } from "./types.js";
import { debateEngineVerboseLogging, truncateJson } from "./debate-debug.js";

const MAX_REPAIR_ATTEMPTS = 2;
const MAX_INVALID_JSON_PROMPT_CHARS = 14_000;

export type RepairModelOptions = ModelCallOptions & {
  /** When set, repair calls the real LLM instead of the local mock in `model.ts`. */
  modelProvider?: ModelProvider;
  repairTimeoutMs?: number;
  /** Prefix for `[DEBATE_ENGINE][repair:…]` logs (e.g. stance or flow name). */
  debugLabel?: string;
  /** Coerce + validate repaired JSON with the same stance/provider identity as stance generation. */
  positionIdentity?: PositionCoercionIdentity;
  /** Required for decision-support repair: ties options to stance ids and synthesis cruxes. */
  decisionSupportCtx?: DecisionSupportCoercionContext;
};

function truncateInvalidJsonForRepairPrompt(obj: unknown): string {
  const s = JSON.stringify(obj, null, 2);
  if (s.length <= MAX_INVALID_JSON_PROMPT_CHARS) {
    return s;
  }
  const head = 5200;
  const tail = 2800;
  const omitted = s.length - head - tail;
  return `${s.slice(0, head)}\n… [truncated ${omitted} chars for prompt size] …\n${s.slice(-tail)}`;
}

function parseRepairJson(raw: string, providerName?: string): unknown {
  const text = raw.trim();
  if (!text) {
    throw new Error("Empty repair model response");
  }
  if (providerName === "prime_intellect") {
    try {
      return parsePrimeIntellectModelJson(text);
    } catch {
      // Fall through to generic extraction (fences, balanced braces).
    }
  }
  try {
    return JSON.parse(text);
  } catch {
    // continue
  }
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced?.[1]) {
    try {
      return JSON.parse(fenced[1]);
    } catch {
      return JSON.parse(jsonrepair(fenced[1]));
    }
  }
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first >= 0 && last > first) {
    const candidate = text.slice(first, last + 1);
    try {
      return JSON.parse(candidate);
    } catch {
      return JSON.parse(jsonrepair(candidate));
    }
  }
  return JSON.parse(jsonrepair(text));
}

async function invokeRepairLlm(options: RepairModelOptions, repairUserPrompt: string): Promise<string> {
  if (options.modelProvider) {
    const mp = options.modelProvider;
    const repairModelOverride =
      mp.name === "prime_intellect"
        ? process.env.PRIME_INTELLECT_REPAIR_MODEL?.trim()
        : undefined;
    const base = {
      system: `You are a JSON repair assistant for Socratic Trident. Fix the JSON to satisfy the schema exactly.
Preserve all substantive claims, evidence references, and reasoning from the invalid JSON—do not replace content with placeholders or generic mock text.
Output only valid JSON with no markdown fences.`,
      user: repairUserPrompt,
      model: (repairModelOverride && repairModelOverride.length > 0 ? repairModelOverride : options.model) as string,
      temperature: 0.05,
      timeout_ms: options.repairTimeoutMs ?? 60000
    } as const;
    const textOpts =
      mp.name === "prime_intellect"
        ? {
            ...base,
            max_tokens: Number(
              process.env.PRIME_INTELLECT_REPAIR_MAX_TOKENS ||
                process.env.PRIME_INTELLECT_POSITION_TEXT_MAX_TOKENS ||
                "4096"
            ),
            json_mode: true
          }
        : { ...base };
    let res = await mp.generateText(textOpts);
    let text = res.text ?? "";
    if (mp.name === "prime_intellect" && !text.trim()) {
      console.warn(
        `[DEBATE_ENGINE][repair:${options.debugLabel ?? "position"}] empty generateText; retrying once without json_mode`
      );
      res = await mp.generateText({ ...textOpts, json_mode: false });
      text = res.text ?? "";
    }
    return text;
  }
  const response = await callModel({
    ...options,
    userPrompt: repairUserPrompt
  });
  return response.content;
}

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
  modelOptions: RepairModelOptions
): Promise<RepairResult<Position>> {
  const repairPrompt = getPrompt("SCHEMA_REPAIR");
  const errorsText = formatValidationErrors(validationErrors);
  const invalidJson = truncateInvalidJsonForRepairPrompt(invalidPosition);

  const filledPrompt = repairPrompt
    .replace("{{SCHEMA_NAME}}", "Position")
    .replace("{{VALIDATION_ERRORS}}", errorsText)
    .replace("{{INVALID_JSON}}", invalidJson);

  try {
    const content = await invokeRepairLlm(modelOptions, filledPrompt);
    const repaired = parseRepairJson(content, modelOptions.modelProvider?.name) as Position;
    const validation = validatePositionSchemaAndSubstance(repaired, modelOptions.positionIdentity);

    if (validation.valid && validation.normalized) {
      return {
        success: true,
        result: validation.normalized,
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
    const em = error instanceof Error ? error.message : String(error);
    console.error(
      `[DEBATE_ENGINE][repair:${modelOptions.debugLabel ?? "position"}] repairPosition LLM/parse failed: ${em}`
    );
    return {
      success: false,
      result: undefined,
      errors: [em],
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
  modelOptions: RepairModelOptions
): Promise<RepairResult<Synthesis>> {
  const repairPrompt = getPrompt("SCHEMA_REPAIR");
  const errorsText = formatValidationErrors(validationErrors);
  const invalidJson = truncateInvalidJsonForRepairPrompt(invalidSynthesis);

  const filledPrompt = repairPrompt
    .replace("{{SCHEMA_NAME}}", "Synthesis")
    .replace("{{VALIDATION_ERRORS}}", errorsText)
    .replace("{{INVALID_JSON}}", invalidJson);

  try {
    const content = await invokeRepairLlm(modelOptions, filledPrompt);
    const repaired = parseRepairJson(content, modelOptions.modelProvider?.name) as Synthesis;
    const validation = validateSynthesisSchema(repaired);

    if (validation.valid) {
      return {
        success: true,
        result: (validation.synthesis ?? repaired) as Synthesis,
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
 * Attempt to repair decision_support JSON using schema repair prompt + stance/synthesis coercion.
 */
export async function repairDecisionSupport(
  invalidDecisionSupport: unknown,
  validationErrors: string[],
  modelOptions: RepairModelOptions
): Promise<RepairResult<DecisionSupportOutput>> {
  const ctx = modelOptions.decisionSupportCtx;
  if (!ctx) {
    return {
      success: false,
      result: undefined,
      errors: ["decisionSupportCtx is required for decision support repair"],
      repairAttempts: 1
    };
  }

  const repairPrompt = getPrompt("SCHEMA_REPAIR");
  const errorsText = formatValidationErrors(validationErrors);
  const invalidJson = truncateInvalidJsonForRepairPrompt(invalidDecisionSupport);

  const filledPrompt = repairPrompt
    .replace("{{SCHEMA_NAME}}", "Decision_support (decision_support.v1)")
    .replace("{{VALIDATION_ERRORS}}", errorsText)
    .replace("{{INVALID_JSON}}", invalidJson);

  try {
    const content = await invokeRepairLlm(modelOptions, filledPrompt);
    const repaired = parseRepairJson(content, modelOptions.modelProvider?.name);
    const validation = validateDecisionSupportSchema(repaired, ctx);

    if (validation.valid && validation.decision_support) {
      return {
        success: true,
        result: validation.decision_support,
        errors: [],
        repairAttempts: 1
      };
    }
    return {
      success: false,
      result: undefined,
      errors: validation.errors,
      repairAttempts: 1
    };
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
  modelOptions: RepairModelOptions,
  maxAttempts: number = MAX_REPAIR_ATTEMPTS,
  identity?: PositionCoercionIdentity
): Promise<RepairResult<Position>> {
  const label = modelOptions.debugLabel ?? "position";
  let current: unknown = position;
  const repairOpts: RepairModelOptions = {
    ...modelOptions,
    ...(identity !== undefined ? { positionIdentity: identity } : {})
  };
  let attempts = 0;

  while (attempts < maxAttempts) {
    const validation = validatePositionSchemaAndSubstance(current, identity);

    if (validation.valid && validation.normalized) {
      return {
        success: true,
        result: validation.normalized,
        errors: [],
        repairAttempts: attempts
      };
    }

    const errHead = validation.errors.slice(0, 12).join(" | ");
    console.warn(
      `[DEBATE_ENGINE][repair:${label}] invalid before repair (cycle ${attempts + 1}/${maxAttempts}): ${errHead}`
    );
    if (debateEngineVerboseLogging()) {
      console.warn(
        `[DEBATE_ENGINE][repair:${label}] payload preview: ${truncateJson(coercePositionPayloadForValidation(current, identity), 2000)}`
      );
    }

    // Attempt repair
    attempts++;
    const repairResult = await repairPosition(current, validation.errors, repairOpts);

    if (repairResult.success && repairResult.result) {
      current = repairResult.result;
      // Validate again
      const revalidation = validatePositionSchemaAndSubstance(current, identity);
      if (revalidation.valid && revalidation.normalized) {
        return {
          success: true,
          result: revalidation.normalized,
          errors: [],
          repairAttempts: attempts
        };
      }
      console.warn(
        `[DEBATE_ENGINE][repair:${label}] repair output still invalid: ${revalidation.errors.slice(0, 12).join(" | ")}`
      );
      if (debateEngineVerboseLogging()) {
        console.warn(`[DEBATE_ENGINE][repair:${label}] post-repair preview: ${truncateJson(current, 2000)}`);
      }
      // If still invalid, try again
    } else {
      console.error(
        `[DEBATE_ENGINE][repair:${label}] repair LLM returned unusable output: ${repairResult.errors.slice(0, 8).join(" | ")}`
      );
      if (debateEngineVerboseLogging()) {
        console.warn(`[DEBATE_ENGINE][repair:${label}] last coerced payload: ${truncateJson(current, 2000)}`);
      }
      return {
        success: false,
        result: undefined,
        errors: repairResult.errors,
        repairAttempts: attempts
      };
    }
  }

  // Final validation
  const finalValidation = validatePositionSchemaAndSubstance(current, identity);
  if (!finalValidation.valid) {
    console.error(
      `[DEBATE_ENGINE][repair:${label}] exhausted repair attempts; final errors: ${finalValidation.errors.slice(0, 12).join(" | ")}`
    );
    console.warn(
      `[DEBATE_ENGINE][repair:${label}] final payload preview: ${truncateJson(coercePositionPayloadForValidation(current, identity), 1800)}`
    );
  }
  return {
    success: finalValidation.valid,
    result: finalValidation.valid && finalValidation.normalized ? finalValidation.normalized : undefined,
    errors: finalValidation.errors,
    repairAttempts: attempts
  };
}

/**
 * Validate and repair a Synthesis with retry logic.
 */
export async function validateAndRepairSynthesis(
  synthesis: unknown,
  modelOptions: RepairModelOptions,
  maxAttempts: number = MAX_REPAIR_ATTEMPTS
): Promise<RepairResult<Synthesis>> {
  let current = synthesis;
  let attempts = 0;

  while (attempts < maxAttempts) {
    const validation = validateSynthesisSchema(current);

    if (validation.valid) {
      return {
        success: true,
        result: (validation.synthesis ?? current) as Synthesis,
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
          result: (revalidation.synthesis ?? current) as Synthesis,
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
    result: finalValidation.valid ? (finalValidation.synthesis ?? (current as Synthesis)) : undefined,
    errors: finalValidation.errors,
    repairAttempts: attempts
  };
}

/**
 * Validate and repair decision_support with retry logic (coercion aligns option ids to stances).
 */
export async function validateAndRepairDecisionSupport(
  decisionSupport: unknown,
  modelOptions: RepairModelOptions,
  maxAttempts: number = MAX_REPAIR_ATTEMPTS
): Promise<RepairResult<DecisionSupportOutput>> {
  const ctx = modelOptions.decisionSupportCtx;
  if (!ctx) {
    return {
      success: false,
      result: undefined,
      errors: ["decisionSupportCtx is required"],
      repairAttempts: 0
    };
  }

  let current = decisionSupport;
  let attempts = 0;

  while (attempts < maxAttempts) {
    const validation = validateDecisionSupportSchema(current, ctx);

    if (validation.valid && validation.decision_support) {
      return {
        success: true,
        result: validation.decision_support,
        errors: [],
        repairAttempts: attempts
      };
    }

    attempts++;
    const repairResult = await repairDecisionSupport(current, validation.errors, modelOptions);

    if (repairResult.success && repairResult.result) {
      current = repairResult.result;
      const revalidation = validateDecisionSupportSchema(current, ctx);
      if (revalidation.valid && revalidation.decision_support) {
        return {
          success: true,
          result: revalidation.decision_support,
          errors: [],
          repairAttempts: attempts
        };
      }
    } else {
      return {
        success: false,
        result: undefined,
        errors: repairResult.errors,
        repairAttempts: attempts
      };
    }
  }

  const finalValidation = validateDecisionSupportSchema(current, ctx);
  return {
    success: !!(finalValidation.valid && finalValidation.decision_support),
    result: finalValidation.decision_support,
    errors: finalValidation.errors,
    repairAttempts: attempts
  };
}
