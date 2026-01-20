/**
 * Debate Engine main export.
 */

export { runDebate, type OrchestratorResult } from "./orchestrator.js";
export {
  validatePositionSchema,
  validateSynthesisSchema,
  type ValidationResult
} from "./validation.js";
export {
  checkEvidenceDiscipline,
  checkEvidenceDisciplineForPositions,
  type EvidenceDisciplineResult,
  type EvidenceDisciplineError
} from "./evidence-discipline.js";
export {
  validateAndRepairPosition,
  validateAndRepairSynthesis,
  type RepairResult
} from "./repair.js";
export * from "./types.js";
