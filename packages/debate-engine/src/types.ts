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
  revision_note?: string; // Present in revised positions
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
  /** Set by orchestrator: LLM path vs deterministic assembly when model synthesis fails. */
  synthesis_provenance?: "model" | "deterministic_degraded";
}

/**
 * Argument graph node types.
 */
export type GraphNodeKind = "claim" | "evidence" | "counterclaim" | "assumption";

/**
 * Argument graph edge types.
 */
export type GraphEdgeKind = "supports" | "attacks" | "depends_on";

/**
 * Base graph node structure.
 */
export interface GraphNodeBase {
  id: string;
  kind: GraphNodeKind;
  position_id: string; // stance_id of the position this node belongs to
}

/**
 * Claim node: represents a key claim from a position.
 * Must reference evidence_ids[] or have explicit uncertainty marker.
 */
export interface ClaimNode extends GraphNodeBase {
  kind: "claim";
  claim_id: string;
  claim_text: string;
  claim_type: ClaimType;
  claim_strength: ClaimStrength;
  evidence_ids: string[]; // Evidence IDs that support this claim (empty if uncertainty_note present)
  has_uncertainty_marker: boolean; // True if claim has uncertainty_note (alternative to evidence_ids)
  uncertainty_note?: string | null; // Present if has_uncertainty_marker is true
  assumptions: string[]; // Assumption IDs this claim depends on
}

/**
 * Evidence node: represents an evidence item.
 */
export interface EvidenceNode extends GraphNodeBase {
  kind: "evidence";
  evidence_id: string;
  uri: string;
  title?: string | null;
  source_type: SourceType;
}

/**
 * Counterclaim node: represents a counterargument or vulnerability.
 */
export interface CounterclaimNode extends GraphNodeBase {
  kind: "counterclaim";
  counterclaim_id: string;
  counterclaim_text: string;
  targets_claim_id: string; // The claim_id this counterclaim targets
}

/**
 * Assumption node: represents an assumption that claims depend on.
 */
export interface AssumptionNode extends GraphNodeBase {
  kind: "assumption";
  assumption_id: string;
  assumption_text: string;
}

/**
 * Union type for all graph nodes.
 */
export type GraphNode = ClaimNode | EvidenceNode | CounterclaimNode | AssumptionNode;

/**
 * Graph edge connecting nodes.
 */
export interface GraphEdge {
  from: string; // Node ID
  to: string; // Node ID
  kind: GraphEdgeKind;
}

/**
 * Argument graph v1: structured representation of the debate's argument structure.
 * 
 * Nodes represent claims, evidence, counterclaims, and assumptions.
 * Edges represent supports, attacks, and dependencies.
 * 
 * Schema requirements:
 * - Every claim node must reference position_id, claim_id, and evidence_ids[] (or uncertainty marker)
 * - Evidence discipline: all evidence_ids in claim nodes must exist in evidence nodes
 */
