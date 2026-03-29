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

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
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

/**
 * Validate tournament payload shape inside bundle.debate.debate_output.tournament.
 * Fail-closed for UI rendering when tournament is expected or present.
 */
export function validateTournamentContract(bundle: unknown): ContractValidationResult {
  const errors: ContractValidationError[] = [];
  const schemaId = "socratic-trident/tournament";

  if (!isObject(bundle)) {
    return { valid: true, errors: [], schemaId };
  }

  const display = isObject(bundle.display) ? bundle.display : undefined;
  const expectedTournament = display?.expected_tournament === true;
  const debate = isObject(bundle.debate) ? bundle.debate : undefined;
  const debateOutput = debate && isObject(debate.debate_output) ? debate.debate_output : undefined;
  const tournament = debateOutput?.tournament;

  if (tournament === undefined || tournament === null) {
    if (expectedTournament) {
      errors.push({
        path: "bundle/debate/debate_output/tournament",
        message: "Tournament payload is missing but expected_tournament=true",
        keyword: "required",
      });
    }
    return { valid: errors.length === 0, errors, schemaId };
  }

  if (!isObject(tournament)) {
    errors.push({
      path: "bundle/debate/debate_output/tournament",
      message: "Tournament payload must be an object",
      keyword: "type",
    });
    return { valid: false, errors, schemaId };
  }

  const rankings = tournament.rankings;
  if (!Array.isArray(rankings)) {
    errors.push({
      path: "bundle/debate/debate_output/tournament/rankings",
      message: "rankings must be an array",
      keyword: "type",
    });
  } else {
    rankings.forEach((r, i) => {
      if (!isObject(r)) {
        errors.push({
          path: `bundle/debate/debate_output/tournament/rankings/${i}`,
          message: "ranking entry must be an object",
          keyword: "type",
        });
        return;
      }
      if (!isObject(r.confidence_interval)) {
        errors.push({
          path: `bundle/debate/debate_output/tournament/rankings/${i}/confidence_interval`,
          message: "confidence_interval is required",
          keyword: "required",
        });
      }
      if (!isObject(r.sub_scores)) {
        errors.push({
          path: `bundle/debate/debate_output/tournament/rankings/${i}/sub_scores`,
          message: "sub_scores is required",
          keyword: "required",
        });
      }
      if (!Array.isArray(r.evidence_warnings)) {
        errors.push({
          path: `bundle/debate/debate_output/tournament/rankings/${i}/evidence_warnings`,
          message: "evidence_warnings must be an array",
          keyword: "type",
        });
      }
    });
  }

  const matches = tournament.matches;
  if (!Array.isArray(matches)) {
    errors.push({
      path: "bundle/debate/debate_output/tournament/matches",
      message: "matches must be an array",
      keyword: "type",
    });
  } else {
    matches.forEach((m, i) => {
      if (!isObject(m)) {
        errors.push({
          path: `bundle/debate/debate_output/tournament/matches/${i}`,
          message: "match entry must be an object",
          keyword: "type",
        });
        return;
      }
      if (!isNumber(m.round)) {
        errors.push({
          path: `bundle/debate/debate_output/tournament/matches/${i}/round`,
          message: "round is required and must be numeric",
          keyword: "required",
        });
      }
      const judgeMetadata = m.judge_metadata;
      if (!isObject(judgeMetadata)) {
        errors.push({
          path: `bundle/debate/debate_output/tournament/matches/${i}/judge_metadata`,
          message: "judge_metadata is required",
          keyword: "required",
        });
      } else {
        if (!Array.isArray(judgeMetadata.basis) || judgeMetadata.basis.length === 0) {
          errors.push({
            path: `bundle/debate/debate_output/tournament/matches/${i}/judge_metadata/basis`,
            message: "basis is required and must be a non-empty array",
            keyword: "required",
          });
        }
        if (typeof judgeMetadata.calibration !== "string") {
          errors.push({
            path: `bundle/debate/debate_output/tournament/matches/${i}/judge_metadata/calibration`,
            message: "calibration is required",
            keyword: "required",
          });
        }
      }
    });
  }

  const metadata = tournament.metadata;
  if (!isObject(metadata)) {
    errors.push({
      path: "bundle/debate/debate_output/tournament/metadata",
      message: "metadata is required",
      keyword: "required",
    });
  } else {
    if (!Array.isArray(metadata.tie_break_order) || metadata.tie_break_order.length === 0) {
      errors.push({
        path: "bundle/debate/debate_output/tournament/metadata/tie_break_order",
        message: "tie_break_order is required and must be a non-empty array",
        keyword: "required",
      });
    }
    if (!isNumber(metadata.min_recommended_matches)) {
      errors.push({
        path: "bundle/debate/debate_output/tournament/metadata/min_recommended_matches",
        message: "min_recommended_matches is required",
        keyword: "required",
      });
    }
    if (!isNumber(metadata.diversity_score)) {
      errors.push({
        path: "bundle/debate/debate_output/tournament/metadata/diversity_score",
        message: "diversity_score is required",
        keyword: "required",
      });
    }
    if (!isObject(metadata.robustness_pass)) {
      errors.push({
        path: "bundle/debate/debate_output/tournament/metadata/robustness_pass",
        message: "robustness_pass is required",
        keyword: "required",
      });
    }
  }

  return { valid: errors.length === 0, errors, schemaId };
}

