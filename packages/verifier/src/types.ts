/**
 * Type definitions for bundle, receipt, and related structures.
 */

export interface Bundle {
  bundle_id?: string;
  bundle_version: string;
  commitment?: {
    bundle_hash: string;
    merkle_root: string;
    ledger_receipt?: LedgerReceipt;
  };
  query?: unknown;
  inquiry?: {
    questions?: unknown;
    answers?: unknown;
  };
  debate?: {
    debate_config?: unknown;
    debate_output?: unknown;
  };
  evidence_context?: {
    pack?: unknown;
  };
  display?: {
    what_user_saw?: unknown;
  };
  revision?: unknown;
  privacy?: {
    redaction_manifest?: unknown;
  };
  [key: string]: unknown;
}

export interface Receipt {
  receipt_version: string;
  bundle_hash: string;
  commit_id: string;
  commitment_record: CommitmentRecord;
  inclusion_proof: InclusionProof;
  merkle_root: string;
  sth: SignedTreeHead;
  verifier_hints?: {
    canonicalization?: string;
    hash_alg?: string;
    ledger_log_hashing?: string;
    merkle_alg?: string;
  };
}

export interface CommitmentRecord {
  bundle_hash: string;
  commit_id: string;
  debate_id?: string;
  commit_version: string;
  dataset_tag: string | null;
  merkle_root: string;
  prev_bundle_hash: string | null;
  request_id?: string;
  ingestion_source?: string;
  publisher: {
    pubkey_ed25519: string;
    publisher_id: string;
    sig_ed25519: string;
  };
  submitted_at: string;
  visibility: string;
}

export interface InclusionProof {
  audit_path: string[];
  leaf_hash: string;
  leaf_index: number;
  proof_version: string;
  tree_size: number;
}

export interface SignedTreeHead {
  pubkey_ed25519: string;
  root_hash: string;
  signature: string;
  sth_version: string;
  timestamp: string;
  tree_size: number;
}

export interface LedgerReceipt {
  commit_id: string;
  inclusion_proof: InclusionProof;
  sth: SignedTreeHead;
}

export interface DisclosedLeaves {
  disclosed_leaves_version: string;
  bundle_merkle_root: string;
  leaves: Array<{
    path: string;
    canonical: string;
    leaf_hash: string;
    leaf_index: number;
    audit_path: string[];
  }>;
}

export interface VerificationResult {
  ok: boolean;
  errors: string[];
}

