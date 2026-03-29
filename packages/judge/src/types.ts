/**
 * Type definitions for Judge subsystem.
 *
 * Judge uses minimal local types for debate output (structural compatibility with
 * @trident/debate-engine) to avoid a cyclic dependency: debate-engine -> judge -> debate-engine.
 */

/** Minimal position shape used by judge (compatible with debate-engine Position). */
export interface PositionForJudge {
  stance_id: string;
  stance: string;
  thesis?: string;
  steelman?: {
    key_claims?: Array<{
      claim_id?: string;
      text?: string;
      supported_by?: string[];
      attacked_by?: string[];
      uncertainty_note?: string | null;
    }>;
    best_supporting_evidence?: string[];
  };
  vulnerabilities?: {
    best_counterarguments?: string[];
    disconfirming_evidence_needed?: string[];
    known_failure_modes?: string[];
  };
  confidence?: { overall?: number; calibration_note?: string };
  evidence?: unknown[];
}

/** Minimal debate output shape used by judge (compatible with debate-engine DebateOutput). */
export interface DebateOutputForJudge {
  positions?: PositionForJudge[];
}

export interface ClaimEvidenceDiagnostic {
  claim_id: string;
  evidence_strength_score: number; // 0-100
  grade: "A" | "B" | "C" | "D" | "F";
  dimensions: {
    source_quality: number; // 0-100
    recency_score: number; // 0-100
    corroboration_count: number; // count
    conflict_flags_count: number; // count
    citation_integrity: number; // 0-100
    coverage: number; // 0-100
  };
  supporting_evidence_ids: string[];
  conflicting_evidence_ids: string[];
  missing_evidence_notes: string[];
}

export interface JudgeScores {
  evidence_coverage: {
    score: number; // 0-100
    rationale: string;
    metrics: {
      total_claims: number;
      claims_with_evidence: number;
      claims_with_uncertainty_note: number;
      evidence_citation_rate: number; // 0-1
      decoy_citation_rate: number; // 0-1 (should be 0 for good outputs)
      decoy_citations: string[]; // evidence_ids of decoy items cited
    };
  };
  dissent_quality: {
    score: number; // 0-100
    rationale: string;
    metrics: {
      num_positions: number;
      thesis_divergence_score: number; // 0-1 (higher = more divergent)
      counterargument_strength: number; // 0-1
      steelman_quality: number; // 0-1 (assessed from vulnerabilities section)
    };
  };
  steelman_quality: {
    score: number; // 0-100
    rationale: string;
    metrics: {
      average_position_steelman_score: number; // 0-1
      best_supporting_evidence_quality: number; // 0-1
      vulnerability_acknowledgment: number; // 0-1 (how well positions acknowledge weaknesses)
    };
  };
  revision_readiness: {
    score: number; // 0-100
    rationale: string;
    metrics: {
      positions_with_hinges: number; // positions that specify "what would change my mind"
      hinge_clarity: number; // 0-1 (average clarity of hinges across positions)
      discriminating_evidence_specified: number; // count of specific evidence desiderata
    };
  };
  overall: {
    score: number; // 0-100 (weighted average)
    rationale: string;
    weights: {
      evidence_coverage: number;
      dissent_quality: number;
      steelman_quality: number;
      revision_readiness: number;
    };
  };
}

export interface JudgeResult {
  scores: JudgeScores;
  claim_evidence_diagnostics: ClaimEvidenceDiagnostic[];
  judge_metadata: {
    judge_version: string;
    timestamp: string;
    model_used?: {
      provider: string;
      model: string;
    };
    calibration_anchor?: string; // Reference to calibration anchor used
  };
}

export interface JudgeInput {
  debate_output: unknown; // DebateOutput from debate-engine
  evidence_pack: {
    provided: Array<{
      evidence_id: string;
      provenance: { source: string };
      source_type?: string;
      tier?: number;
      retrieved_at?: string;
    }>;
    retrieved: Array<{
      evidence_id: string;
      provenance: { source: string };
      source_type?: string;
      tier?: number;
      retrieved_at?: string;
    }>;
    decoy: Array<{
      evidence_id: string;
      provenance: { source: string };
      source_type?: string;
      tier?: number;
      retrieved_at?: string;
    }>;
  };
  inquiry: {
    questions: Array<{ q_id: string; text: string }>;
    answers: Array<{ q_id: string; answer: string }>;
  };
}

export interface CalibrationAnchor {
  anchor_id: string;
  description: string;
  expected_scores: Partial<JudgeScores>;
  debate_output: unknown;
  evidence_pack: JudgeInput["evidence_pack"];
  inquiry: JudgeInput["inquiry"];
}
