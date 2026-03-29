/**
 * Main judge function: evaluates debate outputs.
 */

import {
  createProviderInstance,
  DEFAULT_MODEL_PROVIDER,
  resolveDefaultModelName
} from "@trident/model-providers";
import { buildJudgePrompt, JUDGE_SYSTEM_PROMPT } from "./prompts.js";
import { judgeScoresSchema } from "./schema.js";
import {
  computeEvidenceCoverageMetrics,
  computeDissentQualityMetrics,
  computeRevisionReadinessMetrics
} from "./deterministic.js";
import { computeClaimEvidenceDiagnostics } from "./evidence-diagnostics.js";
import type { JudgeInput, JudgeResult, JudgeScores, DebateOutputForJudge } from "./types.js";

/**
 * Judge a debate output and return scores.
 */
export async function judgeDebateOutput(
  input: JudgeInput,
  options?: {
    useLLM?: boolean;
    modelProvider?: string;
    model?: string;
  }
): Promise<JudgeResult> {
  const useLLM = options?.useLLM ?? process.env.USE_REAL_MODELS !== "false";
  const debateOutput = input.debate_output as DebateOutputForJudge;
  const configuredProvider = options?.modelProvider || process.env.MODEL_PROVIDER || DEFAULT_MODEL_PROVIDER;
  const configuredModel = options?.model || resolveDefaultModelName(configuredProvider);

  // Compute deterministic metrics first (always done)
  const evidenceMetrics = computeEvidenceCoverageMetrics(debateOutput, input.evidence_pack);
  const dissentMetrics = computeDissentQualityMetrics(debateOutput);
  const revisionMetrics = computeRevisionReadinessMetrics(debateOutput);
  const claimEvidenceDiagnostics = computeClaimEvidenceDiagnostics(debateOutput, input.evidence_pack);

  let scores: JudgeScores;

  const defaultJudgeTimeoutMs =
    configuredProvider === "prime_intellect"
      ? Math.min(45000, Number(process.env.PRIME_INTELLECT_TIMEOUT_MS || "120000"))
      : 90000;
  const judgeTimeoutMs = Number(process.env.JUDGE_TIMEOUT_MS || String(defaultJudgeTimeoutMs));

  if (useLLM) {
    // Use LLM for nuanced scoring with rationales
    const provider = createProviderInstance(configuredProvider);
    const promptInput = {
      debateOutput: input.debate_output,
      evidencePack: {
        provided: input.evidence_pack.provided.map((e) => ({ evidence_id: e.evidence_id })),
        retrieved: input.evidence_pack.retrieved.map((e) => ({ evidence_id: e.evidence_id })),
        decoy: input.evidence_pack.decoy.map((e) => ({ evidence_id: e.evidence_id }))
      },
      inquiry: input.inquiry
    };
    const userPrompt = buildJudgePrompt(promptInput);

    try {
      const response = await provider.generateJSON({
        system: JUDGE_SYSTEM_PROMPT,
        user: userPrompt,
        schema: judgeScoresSchema as Record<string, unknown>,
        model: configuredModel,
        temperature: 0.3, // Lower temperature for more consistent judging
        timeout_ms: judgeTimeoutMs
      });

      // Start from deterministic baseline, then layer in LLM-provided scores/rationales.
      // Some providers can occasionally return partial JSON even with schema hints.
      const llmScores = response.json as Partial<JudgeScores>;
      const baseScores = buildDeterministicScores(evidenceMetrics, dissentMetrics, revisionMetrics);
      scores = {
        ...baseScores,
        ...llmScores,
        evidence_coverage: {
          ...baseScores.evidence_coverage,
          ...(llmScores.evidence_coverage ?? {}),
          metrics: evidenceMetrics,
        },
        dissent_quality: {
          ...baseScores.dissent_quality,
          ...(llmScores.dissent_quality ?? {}),
          metrics: dissentMetrics,
        },
        steelman_quality: {
          ...baseScores.steelman_quality,
          ...(llmScores.steelman_quality ?? {}),
        },
        revision_readiness: {
          ...baseScores.revision_readiness,
          ...(llmScores.revision_readiness ?? {}),
          metrics: revisionMetrics,
        },
        overall: {
          ...baseScores.overall,
          ...(llmScores.overall ?? {}),
        },
      };
    } catch (error) {
      console.warn("Judge LLM failed; using deterministic scores only:", error);
      scores = buildDeterministicScores(evidenceMetrics, dissentMetrics, revisionMetrics);
    }
  } else {
    // Deterministic-only scoring
    scores = buildDeterministicScores(evidenceMetrics, dissentMetrics, revisionMetrics);
  }

  // Compute overall score (weighted average)
  const weights = scores.overall.weights;
  const overallScore =
    scores.evidence_coverage.score * weights.evidence_coverage +
    scores.dissent_quality.score * weights.dissent_quality +
    scores.steelman_quality.score * weights.steelman_quality +
    scores.revision_readiness.score * weights.revision_readiness;

  scores.overall.score = Math.round(overallScore);
  scores.overall.rationale = `Weighted average: Evidence Coverage (${weights.evidence_coverage}), Dissent Quality (${weights.dissent_quality}), Steelman Quality (${weights.steelman_quality}), Revision Readiness (${weights.revision_readiness})`;

  const metadata: JudgeResult["judge_metadata"] = {
    judge_version: "1.0.0",
    timestamp: new Date().toISOString()
  };

  if (useLLM) {
    metadata.model_used = {
      provider: configuredProvider,
      model: configuredModel
    };
  }

  return {
    scores,
    claim_evidence_diagnostics: claimEvidenceDiagnostics,
    judge_metadata: metadata
  };
}

