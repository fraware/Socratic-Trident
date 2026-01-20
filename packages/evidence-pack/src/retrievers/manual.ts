/**
 * Manual retriever: accepts provided URLs/snippets.
 */

import type { Retriever, EvidenceRef } from "../types.js";

export class ManualRetriever implements Retriever {
  readonly name = "manual";

  /**
   * Build evidence refs from manually provided items.
   * Note: ManualRetriever is a special case - it doesn't actually retrieve,
   * but builds EvidenceRef from provided items. This method is kept for interface compliance.
   */
  async retrieve(
    query: string,
    constraints?: {
      max_provided?: number;
      max_retrieved?: number;
      max_decoy?: number;
      domain_allowlist?: string[];
      min_confidence?: number;
    }
  ): Promise<EvidenceRef[]> {
    // ManualRetriever doesn't actually retrieve - it's handled in buildEvidencePack
    // This method exists for interface compliance but returns empty array
    return [];
  }
}
