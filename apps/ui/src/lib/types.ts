/**
 * Socratic Trident API Types
 * Core type definitions for the truth-seeking assistant
 */

// ============================================
// API Response Types
// ============================================

// Shape A (basic): { q_id, question }
// Shape B (extended): { q_id, question, rationale, answer_type, allowed_values? }
export interface InquiryQuestion {
  id?: string;
  q_id?: string; // Some backends use q_id instead of id
  prompt?: string;
  question?: string; // Alternative to prompt
  rationale?: string;
  required?: boolean;
  answer_type?: "text" | "select" | "textarea";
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
    text: string;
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
  };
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

// ============================================
// UI State Types
// ============================================

export type LoadingState = "idle" | "loading" | "success" | "error";

export interface InquiryFormState {
  answers: Record<string, string>;
  skipReasons: Record<string, string>;
}
