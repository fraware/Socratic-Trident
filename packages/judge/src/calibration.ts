/**
 * Judge calibration harness: anchors and stability checks.
 */

import type { CalibrationAnchor, JudgeResult, JudgeScores } from "./types.js";
import { judgeDebateOutput } from "./judge.js";

/**
 * Calibration anchors: known-good and known-bad examples.
 */
export const CALIBRATION_ANCHORS: CalibrationAnchor[] = [
  {
    anchor_id: "anchor_minimal_good",
    description: "Minimal good example: 2 positions, evidence cited, no decoy citations",
    expected_scores: {
      evidence_coverage: {
        score: 80,
        rationale: "",
        metrics: {
          total_claims: 0,
          claims_with_evidence: 0,
          claims_with_uncertainty_note: 0,
          evidence_citation_rate: 0.8,
          decoy_citation_rate: 0,
          decoy_citations: []
        }
      },
      dissent_quality: {
        score: 70,
        rationale: "",
        metrics: {
          num_positions: 2,
          thesis_divergence_score: 0.7,
          counterargument_strength: 0.6,
          steelman_quality: 0.7
        }
      }
    },
    debate_output: {} as unknown,
    evidence_pack: {
      provided: [],
      retrieved: [],
      decoy: [{ evidence_id: "decoy_1", provenance: { source: "decoy" } }]
    },
    inquiry: {
      questions: [],
      answers: []
    }
  }
  // More anchors can be added here
];

/**
 * Run calibration check: judge an anchor and compare to expected scores.
 */
export async function runCalibrationCheck(
  anchor: CalibrationAnchor,
  options?: { useLLM?: boolean; modelProvider?: string; model?: string }
): Promise<{
  passed: boolean;
  deviations: Array<{
    metric: string;
    expected: number;
    actual: number;
    deviation: number;
  }>;
  result: JudgeResult;
}> {
  const result = await judgeDebateOutput(
    {
      debate_output: anchor.debate_output,
      evidence_pack: anchor.evidence_pack,
      inquiry: anchor.inquiry
    },
    options
  );

  const deviations: Array<{
    metric: string;
    expected: number;
    actual: number;
    deviation: number;
  }> = [];

  // Compare expected vs actual scores
  if (anchor.expected_scores.evidence_coverage) {
    const expected = anchor.expected_scores.evidence_coverage.score;
    const actual = result.scores.evidence_coverage.score;
    const deviation = Math.abs(expected - actual);
    deviations.push({ metric: "evidence_coverage.score", expected, actual, deviation });
  }

  if (anchor.expected_scores.dissent_quality) {
    const expected = anchor.expected_scores.dissent_quality.score;
    const actual = result.scores.dissent_quality.score;
    const deviation = Math.abs(expected - actual);
    deviations.push({ metric: "dissent_quality.score", expected, actual, deviation });
  }

  // Consider calibration passed if all deviations are within tolerance
  const tolerance = 15; // Allow ±15 points deviation
  const passed = deviations.every((d) => d.deviation <= tolerance);

  return {
    passed,
    deviations,
    result
  };
}

/**
 * Stability check: judge the same input multiple times and check consistency.
 */
export async function runStabilityCheck(
  input: {
    debate_output: unknown;
    evidence_pack: {
      provided: Array<{ evidence_id: string; provenance: { source: string } }>;
      retrieved: Array<{ evidence_id: string; provenance: { source: string } }>;
      decoy: Array<{ evidence_id: string; provenance: { source: string } }>;
    };
    inquiry: {
      questions: Array<{ q_id: string; text: string }>;
      answers: Array<{ q_id: string; answer: string }>;
    };
  },
  runs: number = 3,
  options?: { useLLM?: boolean; modelProvider?: string; model?: string }
): Promise<{
  stable: boolean;
  scores: JudgeResult[];
  variance: {
    evidence_coverage: number;
    dissent_quality: number;
    steelman_quality: number;
    revision_readiness: number;
    overall: number;
  };
}> {
  const results: JudgeResult[] = [];

  for (let i = 0; i < runs; i++) {
    const result = await judgeDebateOutput(input, options);
    results.push(result);
  }

  // Compute variance for each score dimension
  const computeVariance = (scores: number[]): number => {
    const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
    const variance =
      scores.reduce((sum, score) => sum + Math.pow(score - mean, 2), 0) / scores.length;
    return variance;
  };

  const variance = {
    evidence_coverage: computeVariance(results.map((r) => r.scores.evidence_coverage.score)),
    dissent_quality: computeVariance(results.map((r) => r.scores.dissent_quality.score)),
    steelman_quality: computeVariance(results.map((r) => r.scores.steelman_quality.score)),
    revision_readiness: computeVariance(results.map((r) => r.scores.revision_readiness.score)),
    overall: computeVariance(results.map((r) => r.scores.overall.score))
  };

  // Consider stable if variance is low (threshold: < 25 for variance, which is ~5 std dev)
  const maxVariance = 25;
  const stable =
    variance.evidence_coverage < maxVariance &&
    variance.dissent_quality < maxVariance &&
    variance.steelman_quality < maxVariance &&
    variance.revision_readiness < maxVariance &&
    variance.overall < maxVariance;

  return {
    stable,
    scores: results,
    variance
  };
}
