/**
 * Socratic Trident API Types
 * Core type definitions for the truth-seeking assistant
 */

// ============================================
// API Response Types
// ============================================

export type InquiryAnswerType =
  | "text"
  | "textarea"
  | "select"
  | "choice"
  | "multi_choice"
  | "number"
  | "date"
  | "likert_5"
  | "choice_with_detail";

// Shape A (basic): { q_id, question }
// Shape B (extended): API often sends { q_id, text, rationale, answer_type, allowed_values? }
export interface InquiryQuestion {
  id?: string;
  q_id?: string; // Some backends use q_id instead of id
  prompt?: string;
  question?: string;
  text?: string;
  category?: string;
  rationale?: string;
  required?: boolean;
  answer_type?: InquiryAnswerType | string;
  allowed_values?: string[];
  [key: string]: unknown;
}

export interface Source {
  uri: string;
  sha256?: string;
  title?: string;
  media_type?: string;
  [key: string]: unknown;
}

// Evidence item in evidence pack
export interface EvidenceItem {
  id: string;
  title?: string;
  url?: string;
  snippet?: string;
  source?: string;
  retrieved_at?: string;
  [key: string]: unknown;
}

// Claim with citation support
export interface Claim {
  text: string;
  supported_by?: string[]; // Evidence IDs
  uncertainty_note?: string;
  [key: string]: unknown;
}

// Position in debate output
export type Stance = "PROPONENT" | "DEVILS_ADVOCATE" | "pro" | "con" | "alt" | string;

export interface Position {
  stance: Stance;
  title?: string;
  /** One-line or short thesis; may be lifted from bundle `thesis` during normalization. */
  thesis?: string;
  argument?: string;
  key_claims?: Claim[];
  claims?: Claim[]; // Alternative field name
  vulnerabilities?: string[];
  what_would_change_mind?: string[];
  sources?: Source[];
  uncertainty_note?: string;
  [key: string]: unknown;
}

// Synthesis structure
export interface Synthesis {
  common_ground?: string[];
  cruxes?: Array<string | {
    crux_id?: string;
    hinge_id?: string;
    /** Canonical debate-engine field for the crux statement */
    description?: string;
    text?: string;
    discriminating_evidence_needed?: string[];
    evidence_ids?: string[];
    positions_disagreeing?: string[];
    why_it_matters?: string;
  }>;
  minimal_answer?: string;
  next_questions?: string[];
  recommended_next_questions?: string[];
  summary?: string;
  decision_surface?: {
    if_assumption_A_then?: string;
    if_assumption_not_A_then?: string;
  };
  /** Present when API/orchestrator marks LLM vs deterministic degraded synthesis */
  synthesis_provenance?: "model" | "deterministic_degraded";
  meta?: Record<string, unknown>;
  [key: string]: unknown;
}

// Argument graph types (v1)
export type GraphNodeKind = "claim" | "evidence" | "counterclaim" | "assumption";
export type GraphEdgeKind = "supports" | "attacks" | "depends_on";

export interface GraphNodeBase {
  id: string;
  kind: GraphNodeKind;
  position_id: string;
}

export interface ClaimNode extends GraphNodeBase {
  kind: "claim";
  claim_id: string;
  claim_text: string;
  claim_type: string;
  claim_strength: string;
  evidence_ids: string[];
  has_uncertainty_marker: boolean;
  uncertainty_note?: string | null;
  assumptions: string[];
}

export interface EvidenceNode extends GraphNodeBase {
  kind: "evidence";
  evidence_id: string;
  uri: string;
  title?: string | null;
  source_type: string;
}

export interface CounterclaimNode extends GraphNodeBase {
  kind: "counterclaim";
  counterclaim_id: string;
  counterclaim_text: string;
  targets_claim_id: string;
}

export interface AssumptionNode extends GraphNodeBase {
  kind: "assumption";
  assumption_id: string;
  assumption_text: string;
}

export type GraphNode = ClaimNode | EvidenceNode | CounterclaimNode | AssumptionNode;

export interface GraphEdge {
  from: string;
  to: string;
  kind: GraphEdgeKind;
}

export interface ArgumentGraph {
  version: "argument_graph.v1";
  nodes: GraphNode[];
  edges: GraphEdge[];
}

