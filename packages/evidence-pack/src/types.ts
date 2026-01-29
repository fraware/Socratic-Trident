/**
 * Type definitions for Evidence Pack.
 */

export interface EvidenceRef {
  evidence_id: string; // Stable ID (can be hash-based or user-provided)
  uri: string; // URL or identifier
  title?: string | null;
  snippet?: string | null; // Excerpt or full content snippet
  retrieved_at?: string | null; // ISO 8601 timestamp
  hash_of_content_or_snippet: string; // SHA-256 hash of snippet/content for integrity
  provenance: {
    source: "manual" | "search" | "decoy";
    retrieved_by?: string | null; // Retriever identifier
    retrieval_timestamp?: string | null; // ISO 8601
    confidence?: number | null; // 0-1 if available
    provider?: string | null; // Search provider name (e.g., "tavily")
    request_id?: string | null; // Provider request ID if available
    published_date?: string | null; // ISO 8601 publication date if available
  };
}

export interface EvidencePack {
  provided: EvidenceRef[]; // Manually provided evidence
  retrieved: EvidenceRef[]; // Retrieved via search/retrieval
  decoy: EvidenceRef[]; // Decoy items for testing integrity
}

export interface BuildEvidencePackOptions {
  query: string;
  constraints?: {
    max_provided?: number;
    max_retrieved?: number;
    max_decoy?: number;
    domain_allowlist?: string[];
    min_confidence?: number;
    recency_days?: number; // Filter results to last N days
  };
  /**
   * Retrieval configuration for evidence ranking and selection
   */
  retrieval_config?: {
    /**
     * Maximum number of evidence items to select after ranking
     * If set, evidence will be ranked and top N items selected
     */
    max_evidence_items?: number;
    
    /**
     * Minimum provider diversity (e.g., at least 2 different providers)
     * If enabled, ensures selected evidence includes items from multiple providers
     */
    min_provider_diversity?: number;
  };
  provided?: Array<{
    uri: string;
    title?: string;
    snippet?: string;
  }>;
}

export interface Retriever {
  /**
   * Retrieve evidence items for a given query.
   * Returns array of EvidenceRef objects with content-addressed hashes.
   */
  retrieve(query: string, constraints?: BuildEvidencePackOptions["constraints"]): Promise<EvidenceRef[]>;

  /**
   * Retriever identifier/name.
   */
  readonly name: string;
}
