/**
 * Search-backed retriever (minimal implementation).
 * Stores URL + snippet + retrieval timestamp.
 */

import type { Retriever, EvidenceRef } from "../types.js";
import { hashEvidenceContent, evidenceIdFromHash } from "../hash.js";

export class SearchRetriever implements Retriever {
  readonly name = "search";

  /**
   * Retrieve evidence via search (stub implementation).
   * In production, this would call a search API (e.g., Google Search, Perplexity, etc.).
   */
  async retrieve(
    query: string,
    constraints?: {
      max_retrieved?: number;
      domain_allowlist?: string[];
      min_confidence?: number;
    }
  ): Promise<EvidenceRef[]> {
    // Stub: return empty array for now
    // In production, this would:
    // 1. Call search API with query
    // 2. Filter by domain_allowlist if provided
    // 3. Extract snippets from results
    // 4. Compute hashes for each snippet
    // 5. Return EvidenceRef[] with retrieval metadata

    const maxResults = constraints?.max_retrieved || 10;
    const timestamp = new Date().toISOString();

    // Return empty array for stub implementation
    // TODO: Integrate with actual search API
    return [];

    // Example structure for future implementation:
    // return searchResults.slice(0, maxResults).map((result) => {
    //   const snippet = result.snippet || result.title || "";
    //   const hash = hashEvidenceContent(snippet);
    //   const evidence_id = evidenceIdFromHash(hash);
    //
    //   return {
    //     evidence_id,
    //     uri: result.url,
    //     title: result.title || null,
    //     snippet: snippet || null,
    //     retrieved_at: timestamp,
    //     hash_of_content_or_snippet: hash,
    //     provenance: {
    //       source: "search",
    //       retrieved_by: "search_api",
    //       retrieval_timestamp: timestamp,
    //       confidence: result.confidence || null
    //     }
    //   };
    // });
  }
}
