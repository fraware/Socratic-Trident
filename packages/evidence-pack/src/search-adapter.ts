/**
 * Search adapter interface for abstracting search providers.
 */

export interface SearchResult {
  url: string;
  title: string;
  snippet: string;
  retrieved_at: string; // ISO 8601 timestamp
  provider_meta?: {
    provider: string;
    request_id?: string;
    confidence?: number;
    [key: string]: unknown;
  };
}

export interface SearchAdapter {
  /**
   * Search for evidence items.
   * @param query Search query string
   * @param k Maximum number of results to return
   * @param recency_days Optional: filter results to last N days
   * @returns Array of search results with URLs, titles, snippets, and metadata
   */
  search(query: string, k: number, recency_days?: number): Promise<SearchResult[]>;

  /**
   * Provider name/identifier.
   */
  readonly name: string;
}
