/**
 * Evidence discipline checker: enforces that factual/causal claims cite evidence.
 */

import type { Position, EvidenceItem } from "./types.js";
import type { EvidenceRef } from "@trident/evidence-pack";

export interface EvidenceDisciplineError {
  claim_id: string;
  claim_text: string;
  error: string;
}

export interface EvidenceDisciplineResult {
  valid: boolean;
  errors: EvidenceDisciplineError[];
}

/**
 * Check evidence discipline for a position.
 * Rules:
 * - Any medium/high factual or causal claim must either:
 *   a) Cite evidence IDs in supported_by, OR
 *   b) Include a non-empty uncertainty_note
 * - Forbid unknown evidence IDs (must be in evidence pack)
 */
export function checkEvidenceDiscipline(
  position: Position,
  evidencePack: EvidenceItem[] | EvidenceRef[]
): EvidenceDisciplineResult {
  const errors: EvidenceDisciplineError[] = [];
  // Handle both EvidenceItem[] (legacy) and EvidenceRef[] (new)
  // Both types have evidence_id property
  const evidenceIds = new Set<string>();
  for (const e of evidencePack) {
    const item = e as { evidence_id: string };
    evidenceIds.add(item.evidence_id);
  }

  for (const claim of position.steelman.key_claims) {
    // Check if claim is factual or causal with medium/high strength
    const isFactualOrCausal = claim.type === "factual" || claim.type === "causal";
    const isMediumOrHigh = claim.strength === "medium" || claim.strength === "high";

    if (isFactualOrCausal && isMediumOrHigh) {
      // Must have evidence citations OR uncertainty note
      const hasEvidence = claim.supported_by.length > 0;
      const hasUncertaintyNote = claim.uncertainty_note && claim.uncertainty_note.trim().length > 0;

      if (!hasEvidence && !hasUncertaintyNote) {
        errors.push({
          claim_id: claim.claim_id,
          claim_text: claim.text,
          error: `Medium/high ${claim.type} claim must cite evidence or include uncertainty_note`
        });
      }
    }

    // Check that all cited evidence IDs exist in the evidence pack
    for (const evidenceId of claim.supported_by) {
      if (!evidenceIds.has(evidenceId)) {
        errors.push({
          claim_id: claim.claim_id,
          claim_text: claim.text,
          error: `Unknown evidence_id: ${evidenceId} (not in evidence pack)`
        });
      }
    }
  }

  // Check best_supporting_evidence references
  for (const evidenceId of position.steelman.best_supporting_evidence) {
    if (!evidenceIds.has(evidenceId)) {
      errors.push({
        claim_id: "best_supporting_evidence",
        claim_text: `Evidence reference: ${evidenceId}`,
        error: `Unknown evidence_id: ${evidenceId} (not in evidence pack)`
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Check evidence discipline for multiple positions.
 */
export function checkEvidenceDisciplineForPositions(
  positions: Position[],
  evidencePack: EvidenceItem[] | EvidenceRef[]
): EvidenceDisciplineResult {
  const allErrors: EvidenceDisciplineError[] = [];

  for (const position of positions) {
    const result = checkEvidenceDiscipline(position, evidencePack);
    allErrors.push(...result.errors);
  }

  return {
    valid: allErrors.length === 0,
    errors: allErrors
  };
}
