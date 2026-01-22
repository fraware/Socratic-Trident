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
  cruxes?: string[];
  minimal_answer?: string;
  next_questions?: string[];
  summary?: string;
  [key: string]: unknown;
}

// Debate output structure
export interface DebateOutput {
  positions: Position[];
  synthesis?: Synthesis;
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