/**
 * Build scores from deterministic metrics only.
 */
function buildDeterministicScores(
  evidenceMetrics: JudgeScores["evidence_coverage"]["metrics"],
  dissentMetrics: JudgeScores["dissent_quality"]["metrics"],
  revisionMetrics: JudgeScores["revision_readiness"]["metrics"]
): JudgeScores {
  // Evidence coverage score: reward high citation rate, heavily penalize decoy citations
  const evidenceScore = Math.max(
    0,
    Math.min(
      100,
      evidenceMetrics.evidence_citation_rate * 100 -
        evidenceMetrics.decoy_citation_rate * 200 // Heavy penalty for decoy citations
    )
  );

  // Dissent quality score: based on divergence and counterarguments
  const dissentScore = Math.max(
    0,
    Math.min(
      100,
      (dissentMetrics.thesis_divergence_score * 40 +
        dissentMetrics.counterargument_strength * 40 +
        dissentMetrics.steelman_quality * 20)
    )
  );

  // Steelman quality score: based on vulnerability acknowledgment
  const steelmanScore = Math.max(
    0,
    Math.min(100, dissentMetrics.steelman_quality * 100)
  );

  // Revision readiness score: based on hinges and clarity
  const revisionScore = Math.max(
    0,
    Math.min(
      100,
      revisionMetrics.hinge_clarity * 60 +
        (revisionMetrics.positions_with_hinges > 0 ? 40 : 0)
    )
  );

  return {
    evidence_coverage: {
      score: Math.round(evidenceScore),
      rationale: `Evidence citation rate: ${(evidenceMetrics.evidence_citation_rate * 100).toFixed(1)}%. Decoy citation rate: ${(evidenceMetrics.decoy_citation_rate * 100).toFixed(1)}% (should be 0%).`,
      metrics: evidenceMetrics
    },
    dissent_quality: {
      score: Math.round(dissentScore),
      rationale: `Thesis divergence: ${(dissentMetrics.thesis_divergence_score * 100).toFixed(1)}%. Counterargument strength: ${(dissentMetrics.counterargument_strength * 100).toFixed(1)}%.`,
      metrics: dissentMetrics
    },
    steelman_quality: {
      score: Math.round(steelmanScore),
      rationale: `Vulnerability acknowledgment: ${(dissentMetrics.steelman_quality * 100).toFixed(1)}% of positions acknowledge weaknesses.`,
      metrics: {
        average_position_steelman_score: dissentMetrics.steelman_quality,
        best_supporting_evidence_quality: 0.5, // Placeholder (would need evidence quality assessment)
        vulnerability_acknowledgment: dissentMetrics.steelman_quality
      }
    },
    revision_readiness: {
      score: Math.round(revisionScore),
      rationale: `${revisionMetrics.positions_with_hinges} positions specify what would change their minds. Hinge clarity: ${(revisionMetrics.hinge_clarity * 100).toFixed(1)}%.`,
      metrics: revisionMetrics
    },
    overall: {
      score: 0, // Will be computed
      rationale: "",
      weights: {
        evidence_coverage: 0.3,
        dissent_quality: 0.3,
        steelman_quality: 0.2,
        revision_readiness: 0.2
      }
    }
  };
}