export interface ArgumentGraph {
  version: "argument_graph.v1";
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

/** Critique of a position by another stance (multi-round). */
export interface Critique {
  critique_id: string;
  critic_stance_id: string;
  target_stance_id: string;
  summary: string;
  key_criticisms: Array<{
    criticism_id: string;
    claim_id?: string | null;
    text: string;
    type: "missing_evidence" | "logical_gap" | "unstated_assumption" | "counterexample" | "weak_reasoning";
    severity: "high" | "medium" | "low";
    evidence_cited: string[];
    uncertainty_note?: string | null;
  }>;
  suggested_improvements: string[];
  model_ref: { provider: string; model: string; version?: string | null };
}

/** Single round in a multi-round debate (position_generation, critique, or revision). */
export interface DebateRound {
  round_number: number;
  round_type: "position_generation" | "critique" | "revision";
  timestamp?: string;
  model_run_lock?: unknown;
  prompt_version?: string;
  outputs: Array<{
    stance_id: string;
    output_type: string;
    output: unknown;
  }>;
  patches?: unknown[];
  stop_reason?: "no_material_changes" | "convergence_threshold" | "max_rounds" | "max_tokens";
}

/**
 * Machine-readable failure class for position-generation telemetry (logs / metrics / API summaries).
 * See `recordPositionFailure` in position-telemetry.ts.
 */
export type PositionFailureClass =
  | "PROVIDER_HTTP"
  | "PROVIDER_TIMEOUT"
  | "EMPTY_CONTENT"
  | "REFUSAL"
  | "PARSE_NON_JSON"
  | "TRUNCATION"
  | "VALIDATION_FAIL"
  | "REPAIR_EXHAUSTED"
  | "BUDGET_EXHAUSTED"
  | "POSITIONS_INCOMPLETE"
  | "UNKNOWN";

/** One structured row per notable failure (no raw user query or full model output by default). */
export interface PositionFailureEvent {
  stance?: Stance;
  stage: string;
  class: PositionFailureClass;
  message_key: string;
  finish_reason?: string;
  http_status?: number;
  redacted_preview_len?: number;
  at: string; // ISO timestamp
}

export interface DebateTrace {
  errors: string[];
  /** Structured position-stage failures for dashboards (parallel to `errors` strings). */
  position_failures?: PositionFailureEvent[];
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
  truncation: Array<{
    component: string;
    reason: string;
  }>;
  repair_rate?: number; // Average repairs per call
  rounds?: DebateRound[]; // Multi-round debate flow
  genericness?: {
    clarification_questions: {
      total: number;
      generic: number;
      score: number; // 0..1, higher is more generic
    };
    debate_questions: {
      total: number;
      generic: number;
      score: number; // 0..1, higher is more generic
    };
    combined_score: number; // weighted by count
    dynamic_threshold: number;
    gate_mode: "soft_warn";
    gated: boolean;
    actions: string[];
  };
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
  /**
   * Optional inquiry Q&A pairs (from session inquiry gate). Fed into prompts via compactForPrompt
   * when present; complements structured `clarifications` object from the API.
   */
  inquiry_qa?: Array<{ question: string; answer: string }>;
  debate_config: {
    min_positions: number;
    target_positions: number;
    personas: Stance[];
    /**
     * Multi-round orchestration config.
     *
     * Deterministic only in v1: no randomization, no LLM-based stop decisions.
     */
    rounds?: {
      max_rounds?: number;
      stop_condition?: {
        type: "no_material_changes" | "convergence_threshold" | "max_tokens";
        threshold?: number; // convergence_threshold: similarity score (0-1), max_tokens: token count
        similarity_metric?: "jaccard" | "cosine" | "edit_distance";
      };
    };
    /**
     * Back-compat fields (deprecated): prefer rounds.
     * These are still accepted because they may already exist in persisted configs.
     */
    rounds_legacy?: number;
    max_rounds?: number;
    stop_condition?: {
      type: "no_material_changes" | "convergence_threshold" | "max_tokens";
      threshold?: number;
      similarity_metric?: "jaccard" | "cosine" | "edit_distance";
    };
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
    fast_mode?: boolean;
    model_run_lock?: {
      provider: string;
      model: string;
      temperature?: number;
      schema_mode?: "structured_outputs" | "repair_loop" | "none";
      timestamp: string;
    };
    evidence_strictness?: "log_only" | "warn" | "hard_fail";
    synthesis_style?: "minimal" | "detailed" | "crux_focused";
    tournament_method?: "round_robin_small_n" | "swiss" | "single_elim";
    tournament_k?: number; // Number of top positions to select (optional)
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
  tournament?: {
    version: string; // e.g., "tournament.v1"
    method: string; // Tournament method used
    rankings: Array<{
      stance_id: string;
      rank: number;
      wins: number;
      losses: number;
      ties: number;
      win_rate: number;
      total_score: number;
      average_confidence: number;
    }>;
    matches: Array<{
      position_a_id: string;
      position_b_id: string;
      winner: "a" | "b" | "tie";
      round?: number;
      rationale: string;
      confidence: number;
      judge_metadata: {
        method: "llm" | "heuristic";
        timestamp: string;
        calibration?: "calibrated" | "uncalibrated" | "fallback";
        basis?: string[];
        model_used?: {
          provider: string;
          model: string;
        };
      };
    }>;
    metadata: {
      timestamp: string;
      total_matches: number;
      positions_count: number;
      tie_break_order?: string[];
      min_recommended_matches?: number;
      rank_stability?: "stable" | "sensitive";
      diversity_score?: number;
      stance_collapse_risk?: "low" | "medium" | "high";
      robustness_pass?: {
        shuffled_pairings_run?: boolean;
        stable?: boolean;
      };
    };
  };
  decision_support?: {
    version: string;
    computed_at: string;
    options: Array<{
      id: string;
      title: string;
      recommended: boolean;
      expected_upside: {
        text: string;
        score_0_100: number;
      };
      expected_downside: {
        text: string;
        score_0_100: number;
      };
      time_to_impact: "short" | "medium" | "long";
      reversibility: "high" | "medium" | "low";
      cost_level: "low" | "medium" | "high";
      confidence_band: "low" | "mid" | "high";
      confidence_interval: {
        low: number;
        high: number;
      };
      preconditions: string[];
      kill_criteria: string[];
      safe_next_step?: string;
      earliest_disconfirming_signal?: string;
      links: {
        claim_ids: string[];
        crux_ids: string[];
        evidence_ids: string[];
      };
    }>;
  };
  claim_evidence_diagnostics?: Array<{
    claim_id: string;
    evidence_strength_score: number;
    grade: "A" | "B" | "C" | "D" | "F";
    dimensions: {
      source_quality: number;
      recency_score: number;
      corroboration_count: number;
      conflict_flags_count: number;
      citation_integrity: number;
      coverage: number;
    };
    supporting_evidence_ids: string[];
    conflicting_evidence_ids: string[];
    missing_evidence_notes: string[];
  }>;
  simulation_model?: {
    assumptions: Array<{
      id: string;
      label: string;
      description?: string;
      default_state: "on" | "off";
      confidence: number; // 0..1
    }>;
    cruxes: Array<{
      id: string;
      label: string;
      states: string[];
      default_state: string;
    }>;
    dependency_edges: Array<{
      from_type: "assumption" | "crux";
      from_id: string;
      to_type: "claim" | "decision_option" | "ranking";
      to_id: string;
      weight: number; // -1..1
    }>;
    base_outcomes: {
      option_ordering: string[];
      option_confidence: Array<{
        option_id: string;
        confidence: number; // 0..1
      }>;
    };
    delta_projection: Array<{
      toggle_id: string;
      toggle_type: "assumption" | "crux";
      applied_state: string;
      recommendation_rank_changes: Array<{
        option_id: string;
        before_rank: number;
        after_rank: number;
        delta: number;
      }>;
      confidence_changes: Array<{
        option_id: string;
        before: number;
        after: number;
        delta: number;
      }>;
      impacted_claim_ids: string[];
      impacted_option_ids: string[];
      top_impact_drivers: Array<{
        source_id: string;
        target_id: string;
        contribution: number;
      }>;
    }>;
  };
  rounds?: DebateRound[]; // Multi-round debate flow (optional for backwards compatibility)
}

/** Committed decision_support object shape (same as `DebateOutput.decision_support`). */
export type DecisionSupportOutput = NonNullable<DebateOutput["decision_support"]>;

export interface DebateError {
  error: string;
  details: string[];
  failed_positions?: string[];
  /** Present on engine failures so API/UI can expose trace_summary and metrics. */
  trace?: DebateTrace;
  /** Last N classified position failures (no raw model text). */
  trace_summary?: Array<{
    class: PositionFailureClass;
    stage: string;
    stance?: Stance;
    message_key: string;
  }>;
  violations?: Array<{
    type: "missing_citation" | "unknown_evidence_id" | "decoy_citation";
    stance_id: string;
    claim_id: string;
    claim_text: string;
    evidence_id?: string;
    message: string;
  }>;
}
