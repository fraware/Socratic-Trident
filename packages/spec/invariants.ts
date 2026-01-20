/**
 * Code-level representation of the core rb.v1 / ledger invariants.
 * These are treated as normative constants and must remain in sync with invariants.md.
 */

/**
 * Committed leaf paths in explicit canonical order (as defined by conformance vectors).
 * This order is IMMUTABLE and MUST be preserved - do not sort or reorder.
 * The order matches conformance vector 0001 exactly:
 * /debate/debate_config, /debate/debate_output, /display/what_user_saw,
 * /evidence_context/pack, /inquiry/answers, /inquiry/questions, /privacy/redaction_manifest,
 * /query, /revision
 *
 * This order is used for Merkle tree construction and must match the order
 * in conformance_vector_tv_rb_v1_minimal_0001.json exactly.
 */
export const COMMITTED_LEAF_PATHS_ORDERED: readonly string[] = [
  "/debate/debate_config",
  "/debate/debate_output",
  "/display/what_user_saw",
  "/evidence_context/pack",
  "/inquiry/answers",
  "/inquiry/questions",
  "/privacy/redaction_manifest",
  "/query",
  "/revision"
] as const;

export type CommittedLeafPath = (typeof COMMITTED_LEAF_PATHS_ORDERED)[number];

/**
 * @deprecated Use COMMITTED_LEAF_PATHS_ORDERED instead
 * Kept for backward compatibility during migration
 */
export const COMMITTED_LEAF_PATHS = COMMITTED_LEAF_PATHS_ORDERED;

export const CANONICALIZATION_INVARIANTS = {
  description: "JCS(value) is RFC8785-style JSON Canonicalization (subset)",
  stableKeyOrdering: "stable key ordering (sort keys)",
  noWhitespace: "no whitespace",
  encoding: "UTF-8",
  unicodeNormalization: "normalize all strings to Unicode NFC",
  rejectNul: "reject NUL (\\u0000) in any string"
} as const;

export const HASH_CONSTRUCTIONS = {
  leafHash:
    'leaf_hash(path, value) = SHA256("leaf:" + path + "\\0" + JCS(value))',
  bundleNode:
    'bundle_node(left,right) = SHA256("node:" + left + right) with duplicate-last rule if odd at any level',
  bundleMerkleRoot:
    "bundle_merkle_root = merkle(bundle_leaf_hashes, bundle_node)",
  bundleHash:
    'bundle_hash = SHA256("bundle:rb.v1\\0" + bundle_merkle_root_bytes)'
} as const;

export const LEDGER_CONSTRUCTIONS = {
  logleafHash:
    'logleaf_hash(commitment_record) = SHA256("logleaf:" + JCS(commitment_record))',
  lognode:
    'lognode(left,right) = SHA256("lognode:" + left + right) with duplicate-last rule if odd at any level',
  ledgerRoot:
    "ledger_root = merkle(logleaf_hashes, lognode)"
} as const;

export const SIGNATURE_INVARIANTS = {
  description:
    "Ed25519 signatures are verified over the JCS serialization of the signed object, using the included public key in the object (publisher pubkey for commitment record; ledger pubkey for STH)."
} as const;