// Tournament result types
export interface TournamentRanking {
  stance_id: string;
  rank: number;
  wins: number;
  losses: number;
  ties: number;
  win_rate: number;
  total_score: number;
  average_confidence: number;
  confidence_interval: {
    low: number;
    high: number;
  };
  stability: "high" | "medium" | "low";
  sub_scores: {
    coherence: number;
    evidence_grounding: number;
    counterargument_handling: number;
    epistemic_humility: number;
    quality: number;
  };
  evidence_warnings: string[];
}

export interface TournamentMatch {
  position_a_id: string;
  position_b_id: string;
  winner: "a" | "b" | "tie";
  rationale: string;
  confidence: number;
  judge_metadata: {
    method: "llm" | "heuristic";
    timestamp: string;
    round: number;
    calibration: "calibrated" | "uncalibrated" | "fallback";
    basis: string[];
    model_used?: {
      provider: string;
      model: string;
    };
  };
}

export interface TournamentResult {
  version: string;
  method: string;
  rankings: TournamentRanking[];
  matches: TournamentMatch[];
  metadata: {
    timestamp: string;
    total_matches: number;
    positions_count: number;
    tie_break_order: string[];
    min_recommended_matches: number;
    rank_stability: "stable" | "sensitive";
    diversity_score: number;
    stance_collapse_risk: "low" | "medium" | "high";
    evidence_strictness_warnings?: string[];
    robustness_pass: {
      shuffled_pairings_run: boolean;
      stable: boolean;
    };
  };
}

export interface DecisionSupportOption {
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
}

export interface DecisionSupport {
  version: string;
  computed_at: string;
  options: DecisionSupportOption[];
}

export interface ClaimEvidenceDiagnostic {
  claim_id: string;
  /** Populated in the UI from the argument graph when available. */
  position_id?: string;
  stance_label?: string;
  /** Claim sentence from the argument graph when available. */
  claim_text?: string;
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
}

