/**
 * Pairwise position comparison for tournament ranking.
 */

import {
  createProviderInstance,
  DEFAULT_MODEL_PROVIDER,
  resolveDefaultModelName
} from "@trident/model-providers";
import type { PositionForJudge } from "./types.js";
import type { JudgeInput } from "./types.js";

export interface PairwiseContext {
  query: string;
  evidence_pack?: JudgeInput["evidence_pack"];
  inquiry?: JudgeInput["inquiry"];
}

export interface PairwiseResult {
  winner: "a" | "b" | "tie";
  confidence: number; // 0-1
  rationale: string;
  judge_metadata: {
    method: "llm" | "heuristic";
    timestamp: string;
    calibration: "calibrated" | "uncalibrated" | "fallback";
    basis: string[];
    model_used?: {
      provider: string;
      model: string;
    };
  };
}

/**
 * Compare two positions pairwise and determine winner.
 * 
 * Supports two modes:
 * - USE_REAL_MODELS=true → LLM judge comparison
 * - Fallback → Deterministic heuristic comparison
 */
async function comparePositionForJudgesPairwise(
  positionA: PositionForJudge,
  positionB: PositionForJudge,
  context: PairwiseContext,
  options?: {
    useLLM?: boolean;
    modelProvider?: string;
    model?: string;
  }
): Promise<PairwiseResult> {
  const useLLM = options?.useLLM ?? process.env.USE_REAL_MODELS !== "false";

  if (useLLM) {
    return await compareWithLLM(positionA, positionB, context, options);
  } else {
    return compareWithHeuristic(positionA, positionB, context);
  }
}

/**
 * Compare positions using LLM judge.
 */
