/**
 * Schema validation for Debate Engine outputs.
 */

import Ajv from "ajv";
import addFormats from "ajv-formats";
import type { Position, Synthesis, DebateOutput } from "./types.js";

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);

// Position schema
const positionSchema = {
  type: "object",
  required: [
    "stance_id",
    "stance",
    "model_ref",
    "thesis",
    "steelman",
    "vulnerabilities",
    "evidence",
    "confidence",
    "safety"
  ],
  properties: {
    stance_id: { type: "string" },
    stance: {
      type: "string",
      enum: ["PROPONENT", "DEVILS_ADVOCATE", "ALTERNATIVE_FRAMING", "CAUSAL_ANALYST", "METHODOLOGIST", "RISK_ASSESSOR"]
    },
    model_ref: {
      type: "object",
      required: ["provider", "model", "version"],
      properties: {
        provider: { type: "string" },
        model: { type: "string" },
        version: { type: ["string", "null"] }
      }
    },
    thesis: { type: "string" },
    steelman: {
      type: "object",
      required: ["argument_md", "key_claims", "best_supporting_evidence"],
      properties: {
        argument_md: { type: "string" },
        key_claims: {
          type: "array",
          items: {
            type: "object",
            required: ["claim_id", "text", "type", "strength", "supported_by", "attacked_by", "assumptions", "uncertainty_note"],
            properties: {
              claim_id: { type: "string" },
              text: { type: "string" },
              type: { type: "string", enum: ["factual", "causal", "normative", "forecast"] },
              strength: { type: "string", enum: ["high", "medium", "low"] },
              supported_by: { type: "array", items: { type: "string" } },
              attacked_by: { type: "array", items: { type: "string" } },
              assumptions: { type: "array", items: { type: "string" } },
              uncertainty_note: { type: ["string", "null"] }
            }
          }
        },
        best_supporting_evidence: { type: "array", items: { type: "string" } }
      }
    },
    vulnerabilities: {
      type: "object",
      required: ["best_counterarguments", "disconfirming_evidence_needed", "known_failure_modes"],
      properties: {
        best_counterarguments: { type: "array", items: { type: "string" } },
        disconfirming_evidence_needed: { type: "array", items: { type: "string" } },
        known_failure_modes: { type: "array", items: { type: "string" } }
      }
    },
    evidence: {
      type: "array",
      items: {
        type: "object",
        required: ["evidence_id", "uri", "title", "author", "date", "source_type", "excerpt", "quote_span", "sha256", "reliability", "relevance"],
        properties: {
          evidence_id: { type: "string" },
          uri: { type: "string" },
          title: { type: ["string", "null"] },
          author: { type: ["string", "null"] },
          date: { type: ["string", "null"] },
          source_type: {
            type: "string",
            enum: ["paper", "report", "dataset", "book", "article", "other"]
          },
          excerpt: { type: ["string", "null"] },
          quote_span: {
            type: ["object", "null"],
            required: ["start", "end"],
            properties: {
              start: { type: ["number", "null"] },
              end: { type: ["number", "null"] }
            }
          },
          sha256: { type: ["string", "null"] },
          reliability: {
            type: "object",
            required: ["tier", "rationale"],
            properties: {
              tier: { type: "number", enum: [1, 2, 3, 4] },
              rationale: { type: "string" }
            }
          },
          relevance: { type: "number", enum: [0, 1, 2, 3] }
        }
      }
    },
    confidence: {
      type: "object",
      required: ["overall", "calibration_note"],
      properties: {
        overall: { type: "number", enum: [0, 1, 2, 3, 4, 5] },
        calibration_note: { type: "string" }
      }
    },
    safety: {
      type: "object",
      required: ["policy_flags"],
      properties: {
        policy_flags: { type: "array", items: { type: "string" } }
      }
    }
  }
};

