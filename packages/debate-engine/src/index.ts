/**
 * Debate Engine main export.
 */

export { runDebate, type OrchestratorResult } from "./orchestrator.js";
export {
  validatePositionSchema,
  validatePositionSchemaAndSubstance,
  getPositionSubstanceErrors,
  validateSynthesisSchema,
  coerceSynthesisPayload,
  validateCritiqueSchema,
  type ValidationResult
} from "./validation.js";
export {
  checkEvidenceDiscipline,
  checkEvidenceDisciplineForPositions,
  type EvidenceDisciplineResult,
  type EvidenceDisciplineError,
  type EvidenceViolation,
  type EvidenceViolationType
} from "./evidence-discipline.js";
export {
  validateAndRepairPosition,
  validateAndRepairSynthesis,
  validateAndRepairDecisionSupport,
  type RepairResult,
  type RepairModelOptions
} from "./repair.js";
export {
  generateInquiryQuestions,
  type InquiryQuestion,
  type InquiryGeneratorInput,
  type InquiryGeneratorResult
} from "./inquiry-generator.js";
export * from "./types.js";
export { summarizePositionFailures } from "./position-telemetry.js";