async function compareWithLLM(
  positionA: PositionForJudge,
  positionB: PositionForJudge,
  context: PairwiseContext,
  options?: {
    modelProvider?: string;
    model?: string;
  }
): Promise<PairwiseResult> {
  const configuredProvider = options?.modelProvider || process.env.MODEL_PROVIDER || DEFAULT_MODEL_PROVIDER;
  const configuredModel = options?.model || resolveDefaultModelName(configuredProvider);
  const provider = createProviderInstance(configuredProvider);
  const model = configuredModel;

  const prompt = buildPairwisePrompt(positionA, positionB, context);

  try {
    const response = await provider.generateJSON({
      system: "You are a judge evaluating debate positions. Output valid JSON only.",
      user: prompt,
      schema: {
        type: "object",
        required: ["winner", "confidence", "rationale"],
        properties: {
          winner: {
            type: "string",
            enum: ["a", "b", "tie"]
          },
          confidence: {
            type: "number",
            minimum: 0,
            maximum: 1
          },
          rationale: {
            type: "string"
          }
        }
      } as Record<string, unknown>,
      model,
      temperature: 0.3 // Lower temperature for more consistent judging
    });

    const result = response.json as {
      winner: "a" | "b" | "tie";
      confidence: number;
      rationale: string;
    };

    return {
      winner: result.winner,
      confidence: Math.max(0, Math.min(1, result.confidence)),
      rationale: result.rationale,
      judge_metadata: {
        method: "llm",
        timestamp: new Date().toISOString(),
        calibration: "uncalibrated",
        basis: ["evidence quality", "uncertainty handling", "citation coverage"],
        model_used: {
          provider: options?.modelProvider || "openai",
          model
        }
      }
    };
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
}

/**
 * Compare positions using deterministic heuristic.
 */
function compareWithHeuristic(
  positionA: PositionForJudge,
  positionB: PositionForJudge,
  context: PairwiseContext
): PairwiseResult {
  // Score each position on multiple dimensions
  const scoreA = computeHeuristicScore(positionA, context);
  const scoreB = computeHeuristicScore(positionB, context);

  const diff = scoreA - scoreB;
  const absDiff = Math.abs(diff);
  
  // Determine winner
  let winner: "a" | "b" | "tie";
  let confidence: number;
  
  if (absDiff < 0.05) {
    // Very close scores → tie
    winner = "tie";
    confidence = 0.5;
  } else if (diff > 0) {
    winner = "a";
    confidence = Math.min(0.95, 0.5 + absDiff * 2); // Scale confidence based on margin
  } else {
    winner = "b";
    confidence = Math.min(0.95, 0.5 + absDiff * 2);
  }

  // Build rationale
  const rationale = buildHeuristicRationale(positionA, positionB, scoreA, scoreB, winner);

  return {
    winner,
    confidence,
    rationale,
    judge_metadata: {
      method: "heuristic",
      timestamp: new Date().toISOString(),
      calibration: "fallback",
      basis: ["evidence quality", "uncertainty handling", "citation coverage"]
    }
  };
}

/**
 * Compute heuristic score for a position (0-1).
 */
function computeHeuristicScore(position: PositionForJudge, _context: PairwiseContext): number {
  let score = 0;
  let weightSum = 0;

  // 1. Evidence coverage (30% weight)
  const evidenceWeight = 0.3;
  const evidenceScore = computeEvidenceScore(position);
  score += evidenceScore * evidenceWeight;
  weightSum += evidenceWeight;

  // 2. Argument structure (25% weight)
  const structureWeight = 0.25;
  const structureScore = computeStructureScore(position);
  score += structureScore * structureWeight;
  weightSum += structureWeight;

  // 3. Vulnerability acknowledgment (25% weight)
  const vulnerabilityWeight = 0.25;
  const vulnerabilityScore = computeVulnerabilityScore(position);
  score += vulnerabilityScore * vulnerabilityWeight;
  weightSum += vulnerabilityWeight;

  // 4. Confidence calibration (20% weight)
  const confidenceWeight = 0.2;
  const confidenceScore = computeConfidenceScore(position);
  score += confidenceScore * confidenceWeight;
  weightSum += confidenceWeight;

  // Normalize by weight sum (should be 1.0, but normalize for safety)
  return weightSum > 0 ? score / weightSum : 0.5;
}

/**
 * Compute evidence coverage score (0-1).
 */
function computeEvidenceScore(position: PositionForJudge): number {
  const claims = position.steelman?.key_claims || [];
  if (claims.length === 0) {
    return 0;
  }

  let claimsWithEvidence = 0;
  let totalEvidenceCitations = 0;

  for (const claim of claims) {
    const evidenceCount = claim.supported_by?.length || 0;
    if (evidenceCount > 0) {
      claimsWithEvidence++;
      totalEvidenceCitations += evidenceCount;
    }
    if (claim.uncertainty_note && claim.uncertainty_note.trim().length > 0) {
      claimsWithEvidence++; // Uncertainty note counts as evidence awareness
    }
  }

  const coverageRate = claims.length > 0 ? claimsWithEvidence / claims.length : 0;
  const avgCitations = claims.length > 0 ? totalEvidenceCitations / claims.length : 0;

  // Combine coverage rate (70%) and average citations (30%)
  return Math.min(1, coverageRate * 0.7 + Math.min(1, avgCitations / 3) * 0.3);
}

/**
 * Compute argument structure score (0-1).
 */
function computeStructureScore(position: PositionForJudge): number {
  const claims = position.steelman?.key_claims || [];
  if (claims.length === 0) {
    return 0;
  }

  // Reward more claims (up to a point), better structure
  const claimCountScore = Math.min(1, claims.length / 5); // Optimal around 5 claims
  
  // Check for argument flow (claims with attacks/supports)
  let structuredClaims = 0;
  for (const claim of claims) {
    if ((claim.attacked_by?.length || 0) > 0 || (claim.supported_by?.length || 0) > 0) {
      structuredClaims++;
    }
  }
  const structureRate = claims.length > 0 ? structuredClaims / claims.length : 0;

  return (claimCountScore * 0.4 + structureRate * 0.6);
}

/**
 * Compute vulnerability acknowledgment score (0-1).
 */
function computeVulnerabilityScore(position: PositionForJudge): number {
  const vulnerabilities = position.vulnerabilities;
  if (!vulnerabilities) {
    return 0;
  }

  const hasCounterarguments = (vulnerabilities.best_counterarguments?.length || 0) > 0;
  const hasDisconfirmingEvidence = (vulnerabilities.disconfirming_evidence_needed?.length || 0) > 0;
  const hasFailureModes = (vulnerabilities.known_failure_modes?.length || 0) > 0;

  // Reward comprehensive vulnerability acknowledgment
  let score = 0;
  if (hasCounterarguments) score += 0.4;
  if (hasDisconfirmingEvidence) score += 0.4;
  if (hasFailureModes) score += 0.2;

  return Math.min(1, score);
}

/**
 * Compute confidence calibration score (0-1).
 */
function computeConfidenceScore(position: PositionForJudge): number {
  const confidence = position.confidence;
  if (!confidence) {
    return 0.5; // Neutral if no confidence info
  }

  // Reward moderate confidence (not overconfident, not underconfident)
  // Confidence levels: 0-5, optimal around 2-3
  const level = confidence.overall;
  const calibrationNote = confidence.calibration_note || "";

  // Base score: reward moderate confidence
  let score = 0.5;
  if (level === 2 || level === 3) {
    score = 0.8; // Good calibration
  } else if (level === 1 || level === 4) {
    score = 0.6; // Acceptable
  } else if (level === 0 || level === 5) {
    score = 0.3; // Over/underconfident
  }

  // Bonus for calibration note
  if (calibrationNote.trim().length > 20) {
    score = Math.min(1, score + 0.1);
  }

  return score;
}

/**
 * Build heuristic rationale.
 */
function buildHeuristicRationale(
  positionA: PositionForJudge,
  positionB: PositionForJudge,
  scoreA: number,
  scoreB: number,
  winner: "a" | "b" | "tie"
): string {
  const diff = Math.abs(scoreA - scoreB);
  
  if (winner === "tie") {
    return `Both positions scored similarly (${scoreA.toFixed(2)} vs ${scoreB.toFixed(2)}). The difference is within the margin of error.`;
  }

  const winnerScore = winner === "a" ? scoreA : scoreB;
  const loserScore = winner === "a" ? scoreB : scoreA;

  const reasons: string[] = [];

  // Compare evidence coverage
  const evidenceA = computeEvidenceScore(positionA);
  const evidenceB = computeEvidenceScore(positionB);
  if (Math.abs(evidenceA - evidenceB) > 0.1) {
    if (winner === "a" && evidenceA > evidenceB) {
      reasons.push("better evidence coverage");
    } else if (winner === "b" && evidenceB > evidenceA) {
      reasons.push("better evidence coverage");
    }
  }

  // Compare vulnerability acknowledgment
  const vulnA = computeVulnerabilityScore(positionA);
  const vulnB = computeVulnerabilityScore(positionB);
  if (Math.abs(vulnA - vulnB) > 0.1) {
    if (winner === "a" && vulnA > vulnB) {
      reasons.push("more comprehensive vulnerability acknowledgment");
    } else if (winner === "b" && vulnB > vulnA) {
      reasons.push("more comprehensive vulnerability acknowledgment");
    }
  }

  const reasonText = reasons.length > 0
    ? ` due to ${reasons.join(" and ")}`
    : ` (score difference: ${diff.toFixed(2)})`;

  return `Position ${winner.toUpperCase()} wins with score ${winnerScore.toFixed(2)} vs ${loserScore.toFixed(2)}${reasonText}.`;
}

/**
 * Build pairwise comparison prompt for LLM.
 */
function buildPairwisePrompt(
  positionA: PositionForJudge,
  positionB: PositionForJudge,
  context: PairwiseContext
): string {
  return `Compare two debate positions and determine which is stronger.

Query: ${context.query}

PositionForJudge A (${positionA.stance}):
Thesis: ${positionA.thesis}
Key Claims: ${positionA.steelman?.key_claims?.length || 0}
Evidence Citations: ${positionA.steelman?.best_supporting_evidence?.length || 0}
Vulnerabilities Acknowledged: ${(positionA.vulnerabilities?.best_counterarguments?.length || 0) + (positionA.vulnerabilities?.disconfirming_evidence_needed?.length || 0)}

Position B (${positionB.stance}):
Thesis: ${positionB.thesis}
Key Claims: ${positionB.steelman?.key_claims?.length || 0}
Evidence Citations: ${positionB.steelman?.best_supporting_evidence?.length || 0}
Vulnerabilities Acknowledged: ${(positionB.vulnerabilities?.best_counterarguments?.length || 0) + (positionB.vulnerabilities?.disconfirming_evidence_needed?.length || 0)}

Evaluate based on:
1. Evidence quality and coverage
2. Argument structure and clarity
3. Vulnerability acknowledgment (steelman quality)
4. Confidence calibration

Output JSON with:
- winner: "a", "b", or "tie"
- confidence: 0-1 (how confident you are in the judgment)
- rationale: brief explanation`;
}

/** Public API: pairwise comparison (alias for comparePositionForJudgesPairwise). */
export { comparePositionForJudgesPairwise as comparePositionsPairwise };