/**
 * Validate decision_support payload inside bundle.debate.debate_output.decision_support.
 * Fail-closed when expected_decision_support=true or payload is present but malformed.
 */
export function validateDecisionSupportContract(bundle: unknown): ContractValidationResult {
  const errors: ContractValidationError[] = [];
  const schemaId = "socratic-trident/decision-support";

  if (!isObject(bundle)) {
    return { valid: true, errors: [], schemaId };
  }

  const display = isObject(bundle.display) ? bundle.display : undefined;
  const expected = display?.expected_decision_support === true;
  const debate = isObject(bundle.debate) ? bundle.debate : undefined;
  const debateOutput = debate && isObject(debate.debate_output) ? debate.debate_output : undefined;
  const decisionSupport = debateOutput?.decision_support;

  if (decisionSupport === undefined || decisionSupport === null) {
    if (expected) {
      errors.push({
        path: "bundle/debate/debate_output/decision_support",
        message: "decision_support payload is missing but expected_decision_support=true",
        keyword: "required",
      });
    }
    return { valid: errors.length === 0, errors, schemaId };
  }

  if (!isObject(decisionSupport)) {
    errors.push({
      path: "bundle/debate/debate_output/decision_support",
      message: "decision_support must be an object",
      keyword: "type",
    });
    return { valid: false, errors, schemaId };
  }

  if (typeof decisionSupport.version !== "string") {
    errors.push({
      path: "bundle/debate/debate_output/decision_support/version",
      message: "version is required",
      keyword: "required",
    });
  }
  if (typeof decisionSupport.computed_at !== "string") {
    errors.push({
      path: "bundle/debate/debate_output/decision_support/computed_at",
      message: "computed_at is required",
      keyword: "required",
    });
  }

  if (!Array.isArray(decisionSupport.options) || decisionSupport.options.length === 0) {
    errors.push({
      path: "bundle/debate/debate_output/decision_support/options",
      message: "options must be a non-empty array",
      keyword: "type",
    });
  } else {
    decisionSupport.options.forEach((option, i) => {
      if (!isObject(option)) {
        errors.push({
          path: `bundle/debate/debate_output/decision_support/options/${i}`,
          message: "option must be an object",
          keyword: "type",
        });
        return;
      }
      if (typeof option.id !== "string" || !option.id.trim()) {
        errors.push({
          path: `bundle/debate/debate_output/decision_support/options/${i}/id`,
          message: "id is required",
          keyword: "required",
        });
      }
      if (typeof option.title !== "string" || !option.title.trim()) {
        errors.push({
          path: `bundle/debate/debate_output/decision_support/options/${i}/title`,
          message: "title is required",
          keyword: "required",
        });
      }
      if (!isObject(option.expected_upside) || !isNumber(option.expected_upside.score_0_100)) {
        errors.push({
          path: `bundle/debate/debate_output/decision_support/options/${i}/expected_upside`,
          message: "expected_upside with numeric score_0_100 is required",
          keyword: "required",
        });
      }
      if (!isObject(option.expected_downside) || !isNumber(option.expected_downside.score_0_100)) {
        errors.push({
          path: `bundle/debate/debate_output/decision_support/options/${i}/expected_downside`,
          message: "expected_downside with numeric score_0_100 is required",
          keyword: "required",
        });
      }
      if (!isObject(option.confidence_interval)) {
        errors.push({
          path: `bundle/debate/debate_output/decision_support/options/${i}/confidence_interval`,
          message: "confidence_interval is required",
          keyword: "required",
        });
      }
      if (!isObject(option.links)) {
        errors.push({
          path: `bundle/debate/debate_output/decision_support/options/${i}/links`,
          message: "links is required",
          keyword: "required",
        });
      } else {
        if (!Array.isArray(option.links.claim_ids)) {
          errors.push({
            path: `bundle/debate/debate_output/decision_support/options/${i}/links/claim_ids`,
            message: "claim_ids must be an array",
            keyword: "type",
          });
        }
        if (!Array.isArray(option.links.crux_ids)) {
          errors.push({
            path: `bundle/debate/debate_output/decision_support/options/${i}/links/crux_ids`,
            message: "crux_ids must be an array",
            keyword: "type",
          });
        }
        if (!Array.isArray(option.links.evidence_ids)) {
          errors.push({
            path: `bundle/debate/debate_output/decision_support/options/${i}/links/evidence_ids`,
            message: "evidence_ids must be an array",
            keyword: "type",
          });
        }
      }
    });
  }

  return { valid: errors.length === 0, errors, schemaId };
}