export interface ScenarioSimulationModel {
  assumptions: Array<{
    id: string;
    label: string;
    /** Full assumption text when label is truncated for toggles. */
    description?: string;
    default_state: "on" | "off";
    confidence: number;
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
    weight: number;
  }>;
  base_outcomes: {
    option_ordering: string[];
    option_confidence: Array<{
      option_id: string;
      confidence: number;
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
}

// Multi-round debate types
export interface DebateRoundOutput {
  stance_id: string;
  output_type: "position" | "critique" | "revision";
  output: unknown;
}

export interface JsonPatchOperation {
  op: "add" | "remove" | "replace" | "move" | "copy" | "test";
  path: string;
  value?: unknown;
  from?: string;
}

export interface DebateRound {
  round_number: number;
  round_type: "position_generation" | "critique" | "revision";
  timestamp: string;
  model_run_lock: {
    provider: string;
    model: string;
    temperature?: number;
    schema_mode?: "structured_outputs" | "repair_loop";
    timestamp: string;
  };
  prompt_version: string;
  outputs: DebateRoundOutput[];
  patches?: JsonPatchOperation[];
  stop_reason?: "max_rounds" | "no_material_changes" | "convergence_threshold" | "max_tokens" | "manual";
}

// Debate output structure
export interface DebateOutput {
  positions: Position[];
  synthesis?: Synthesis;
  argument_graph?: ArgumentGraph;
  tournament?: TournamentResult;
  decision_support?: DecisionSupport;
  claim_evidence_diagnostics?: ClaimEvidenceDiagnostic[];
  simulation_model?: ScenarioSimulationModel;
  rounds?: DebateRound[];
  [key: string]: unknown;
}

// Evidence context with pack
export interface EvidenceContext {
  pack: Record<string, EvidenceItem>;
  [key: string]: unknown;
}

// Display warnings from warn mode
export interface DisplayWarning {
  type?: string;
  message: string;
  claim_text?: string;
  evidence_id?: string;
  [key: string]: unknown;
}

export interface BundleDisplay {
  warnings?: DisplayWarning[];
  /** When true, UI may show an explicit empty state if tournament output is missing. */
  expected_tournament?: boolean;
  /** When true, UI may fail-closed if decision support is missing. */
  expected_decision_support?: boolean;
  /** When true, UI may fail-closed if claim evidence diagnostics are missing. */
  expected_claim_evidence_diagnostics?: boolean;
  /** When true, UI may fail-closed if scenario simulator payload is missing. */
  expected_scenario_simulator?: boolean;
  /** When true, UI may show an explicit empty state if multi-round data is missing. */
  expected_multi_round?: boolean;
  [key: string]: unknown;
}

// RFC6902 JSON Patch operation
export interface JsonPatchOperation {
  op: "add" | "remove" | "replace" | "move" | "copy" | "test";
  path: string;
  value?: unknown;
  from?: string; // for move/copy operations
}

// Bundle revision lineage
export interface BundleRevision {
  parent_bundle_hash?: string;
  json_patch_rfc6902?: JsonPatchOperation[];
  description?: string;
  revised_at?: string;
  [key: string]: unknown;
}

// Full response bundle structure
export interface ResponseBundle {
  session_id: string;
  created_at?: string;
  commitment?: BundleCommitment;
  revision?: BundleRevision;
  debate?: {
    debate_output?: DebateOutput;
    [key: string]: unknown;
  };
  evidence_context?: EvidenceContext;
  display?: BundleDisplay;
  // Legacy flat structure support
  positions?: Position[];
  synthesis?: Synthesis | unknown;
  provenance?: unknown;
  [key: string]: unknown;
}

export interface SignedTreeHead {
  tree_size?: number;
  timestamp?: number;
  root_hash?: string;
  sha256_root_hash?: string; // Alternative field name
  signature?: string;
  log_id?: string;
  [key: string]: unknown;
}

export interface InclusionProof {
  leaf_index?: number;
  hashes?: string[];
  tree_size?: number;
  [key: string]: unknown;
}

export interface BundleCommitment {
  bundle_hash?: string;
  merkle_root?: string;
  algorithm?: string;
  [key: string]: unknown;
}

export interface CommitReceipt {
  commit_id: string;
  leaf_hash?: string;
  bundle_hash?: string;
  merkle_root?: string;
  sth?: SignedTreeHead;
  inclusion_proof?: InclusionProof | string[];
  signature?: string;
  timestamp?: string;
  [key: string]: unknown;
}

// ============================================
// API Request/Response Types
// ============================================

export interface CreateSessionRequest {
  query: string;
}

export interface CreateSessionResponse {
  session_id: string;
  created_at: string;
}

/** GET /v1/sessions/:id — fields used by inquiry UI */
export interface SessionResponse {
  session_id: string;
  created_at: string;
  query?: { user_query?: string; context?: unknown };
  inquiry?: {
    questions?: unknown[];
    answers?: unknown[];
    gate?: { passed: boolean; required: boolean; failure_reason?: string | null };
  };
  has_bundle?: boolean;
  has_receipt?: boolean;
}

export interface InquiryQuestionsResponse {
  questions: InquiryQuestion[];
}

export interface InquiryAnswer {
  q_id: string;
  answer: string;
}

export interface SubmitAnswersRequest {
  answers: InquiryAnswer[];
}

export interface DebateRunResponse {
  bundle: ResponseBundle;
  receipt: CommitReceipt;
}

export type DebateRunState = "idle" | "running" | "completed" | "failed";
export type DebateRunStageState = "pending" | "running" | "completed" | "failed";

export interface DebateRunStageStatus {
  id: "debate_generate" | "bundle_assemble" | "ledger_submit" | "persist_session";
  label: string;
  state: DebateRunStageState;
  started_at: string | null;
  completed_at: string | null;
  duration_ms: number | null;
  error_message: string | null;
}

export interface DebateRunStatusResponse {
  session_id: string;
  request_id: string | null;
  state: DebateRunState;
  started_at: string | null;
  updated_at: string | null;
  completed_at: string | null;
  total_duration_ms: number | null;
  error_message: string | null;
  has_bundle: boolean;
  current_stage: DebateRunStageStatus | null;
  stages: DebateRunStageStatus[];
}

/** GET /v1/sessions/:id/bundle/by-hash?hash=... */
export interface SessionBundleByHashResponse {
  bundle: ResponseBundle;
}

export interface TransparencyRecordListItem {
  commit_id: string;
  debate_id?: string;
  bundle_hash: string;
  merkle_root: string;
  commit_version: string;
  submitted_at: string;
  visibility: string;
  publisher_id: string;
  request_id?: string | null;
  ingestion_source?: string | null;
  leaf_index: number;
}

export interface TrustPolicy {
  max_sth_age_minutes: number;
  max_gap_hours: number;
  spike_threshold_per_hour: number;
}

export interface TrustStatus {
  level: "green" | "yellow" | "red";
  reasons: string[];
  policy: TrustPolicy;
}

export interface TransparencyRecordsResponse {
  items: TransparencyRecordListItem[];
  page: {
    next_cursor: string | null;
    has_more: boolean;
    limit: number;
  };
  latest_sth: {
    pubkey_ed25519: string;
    root_hash: string;
    signature: string;
    sth_version: string;
    timestamp: string;
    tree_size: number;
  } | null;
  trust_status?: TrustStatus;
}

export interface GroupedTransparencyRecordItem {
  debate_id: string;
  commit_id: string;
  latest_submitted_at: string;
  latest_leaf_index: number;
  latest_bundle_hash: string;
  count: number;
}

export interface GroupedTransparencyRecordsResponse {
  items: GroupedTransparencyRecordItem[];
}

export interface TransparencyAnomaliesResponse {
  policy: TrustPolicy;
  duplicate_commit_ids: Array<{ commit_id: string; bundle_hashes: string[] }>;
  suspicious_spikes: Array<{ hour: string; count: number }>;
  inactivity_gaps: Array<{ from: string; to: string; gap_hours: number }>;
  orphaned_patterns: Array<{ leaf_index: number; reason: string }>;
}

export interface SthHistoryResponse {
  items: Array<{
    tree_size: number;
    sth: {
      timestamp: string;
      root_hash: string;
      tree_size: number;
      signature: string;
      pubkey_ed25519: string;
      sth_version: string;
    };
  }>;
}

export interface IndexedCommitmentRecord {
  commitment_record: CommitReceipt["commitment_record"];
  leaf_index: number;
}

export interface RecordByBundleHashResponse {
  items: IndexedCommitmentRecord[];
}

export interface InclusionProofResponse {
  commitment_record: CommitReceipt["commitment_record"];
  inclusion_proof: CommitReceipt["inclusion_proof"];
  sth: CommitReceipt["sth"];
}

export interface ConsistencyProofResponse {
  proof_version: string;
  from_tree_size: number;
  to_tree_size: number;
  path: string[];
}

export interface EvidenceViolation {
  type?: string;
  message?: string;
  source_uri?: string;
  [key: string]: unknown;
}

export interface EvidenceStrictFailResponse {
  code: "EVIDENCE_STRICT_FAIL";
  violations: EvidenceViolation[];
}

/** Row from debate-engine trace_summary (HTTP 424 insufficient positions). */
export interface InsufficientPositionsTraceSummaryRow {
  class: string;
  stage: string;
  stance?: string;
  message_key: string;
}

export interface InsufficientPositionsResponse {
  code: "INSUFFICIENT_POSITIONS";
  message: string;
  details: string[];
  failed_positions: string[];
  trace_summary: InsufficientPositionsTraceSummaryRow[];
  requestId?: string | null;
}

// ============================================
// Error Types
// ============================================

export interface ApiError {
  message: string;
  status: number;
  code?: string;
  details?: unknown;
  requestId?: string | null;
}

export function isApiError(error: unknown): error is ApiError {
  return (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    "status" in error
  );
}

export function isEvidenceStrictFail(
  response: unknown
): response is EvidenceStrictFailResponse {
  return (
    typeof response === "object" &&
    response !== null &&
    "code" in response &&
    (response as { code: string }).code === "EVIDENCE_STRICT_FAIL"
  );
}

export function isInsufficientPositions(
  response: unknown
): response is InsufficientPositionsResponse {
  return (
    typeof response === "object" &&
    response !== null &&
    "code" in response &&
    (response as { code: string }).code === "INSUFFICIENT_POSITIONS"
  );
}

// ============================================
// UI State Types
// ============================================

export type LoadingState = "idle" | "loading" | "success" | "error";

export interface InquiryFormState {
  answers: Record<string, string>;
  skipReasons: Record<string, string>;
}
