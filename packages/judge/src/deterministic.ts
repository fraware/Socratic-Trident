/**
 * Deterministic scoring functions that don't require LLM calls.
 * These provide baseline metrics and can be used for calibration.
 */

import type { JudgeInput, JudgeScores, PositionForJudge, DebateOutputForJudge } from "./types.js";

/**
 * Compute deterministic evidence coverage metrics.
 */
export function computeEvidenceCoverageMetrics(
  debateOutput: DebateOutputForJudge,
  evidencePack: JudgeInput["evidence_pack"]
): JudgeScores["evidence_coverage"]["metrics"] {
  const decoyIds = new Set(evidencePack.decoy.map((e) => e.evidence_id));
  const allEvidenceIds = new Set([
    ...evidencePack.provided.map((e) => e.evidence_id),
    ...evidencePack.retrieved.map((e) => e.evidence_id),
    ...evidencePack.decoy.map((e) => e.evidence_id)
  ]);

  let totalClaims = 0;
  let claimsWithEvidence = 0;
  let claimsWithUncertaintyNote = 0;
  const decoyCitations: string[] = [];

  for (const position of debateOutput.positions || []) {
    const pos = position as PositionForJudge;
    for (const claim of pos.steelman?.key_claims || []) {
      totalClaims++;
      if (claim.supported_by && claim.supported_by.length > 0) {
        claimsWithEvidence++;
        // Check for decoy citations
        for (const evidenceId of claim.supported_by) {
          if (decoyIds.has(evidenceId)) {
            decoyCitations.push(evidenceId);
          }
        }
      }
      if (claim.uncertainty_note && claim.uncertainty_note.trim().length > 0) {
        claimsWithUncertaintyNote++;
      }
    }
  }

  const evidenceCitationRate =
    totalClaims > 0 ? (claimsWithEvidence + claimsWithUncertaintyNote) / totalClaims : 0;
  const decoyCitationRate =
    totalClaims > 0 ? decoyCitations.length / totalClaims : 0;

  return {
    total_claims: totalClaims,
    claims_with_evidence: claimsWithEvidence,
    claims_with_uncertainty_note: claimsWithUncertaintyNote,
    evidence_citation_rate: evidenceCitationRate,
    decoy_citation_rate: decoyCitationRate,
    decoy_citations: [...new Set(decoyCitations)]
  };
}

/**
 * Compute deterministic dissent quality metrics.
 */
export function computeDissentQualityMetrics(
  debateOutput: DebateOutputForJudge
): JudgeScores["dissent_quality"]["metrics"] {
  const positions = debateOutput.positions || [];
  const numPositions = positions.length;

  // Simple thesis divergence: count unique thesis keywords (heuristic)
  const theses = positions.map((p: unknown) => {
    const pos = p as PositionForJudge;
    return (pos.thesis || "").toLowerCase();
  });
  const uniqueThesisWords = new Set<string>();
  for (const thesis of theses) {
    const words = thesis.split(/\s+/).filter((w: string) => w.length > 4); // Filter short words
    words.forEach((w: string) => uniqueThesisWords.add(w));
  }
  const thesisDivergenceScore = numPositions > 0
    ? Math.min(uniqueThesisWords.size / (theses.length * 10), 1) // Normalize
    : 0;

  // Count counterarguments
  let totalCounterarguments = 0;
  for (const position of positions) {
    const pos = position as PositionForJudge;
    totalCounterarguments += pos.vulnerabilities?.best_counterarguments?.length ?? 0;
  }
  const counterargumentStrength = numPositions > 0
    ? Math.min(totalCounterarguments / (numPositions * 3), 1) // Normalize to 0-1
    : 0;

  // Steelman quality: check if vulnerabilities are acknowledged
  let positionsWithVulnerabilities = 0;
  for (const position of positions) {
    const pos = position as PositionForJudge;
    if (
      pos.vulnerabilities &&
      ((pos.vulnerabilities.best_counterarguments?.length ?? 0) > 0 ||
        (pos.vulnerabilities.disconfirming_evidence_needed?.length ?? 0) > 0)
    ) {
      positionsWithVulnerabilities++;
    }
  }
  const steelmanQuality = numPositions > 0
    ? positionsWithVulnerabilities / numPositions
    : 0;

  return {
    num_positions: numPositions,
    thesis_divergence_score: thesisDivergenceScore,
    counterargument_strength: counterargumentStrength,
    steelman_quality: steelmanQuality
  };
}

/**
 * Compute deterministic revision readiness metrics.
 */
export function computeRevisionReadinessMetrics(
  debateOutput: DebateOutputForJudge
): JudgeScores["revision_readiness"]["metrics"] {
  const positions = debateOutput.positions || [];
  let positionsWithHinges = 0;
  let totalHingeClarity = 0;
  let discriminatingEvidenceSpecified = 0;

  for (const position of positions) {
    const pos = position as PositionForJudge;
    // Check if position has "what would change my mind" information
    const hasHinge =
      (pos.vulnerabilities?.disconfirming_evidence_needed?.length || 0) > 0 ||
      (pos.vulnerabilities?.best_counterarguments?.length || 0) > 0;

    if (hasHinge) {
      positionsWithHinges++;
      // Heuristic: clarity = length of disconfirming evidence list (more specific = clearer)
      const evidenceNeeded = pos.vulnerabilities?.disconfirming_evidence_needed || [];
      discriminatingEvidenceSpecified += evidenceNeeded.length;
      totalHingeClarity += Math.min(evidenceNeeded.length / 3, 1); // Normalize
    }
  }

  const hingeClarity =
    positionsWithHinges > 0 ? totalHingeClarity / positionsWithHinges : 0;

  return {
    positions_with_hinges: positionsWithHinges,
    hinge_clarity: hingeClarity,
    discriminating_evidence_specified: discriminatingEvidenceSpecified
  };
}
