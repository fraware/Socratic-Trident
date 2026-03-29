/**
 * Search-backed retriever implementation with provider adapter and caching.
 */

import type { Retriever, EvidenceRef } from "../types.js";
import type { SearchAdapter } from "../search-adapter.js";
import { hashEvidenceContent, evidenceIdFromHash } from "../hash.js";
import { TavilySearchAdapter } from "./tavily.js";

interface CacheEntry {
  results: EvidenceRef[];
  timestamp: number;
  query: string;
  k: number;
  recency_days?: number;
}

/**
 * In-memory cache for search results (v0 implementation).
 * Key: `${query}:${k}:${recency_days || 'none'}`
 */
const searchCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export class SearchRetriever implements Retriever {
  readonly name = "search";
  private searchAdapter: SearchAdapter;
  private cacheEnabled: boolean;

  constructor(searchAdapter?: SearchAdapter, cacheEnabled = true) {
    // Use provided adapter or create default Tavily adapter
    this.searchAdapter = searchAdapter || new TavilySearchAdapter();
    this.cacheEnabled = cacheEnabled;
  }

  /**
   * Retrieve evidence via search with caching and rate limiting.
   */
  async retrieve(
    query: string,
    constraints?: {
      max_retrieved?: number;
      domain_allowlist?: string[];
      min_confidence?: number;
      recency_days?: number;
    }
  ): Promise<EvidenceRef[]> {
    const maxRetrieved = constraints?.max_retrieved;
    if (maxRetrieved === 0) {
      return [];
    }
    const k = maxRetrieved ?? 10;
    const recency_days = constraints?.recency_days;

    // Check cache first
    if (this.cacheEnabled) {
      const cacheKey = `${query}:${k}:${recency_days || "none"}`;
      const cached = searchCache.get(cacheKey);

      if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
        // Return cached results (filter by domain_allowlist and min_confidence if needed)
        return this.filterResults(cached.results, constraints);
      }
    }

    // Call search adapter
    const searchResults = await this.searchAdapter.search(query, k, recency_days);

    if (searchResults.length === 0) {
      return [];
    }

    // Convert SearchResult[] to EvidenceRef[]
    const timestamp = new Date().toISOString();
    const evidenceRefs: EvidenceRef[] = searchResults
      .map((result): EvidenceRef | null => {
        // Filter by domain_allowlist if provided
        if (constraints?.domain_allowlist && constraints.domain_allowlist.length > 0) {
          const urlDomain = new URL(result.url).hostname;
          const allowed = constraints.domain_allowlist.some((domain) =>
            urlDomain.includes(domain)
          );
          if (!allowed) {
            return null;
          }
        }

        // Filter by min_confidence if provided
        if (
          constraints?.min_confidence !== undefined &&
          result.provider_meta?.confidence !== undefined &&
          result.provider_meta.confidence < constraints.min_confidence
        ) {
          return null;
        }

        const snippet = result.snippet || result.title || "";
        const hash = hashEvidenceContent(snippet);
        const evidence_id = evidenceIdFromHash(hash);

        // Extract published_date from provider_meta if available
        const publishedDate = (result.provider_meta as { published_date?: string })?.published_date;

        return {
          evidence_id,
          uri: result.url,
          title: result.title || null,
          snippet: snippet || null,
          retrieved_at: result.retrieved_at || timestamp,
          hash_of_content_or_snippet: hash,
          provenance: {
            source: "search",
            retrieved_by: this.searchAdapter.name,
            retrieval_timestamp: result.retrieved_at || timestamp,
            confidence: result.provider_meta?.confidence ?? null,
            provider: result.provider_meta?.provider ?? this.searchAdapter.name,
            request_id: result.provider_meta?.request_id ?? null,
            ...(publishedDate ? { published_date: publishedDate } : {}),
          } as EvidenceRef["provenance"] & { published_date?: string },
        };
      })
      .filter((ref): ref is EvidenceRef => ref !== null);
    
    // Note: No sorting here - ranking will handle deterministic ordering
    // Sorting by evidence_id was removed to allow ranking to determine order

    // Cache results
    if (this.cacheEnabled) {
      const cacheKey = `${query}:${k}:${recency_days || "none"}`;
      const cacheEntry: CacheEntry = {
        results: evidenceRefs,
        timestamp: Date.now(),
        query,
        k
      };
      if (recency_days !== undefined) {
        cacheEntry.recency_days = recency_days;
      }
      searchCache.set(cacheKey, cacheEntry);

      // Clean up old cache entries (keep cache size reasonable)
      if (searchCache.size > 100) {
        const entries = Array.from(searchCache.entries());
        entries.sort((a, b) => a[1].timestamp - b[1].timestamp);
        // Remove oldest 20% of entries
        const toRemove = Math.floor(entries.length * 0.2);
        for (let i = 0; i < toRemove; i++) {
          const entry = entries[i];
          if (entry) {
            searchCache.delete(entry[0]);
          }
        }
      }
    }

    return evidenceRefs;
  }

  /**
   * Filter results by domain_allowlist and min_confidence.
   */
  private filterResults(
    results: EvidenceRef[],
    constraints?: {
      domain_allowlist?: string[];
      min_confidence?: number;
    }
  ): EvidenceRef[] {
    return results.filter((ref) => {
      // Filter by domain_allowlist
      if (constraints?.domain_allowlist && constraints.domain_allowlist.length > 0) {
        try {
          const urlDomain = new URL(ref.uri).hostname;
          const allowed = constraints.domain_allowlist.some((domain) => urlDomain.includes(domain));
          if (!allowed) {
            return false;
          }
        } catch {
          // Invalid URL, exclude
          return false;
        }
      }

      // Filter by min_confidence
      if (
        constraints?.min_confidence !== undefined &&
        ref.provenance.confidence !== null &&
        ref.provenance.confidence !== undefined &&
        ref.provenance.confidence < constraints.min_confidence
      ) {
        return false;
      }

      return true;
    });
  }

  /**
   * Clear the search cache (useful for testing).
   */
  static clearCache(): void {
    searchCache.clear();
  }
}