/**
 * Validate claim_evidence_diagnostics payload inside bundle.debate.debate_output.
 * Fail-closed when expected_claim_evidence_diagnostics=true or payload is present but malformed.
 */
export function validateClaimEvidenceDiagnosticsContract(bundle: unknown): ContractValidationResult {
  const errors: ContractValidationError[] = [];
  const schemaId = "socratic-trident/claim-evidence-diagnostics";

  if (!isObject(bundle)) {
    return { valid: true, errors: [], schemaId };
  }

  const display = isObject(bundle.display) ? bundle.display : undefined;
  const expected = display?.expected_claim_evidence_diagnostics === true;
  const debate = isObject(bundle.debate) ? bundle.debate : undefined;
  const debateOutput = debate && isObject(debate.debate_output) ? debate.debate_output : undefined;
  const diagnostics = debateOutput?.claim_evidence_diagnostics;

  if (diagnostics === undefined || diagnostics === null) {
    if (expected) {
      errors.push({
        path: "bundle/debate/debate_output/claim_evidence_diagnostics",
        message: "claim_evidence_diagnostics payload is missing but expected_claim_evidence_diagnostics=true",
        keyword: "required",
      });
    }
    return { valid: errors.length === 0, errors, schemaId };
  }

  if (!Array.isArray(diagnostics)) {
    errors.push({
      path: "bundle/debate/debate_output/claim_evidence_diagnostics",
      message: "claim_evidence_diagnostics must be an array",
      keyword: "type",
    });
    return { valid: false, errors, schemaId };
  }

  diagnostics.forEach((item, i) => {
    if (!isObject(item)) {
      errors.push({
        path: `bundle/debate/debate_output/claim_evidence_diagnostics/${i}`,
        message: "entry must be an object",
        keyword: "type",
      });
      return;
    }
    if (typeof item.claim_id !== "string" || !item.claim_id.trim()) {
      errors.push({
        path: `bundle/debate/debate_output/claim_evidence_diagnostics/${i}/claim_id`,
        message: "claim_id is required",
        keyword: "required",
      });
    }
    if (!isNumber(item.evidence_strength_score)) {
      errors.push({
        path: `bundle/debate/debate_output/claim_evidence_diagnostics/${i}/evidence_strength_score`,
        message: "evidence_strength_score is required and must be numeric",
        keyword: "required",
      });
    }
    if (typeof item.grade !== "string" || !["A", "B", "C", "D", "F"].includes(item.grade)) {
      errors.push({
        path: `bundle/debate/debate_output/claim_evidence_diagnostics/${i}/grade`,
        message: "grade must be one of A|B|C|D|F",
        keyword: "enum",
      });
    }
    if (!isObject(item.dimensions)) {
      errors.push({
        path: `bundle/debate/debate_output/claim_evidence_diagnostics/${i}/dimensions`,
        message: "dimensions is required",
        keyword: "required",
      });
    } else {
      const dimensionKeys = [
        "source_quality",
        "recency_score",
        "corroboration_count",
        "conflict_flags_count",
        "citation_integrity",
        "coverage",
      ] as const;
      dimensionKeys.forEach((key) => {
        if (!isNumber(item.dimensions[key])) {
          errors.push({
            path: `bundle/debate/debate_output/claim_evidence_diagnostics/${i}/dimensions/${key}`,
            message: `${key} must be numeric`,
            keyword: "type",
          });
        }
      });
    }
    if (!Array.isArray(item.supporting_evidence_ids)) {
      errors.push({
        path: `bundle/debate/debate_output/claim_evidence_diagnostics/${i}/supporting_evidence_ids`,
        message: "supporting_evidence_ids must be an array",
        keyword: "type",
      });
    }
    if (!Array.isArray(item.conflicting_evidence_ids)) {
      errors.push({
        path: `bundle/debate/debate_output/claim_evidence_diagnostics/${i}/conflicting_evidence_ids`,
        message: "conflicting_evidence_ids must be an array",
        keyword: "type",
      });
    }
    if (!Array.isArray(item.missing_evidence_notes)) {
      errors.push({
        path: `bundle/debate/debate_output/claim_evidence_diagnostics/${i}/missing_evidence_notes`,
        message: "missing_evidence_notes must be an array",
        keyword: "type",
      });
    }
  });

  return { valid: errors.length === 0, errors, schemaId };
}