// Synthesis schema
const synthesisSchema = {
  type: "object",
  required: ["common_ground", "cruxes", "recommended_next_questions", "decision_surface", "minimal_answer"],
  properties: {
    common_ground: { type: "array", items: { type: "string" } },
    cruxes: {
      type: "array",
      items: {
        type: "object",
        required: ["hinge_id", "description", "which_evidence_would_move", "which_assumptions_drive"],
        properties: {
          hinge_id: { type: "string" },
          description: { type: "string" },
          which_evidence_would_move: { type: "array", items: { type: "string" } },
          which_assumptions_drive: { type: "array", items: { type: "string" } }
        }
      }
    },
    recommended_next_questions: { type: "array", items: { type: "string" } },
    decision_surface: {
      type: "object",
      required: ["if_assumption_A_then", "if_assumption_not_A_then"],
      properties: {
        if_assumption_A_then: { type: "string" },
        if_assumption_not_A_then: { type: "string" }
      }
    },
    minimal_answer: { type: "string" }
  }
};

// Critique schema
const critiqueSchema = {
  type: "object",
  required: [
    "critique_id",
    "critic_stance_id",
    "target_stance_id",
    "summary",
    "key_criticisms",
    "suggested_improvements",
    "model_ref"
  ],
  properties: {
    critique_id: { type: "string" },
    critic_stance_id: { type: "string" },
    target_stance_id: { type: "string" },
    summary: { type: "string" },
    key_criticisms: {
      type: "array",
      items: {
        type: "object",
        required: ["criticism_id", "text", "type", "severity", "evidence_cited"],
        properties: {
          criticism_id: { type: "string" },
          claim_id: { type: ["string", "null"] },
          text: { type: "string" },
          type: {
            type: "string",
            enum: ["missing_evidence", "logical_gap", "unstated_assumption", "counterexample", "weak_reasoning"]
          },
          severity: { type: "string", enum: ["high", "medium", "low"] },
          evidence_cited: { type: "array", items: { type: "string" } },
          uncertainty_note: { type: ["string", "null"] }
        }
      }
    },
    suggested_improvements: { type: "array", items: { type: "string" } },
    model_ref: {
      type: "object",
      required: ["provider", "model"],
      properties: {
        provider: { type: "string" },
        model: { type: "string" },
        version: { type: ["string", "null"] }
      }
    }
  }
};

const validatePosition = ajv.compile(positionSchema);
const validateSynthesis = ajv.compile(synthesisSchema);
const validateCritique = ajv.compile(critiqueSchema);

// Export validateCritiqueSchema function
export function validateCritiqueSchema(critique: unknown): ValidationResult {
  const valid = validateCritique(critique);
  if (!valid) {
    const errors = validateCritique.errors ? getValidationErrorMessages(validateCritique.errors) : [];
    return { valid: false, errors };
  }
  return { valid: true, errors: [] };
}

// Export schemas for use with Structured Outputs
export { positionSchema, synthesisSchema, critiqueSchema };

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Validate a Position object against the schema.
 */
export function validatePositionSchema(position: unknown): ValidationResult {
  const valid = validatePosition(position);
  if (!valid) {
    const errors = validatePosition.errors ? getValidationErrorMessages(validatePosition.errors) : [];
    return { valid: false, errors };
  }
  return { valid: true, errors: [] };
}

/**
 * Validate a Synthesis object against the schema.
 */
export function validateSynthesisSchema(synthesis: unknown): ValidationResult {
  const valid = validateSynthesis(synthesis);
  if (!valid) {
    const errors = validateSynthesis.errors ? getValidationErrorMessages(validateSynthesis.errors) : [];
    return { valid: false, errors };
  }
  return { valid: true, errors: [] };
}

/**
 * Get validation errors as a formatted string.
 */
export function formatValidationErrors(errors: string[]): string {
  return errors.join("\n");
}

export function getValidationErrorMessages(errors: Array<{ instancePath: string; message?: string }>): string[] {
  return errors.map((e) => `${e.instancePath} ${e.message || ""}`.trim());
}
