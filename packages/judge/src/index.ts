/**
 * Judge subsystem: evaluates debate outputs for epistemic quality.
 */

export type {
  JudgeScores,
  JudgeResult,
  JudgeInput,
  CalibrationAnchor
} from "./types.js";

export { judgeDebateOutput } from "./judge.js";
export {
  runCalibrationCheck,
  runStabilityCheck,
  CALIBRATION_ANCHORS
} from "./calibration.js";
export {
  computeEvidenceCoverageMetrics,
  computeDissentQualityMetrics,
  computeRevisionReadinessMetrics
} from "./deterministic.js";
export { comparePositionsPairwise } from "./pairwise.js";
export type { PairwiseContext, PairwiseResult } from "./pairwise.js";
export { tournamentSelect } from "./tournament.js";
export type { TournamentMethod, TournamentMatch, TournamentRanking, TournamentResult } from "./tournament.js";