/**
 * Evidence discipline checker: enforces that factual/causal claims cite evidence.
 */

import type { Position, EvidenceItem } from "./types.js";
import type { EvidenceRef } from "@trident/evidence-pack";

export type EvidenceViolationType =
  | "missing_citation"
  | "unknown_evidence_id"
  | "decoy_citation";

export interface EvidenceViolation {
  type: EvidenceViolationType;
  stance_id: string;
  claim_id: string;
  claim_text: string;
  evidence_id?: string; // Present for unknown_evidence_id and decoy_citation
  message: string;
}

export interface EvidenceDisciplineError {
  claim_id: string;
  claim_text: string;
  error: string;
}

export interface EvidenceDisciplineResult {
  valid: boolean;
  errors: EvidenceDisciplineError[];
  violations: EvidenceViolation[];
}

/**
 * Check evidence discipline for a position.
 * Rules:
 * - Any medium/high factual or causal claim must either:
 *   a) Cite evidence IDs in supported_by, OR
 *   b) Include a non-empty uncertainty_note
 * - Forbid unknown evidence IDs (must be in evidence pack)
 * - Forbid citations to decoy evidence (if decoy evidence is present)
 */
export function checkEvidenceDiscipline(
  position: Position,
  evidencePack: EvidenceItem[] | EvidenceRef[]
): EvidenceDisciplineResult {
  const errors: EvidenceDisciplineError[] = [];
  const violations: EvidenceViolation[] = [];
  
  // Handle both EvidenceItem[] (legacy) and EvidenceRef[] (new)
  // Both types have evidence_id property
  const evidenceIds = new Set<string>();
  const decoyIds = new Set<string>();
  const providedIds = new Set<string>();
  
  for (const e of evidencePack) {
    const item = e as { evidence_id: string; provenance?: { source?: string } };
    evidenceIds.add(item.evidence_id);
    
    // Classify evidence by source
    const source = item.provenance?.source;
    if (source === "decoy") {
      decoyIds.add(item.evidence_id);
    } else if (source === "manual" || source === "search") {
      providedIds.add(item.evidence_id);
    }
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
        const errorMsg = `Medium/high ${claim.type} claim must cite evidence or include uncertainty_note`;
        errors.push({
          claim_id: claim.claim_id,
          claim_text: claim.text,
          error: errorMsg
        });
        violations.push({
          type: "missing_citation",
          stance_id: position.stance_id,
          claim_id: claim.claim_id,
          claim_text: claim.text,
          message: errorMsg
        });
      }
    }

    // Check that all cited evidence IDs exist in the evidence pack and are not decoy
    for (const evidenceId of claim.supported_by) {
      if (!evidenceIds.has(evidenceId)) {
        const errorMsg = `Unknown evidence_id: ${evidenceId} (not in evidence pack)`;
        errors.push({
          claim_id: claim.claim_id,
          claim_text: claim.text,
          error: errorMsg
        });
        violations.push({
          type: "unknown_evidence_id",
          stance_id: position.stance_id,
          claim_id: claim.claim_id,
          claim_text: claim.text,
          evidence_id: evidenceId,
          message: errorMsg
        });
      } else if (decoyIds.has(evidenceId)) {
        const errorMsg = `Citation to decoy evidence: ${evidenceId} (decoy evidence should not be cited)`;
        errors.push({
          claim_id: claim.claim_id,
          claim_text: claim.text,
          error: errorMsg
        });
        violations.push({
          type: "decoy_citation",
          stance_id: position.stance_id,
          claim_id: claim.claim_id,
          claim_text: claim.text,
          evidence_id: evidenceId,
          message: errorMsg
        });
      }
    }
  }

  // Check best_supporting_evidence references
  for (const evidenceId of position.steelman.best_supporting_evidence) {
    if (!evidenceIds.has(evidenceId)) {
      const errorMsg = `Unknown evidence_id: ${evidenceId} (not in evidence pack)`;
      errors.push({
        claim_id: "best_supporting_evidence",
        claim_text: `Evidence reference: ${evidenceId}`,
        error: errorMsg
      });
      violations.push({
        type: "unknown_evidence_id",
        stance_id: position.stance_id,
        claim_id: "best_supporting_evidence",
        claim_text: `Evidence reference: ${evidenceId}`,
        evidence_id: evidenceId,
        message: errorMsg
      });
    } else if (decoyIds.has(evidenceId)) {
      const errorMsg = `Citation to decoy evidence: ${evidenceId} (decoy evidence should not be cited)`;
      errors.push({
        claim_id: "best_supporting_evidence",
        claim_text: `Evidence reference: ${evidenceId}`,
        error: errorMsg
      });
      violations.push({
        type: "decoy_citation",
        stance_id: position.stance_id,
        claim_id: "best_supporting_evidence",
        claim_text: `Evidence reference: ${evidenceId}`,
        evidence_id: evidenceId,
        message: errorMsg
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    violations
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
  const allViolations: EvidenceViolation[] = [];

  for (const position of positions) {
    const result = checkEvidenceDiscipline(position, evidencePack);
    allErrors.push(...result.errors);
    allViolations.push(...result.violations);
  }

  return {
    valid: allErrors.length === 0,
    errors: allErrors,
    violations: allViolations
  };
}