/**
 * Validate simulation_model payload inside bundle.debate.debate_output.
 * Fail-closed when expected_scenario_simulator=true or payload is present but malformed.
 */
export function validateScenarioSimulatorContract(bundle: unknown): ContractValidationResult {
  const errors: ContractValidationError[] = [];
  const schemaId = "socratic-trident/scenario-simulator";

  if (!isObject(bundle)) {
    return { valid: true, errors: [], schemaId };
  }

  const display = isObject(bundle.display) ? bundle.display : undefined;
  const expected = display?.expected_scenario_simulator === true;
  const debate = isObject(bundle.debate) ? bundle.debate : undefined;
  const debateOutput = debate && isObject(debate.debate_output) ? debate.debate_output : undefined;
  const simulationModel = debateOutput?.simulation_model;

  if (simulationModel === undefined || simulationModel === null) {
    if (expected) {
      errors.push({
        path: "bundle/debate/debate_output/simulation_model",
        message: "simulation_model payload is missing but expected_scenario_simulator=true",
        keyword: "required",
      });
    }
    return { valid: errors.length === 0, errors, schemaId };
  }

  if (!isObject(simulationModel)) {
    errors.push({
      path: "bundle/debate/debate_output/simulation_model",
      message: "simulation_model must be an object",
      keyword: "type",
    });
    return { valid: false, errors, schemaId };
  }

  if (!Array.isArray(simulationModel.assumptions)) {
    errors.push({
      path: "bundle/debate/debate_output/simulation_model/assumptions",
      message: "assumptions must be an array",
      keyword: "type",
    });
  }
  if (!Array.isArray(simulationModel.cruxes)) {
    errors.push({
      path: "bundle/debate/debate_output/simulation_model/cruxes",
      message: "cruxes must be an array",
      keyword: "type",
    });
  }
  if (!Array.isArray(simulationModel.dependency_edges)) {
    errors.push({
      path: "bundle/debate/debate_output/simulation_model/dependency_edges",
      message: "dependency_edges must be an array",
      keyword: "type",
    });
  }
  if (!isObject(simulationModel.base_outcomes)) {
    errors.push({
      path: "bundle/debate/debate_output/simulation_model/base_outcomes",
      message: "base_outcomes is required",
      keyword: "required",
    });
  } else {
    if (!Array.isArray(simulationModel.base_outcomes.option_ordering)) {
      errors.push({
        path: "bundle/debate/debate_output/simulation_model/base_outcomes/option_ordering",
        message: "option_ordering must be an array",
        keyword: "type",
      });
    }
    if (!Array.isArray(simulationModel.base_outcomes.option_confidence)) {
      errors.push({
        path: "bundle/debate/debate_output/simulation_model/base_outcomes/option_confidence",
        message: "option_confidence must be an array",
        keyword: "type",
      });
    }
  }
  if (!Array.isArray(simulationModel.delta_projection)) {
    errors.push({
      path: "bundle/debate/debate_output/simulation_model/delta_projection",
      message: "delta_projection must be an array",
      keyword: "type",
    });
  }

  return { valid: errors.length === 0, errors, schemaId };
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
