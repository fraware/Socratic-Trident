/**
 * Tavily Search API adapter for evidence retrieval.
 * Tavily is optimized for AI/RAG use cases with structured results.
 */

import type { SearchAdapter, SearchResult } from "../search-adapter.js";

export interface TavilyConfig {
  apiKey?: string;
  baseUrl?: string;
}

export class TavilySearchAdapter implements SearchAdapter {
  readonly name = "tavily";
  private apiKey: string;
  private baseUrl: string;
  private rateLimitDelay: number; // Milliseconds between requests
  private lastRequestTime: number = 0;

  constructor(config?: TavilyConfig) {
    this.apiKey = config?.apiKey || process.env.TAVILY_API_KEY || "";
    this.baseUrl = config?.baseUrl || "https://api.tavily.com";
    this.rateLimitDelay = parseInt(process.env.TAVILY_RATE_LIMIT_MS || "1000", 10);

    if (!this.apiKey) {
      console.warn(
        "TAVILY_API_KEY not set. TavilySearchAdapter will return empty results. Set TAVILY_API_KEY to enable search."
      );
    }
  }

  /**
   * Search using Tavily API.
   */
  async search(query: string, k: number, recency_days?: number): Promise<SearchResult[]> {
    if (!this.apiKey) {
      return [];
    }

    // Rate limiting: ensure minimum delay between requests
    const now = Date.now();
    const timeSinceLastRequest = now - this.lastRequestTime;
    if (timeSinceLastRequest < this.rateLimitDelay) {
      await new Promise((resolve) => setTimeout(resolve, this.rateLimitDelay - timeSinceLastRequest));
    }
    this.lastRequestTime = Date.now();

    try {
      const requestBody: {
        api_key: string;
        query: string;
        search_depth: "basic" | "advanced";
        include_answer: boolean;
        include_raw_content: boolean;
        max_results: number;
        include_domains?: string[];
        exclude_domains?: string[];
      } = {
        api_key: this.apiKey,
        query,
        search_depth: "advanced", // Use advanced for better results
        include_answer: false, // We only need search results, not AI answer
        include_raw_content: false, // We only need snippets
        max_results: Math.min(k, 20) // Tavily allows up to 20 results
      };

      // Note: Tavily doesn't have a direct recency_days filter, but we can filter results after retrieval
      // For now, we'll return all results and let the caller filter if needed

      const response = await fetch(`${this.baseUrl}/search`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(requestBody)
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Tavily API error: ${response.status} ${response.statusText} - ${errorText}`);
      }

      const data = (await response.json()) as {
        query?: string;
        response_time?: number;
        results?: Array<{
          title: string;
          url: string;
          content: string;
          score?: number;
          published_date?: string;
        }>;
        request_id?: string;
      };

      const requestId = data.request_id || undefined;
      const timestamp = new Date().toISOString();

      // Convert Tavily results to SearchResult format
      const results: SearchResult[] = (data.results || [])
        .slice(0, k)
        .map((result): SearchResult | null => {
          // Filter by recency if specified
          if (recency_days && result.published_date) {
            const publishedDate = new Date(result.published_date);
            const daysAgo = (Date.now() - publishedDate.getTime()) / (1000 * 60 * 60 * 24);
            if (daysAgo > recency_days) {
              return null;
            }
          }

          const providerMeta: SearchResult["provider_meta"] = {
            provider: this.name
          };
          if (requestId !== undefined) {
            providerMeta.request_id = requestId;
          }
          if (result.score !== undefined) {
            providerMeta.confidence = result.score;
          }
          if (result.published_date !== undefined) {
            providerMeta.published_date = result.published_date;
          }

          return {
            url: result.url,
            title: result.title,
            snippet: result.content || result.title, // Use content as snippet, fallback to title
            retrieved_at: timestamp,
            provider_meta: providerMeta
          };
        })
        .filter((r): r is SearchResult => r !== null);

      return results;
    } catch (error) {
      console.error(`Tavily search failed for query "${query}":`, error);
      return [];
    }
  }
}
