export type Sha256Digest = `sha256:${string}`;

export type BundleVersion = "rb.v1";
export type ReceiptVersion = "receipt.v1";
export type CommitVersion = "log.v1";
export type ProofVersion = "proof.v1";
export type SthVersion = "sth.v1";

export type Canonicalization = "RFC8785_JCS";
export type HashAlg = "SHA-256";
export type MerkleAlg = "MERKLE_V1";

export interface InclusionProofV1 {
  proof_version: ProofVersion;
  tree_size: number;
  leaf_index: number;
  leaf_hash: Sha256Digest;
  audit_path: Sha256Digest[];
}

export interface SthV1 {
  sth_version: SthVersion;
  tree_size: number;
  timestamp: string; // RFC3339
  root_hash: Sha256Digest;
  pubkey_ed25519: string; // base64url
  signature: string; // base64url
}

export interface CommitmentRecordV1 {
  commit_version: CommitVersion;
  commit_id: string;
  bundle_hash: Sha256Digest;
  merkle_root: Sha256Digest;
  prev_bundle_hash: Sha256Digest | null;
  submitted_at: string; // RFC3339
  dataset_tag: string | null;
  visibility: "public_full" | "public_commit_private_content" | "private";
  publisher: {
    publisher_id: string;
    pubkey_ed25519: string; // base64url
    sig_ed25519: string; // base64url
  };
}

export interface ReceiptV1 {
  receipt_version: ReceiptVersion;
  commit_id: string;
  bundle_hash: Sha256Digest;
  merkle_root: Sha256Digest;
  inclusion_proof: InclusionProofV1;
  sth: SthV1;
  commitment_record: CommitmentRecordV1;
  verifier_hints: {
    canonicalization: Canonicalization;
    hash_alg: HashAlg;
    merkle_alg: MerkleAlg;
    ledger_log_hashing: string;
  };
}

export interface BundleCommitmentV1 {
  bundle_hash: Sha256Digest;
  canonicalization: Canonicalization;
  hash_alg: HashAlg;
  merkle_alg: MerkleAlg;
  merkle_root: Sha256Digest;
  ledger_receipt: {
    commit_id: string;
    inclusion_proof: InclusionProofV1;
    sth: SthV1;
  };
}

export interface ResponseBundleV1 {
  bundle_id: string;
  bundle_version: BundleVersion;
  created_at: string; // RFC3339
  commitment: BundleCommitmentV1;

  // The rest is intentionally permissive for now; we’ll lock down fully once you provide the spec v1.
  query: unknown;
  inquiry: unknown;
  debate: unknown;
  evidence_context: unknown;
  display: unknown;
  privacy: unknown;
  revision: unknown;
  session: unknown;
}


