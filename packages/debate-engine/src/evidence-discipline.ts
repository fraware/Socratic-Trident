/**
 * Evidence discipline checker: enforces that factual/causal claims cite evidence.
 */

import type { Position, EvidenceItem, ArgumentGraph, ClaimNode, EvidenceNode } from "./types.js";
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

/**
 * Check evidence discipline for argument graph.
 * Validates that all evidence_ids referenced in claim nodes exist in evidence nodes.
 * 
 * This is a separate check from position-level evidence discipline because:
 * - The graph may have been constructed from multiple rounds
 * - Graph nodes may reference evidence that was added/removed between rounds
 * - We want to catch graph-specific referential integrity issues
 */
export function checkEvidenceDisciplineForArgumentGraph(
  argumentGraph: ArgumentGraph,
  evidencePack: EvidenceItem[] | EvidenceRef[]
): EvidenceDisciplineResult {
  const errors: EvidenceDisciplineError[] = [];
  const violations: EvidenceViolation[] = [];

  // Build set of valid evidence IDs from evidence pack
  const evidenceIds = new Set<string>();
  const decoyIds = new Set<string>();

  for (const e of evidencePack) {
    const item = e as { evidence_id: string; provenance?: { source?: string } };
    evidenceIds.add(item.evidence_id);
    if (item.provenance?.source === "decoy") {
      decoyIds.add(item.evidence_id);
    }
  }

  // Build set of evidence node IDs from graph
  const evidenceNodeIds = new Set<string>();
  for (const node of argumentGraph.nodes) {
    if (node.kind === "evidence") {
      const evNode = node as EvidenceNode;
      evidenceNodeIds.add(evNode.evidence_id);
    }
  }

  // Check all claim nodes for evidence ID referential integrity
  for (const node of argumentGraph.nodes) {
    if (node.kind === "claim") {
      const claimNode = node as ClaimNode;

      // Check each evidence_id referenced by this claim
      for (const evidenceId of claimNode.evidence_ids) {
        // Check 1: Evidence ID must exist in evidence pack
        if (!evidenceIds.has(evidenceId)) {
          const errorMsg = `Graph claim references unknown evidence_id: ${evidenceId}`;
          errors.push({
            claim_id: claimNode.claim_id,
            claim_text: claimNode.claim_text,
            error: errorMsg
          });
          violations.push({
            type: "unknown_evidence_id",
            stance_id: claimNode.position_id,
            claim_id: claimNode.claim_id,
            claim_text: claimNode.claim_text,
            evidence_id: evidenceId,
            message: errorMsg
          });
        }

        // Check 2: Evidence ID must exist as an evidence node in the graph
        if (!evidenceNodeIds.has(evidenceId)) {
          const errorMsg = `Graph claim references evidence_id ${evidenceId} that is not present as an evidence node in the graph`;
          errors.push({
            claim_id: claimNode.claim_id,
            claim_text: claimNode.claim_text,
            error: errorMsg
          });
          violations.push({
            type: "unknown_evidence_id",
            stance_id: claimNode.position_id,
            claim_id: claimNode.claim_id,
            claim_text: claimNode.claim_text,
            evidence_id: evidenceId,
            message: errorMsg
          });
        }

        // Check 3: Evidence ID must not be decoy
        if (decoyIds.has(evidenceId)) {
          const errorMsg = `Graph claim references decoy evidence_id: ${evidenceId}`;
          errors.push({
            claim_id: claimNode.claim_id,
            claim_text: claimNode.claim_text,
            error: errorMsg
          });
          violations.push({
            type: "decoy_citation",
            stance_id: claimNode.position_id,
            claim_id: claimNode.claim_id,
            claim_text: claimNode.claim_text,
            evidence_id: evidenceId,
            message: errorMsg
          });
        }
      }

      // Check 4: Claim must have either evidence_ids[] or uncertainty marker
      if (claimNode.evidence_ids.length === 0 && !claimNode.has_uncertainty_marker) {
        const errorMsg = `Graph claim has no evidence_ids and no uncertainty marker`;
        errors.push({
          claim_id: claimNode.claim_id,
          claim_text: claimNode.claim_text,
          error: errorMsg
        });
        violations.push({
          type: "missing_citation",
          stance_id: claimNode.position_id,
          claim_id: claimNode.claim_id,
          claim_text: claimNode.claim_text,
          message: errorMsg
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    violations
  };
}
