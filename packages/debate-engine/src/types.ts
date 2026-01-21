/**
 * Type definitions for Debate Engine inputs and outputs.
 */

export type Stance =
  | "PROPONENT"
  | "DEVILS_ADVOCATE"
  | "ALTERNATIVE_FRAMING"
  | "CAUSAL_ANALYST"
  | "METHODOLOGIST"
  | "RISK_ASSESSOR";

export type ClaimStrength = "high" | "medium" | "low";
export type ClaimType = "factual" | "causal" | "normative" | "forecast";
export type SourceType = "paper" | "report" | "dataset" | "book" | "article" | "other";

export interface EvidenceItem {
  evidence_id: string;
  uri: string;
  title?: string | null;
  author?: string | null;
  date?: string | null;
  source_type: SourceType;
  excerpt?: string | null;
  quote_span?: { start?: number; end?: number } | null;
  sha256?: string | null;
  reliability: {
    tier: 1 | 2 | 3 | 4;
    rationale: string;
  };
  relevance: 0 | 1 | 2 | 3;
}

export interface AtomicClaim {
  claim_id: string;
  text: string;
  type: ClaimType;
  strength: ClaimStrength;
  supported_by: string[]; // evidence_id[]
  attacked_by: string[]; // claim_id[]
  assumptions: string[];
  uncertainty_note?: string | null;
}

export interface Position {
  stance_id: string;
  stance: Stance;
  model_ref: {
    provider: string;
    model: string;
    version?: string | null;
  };
  thesis: string;
  steelman: {
    argument_md: string;
    key_claims: AtomicClaim[];
    best_supporting_evidence: string[]; // evidence_id[]
  };
  vulnerabilities: {
    best_counterarguments: string[];
    disconfirming_evidence_needed: string[];
    known_failure_modes: string[];
  };
  evidence: EvidenceItem[];
  confidence: {
    overall: 0 | 1 | 2 | 3 | 4 | 5;
    calibration_note: string;
  };
  safety: {
    policy_flags: string[];
  };
}

export interface Hinge {
  hinge_id: string;
  description: string;
  which_evidence_would_move: string[];
  which_assumptions_drive: string[];
}

export interface Synthesis {
  common_ground: string[];
  cruxes: Hinge[];
  recommended_next_questions: string[];
  decision_surface: {
    if_assumption_A_then: string;
    if_assumption_not_A_then: string;
  };
  minimal_answer: string;
}

export interface GraphNode {
  id: string;
  kind: "claim" | "evidence";
  claim?: AtomicClaim;
  evidence_id?: string;
  stance_id: string;
}

export interface GraphEdge {
  from: string;
  to: string;
  kind: "supports" | "attacks" | "cites";
}

export interface ArgumentGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export type ScoreAxis =
  | "EVIDENCE_DENSITY"
  | "STEELMAN_QUALITY"
  | "ASSUMPTION_CLARITY"
  | "CAUSAL_VALIDITY"
  | "UNCERTAINTY_CALIBRATION"
  | "DISSENT_VALUE"
  | "FAITHFULNESS_TO_SOURCES";

export interface PositionScore {
  stance_id: string;
  axes: Record<ScoreAxis, number>; // 0..100
  notes: Record<ScoreAxis, string>;
  overall: number; // weighted
}

export interface DebateScorecard {
  weights: Record<ScoreAxis, number>;
  position_scores: PositionScore[];
  selected_for_display: string[]; // stance_id[]
}

export interface DebateTrace {
  errors: string[];
  persona_calls: Array<{
    stance: Stance;
    provider: string;
    model: string;
    latency_ms: number;
    repairs: number;
  }>;
  timings_ms: {
    total: number;
  };
  truncation: string[];
  repair_rate?: number; // Average repairs per call
}

export interface DebateInput {
  question_id?: string;
  user_query: string;
  clarifications: {
    jurisdiction?: string | null;
    time_horizon?: string | null;
    audience?: string | null;
    constraints?: string[];
    definitions?: Array<{ term: string; definition: string }>;
    user_stance?: string | null;
    unknowns_acknowledged?: string[];
  };
  debate_config: {
    min_positions: number;
    target_positions: number;
    personas: Stance[];
    rounds: number;
    retrieval?: {
      enabled: boolean;
      k: number;
      domain_allowlist: string[];
    };
    model_pool: Array<{
      provider: string;
      model: string;
      mode: string;
    }>;
    stance_provider_map?: Record<string, {
      provider: string;
      model: string;
    }>; // Optional: map stance IDs to specific provider/model
    time_budget_ms: number;
    model_run_lock?: {
      provider: string;
      model: string;
      temperature?: number;
      schema_mode?: "structured_outputs" | "repair_loop" | "none";
      timestamp: string;
    };
    evidence_strictness?: "log_only" | "warn" | "hard_fail";
    synthesis_style?: "minimal" | "detailed" | "crux_focused";
  };
  evidence_pack: EvidenceItem[]; // Legacy: kept for backward compatibility
  evidence_pack_refs?: Array<{
    evidence_id: string;
    uri: string;
    title?: string | null;
    snippet?: string | null;
    hash_of_content_or_snippet: string;
  }>; // EvidenceRef[] flattened for debate engine
  evidence_pack_full?: import("@trident/evidence-pack").EvidencePack; // Full EvidencePack structure with provenance (preferred for evidence discipline checking)
}

export interface DebateOutput {
  debate_id: string;
  positions: Position[];
  pairwise_comparisons?: unknown[];
  scorecard: DebateScorecard;
  synthesis: Synthesis;
  argument_graph: ArgumentGraph;
  trace: DebateTrace;
  evidence_violations?: Array<{
    type: "missing_citation" | "unknown_evidence_id" | "decoy_citation";
    stance_id: string;
    claim_id: string;
    claim_text: string;
    evidence_id?: string;
    message: string;
  }>;
}

export interface DebateError {
  error: string;
  details: string[];
  failed_positions?: string[];
}
