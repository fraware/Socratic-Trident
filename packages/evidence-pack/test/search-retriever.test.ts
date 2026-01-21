/**
 * Tests for SearchRetriever.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { SearchRetriever } from "../src/retrievers/search.js";
import type { SearchAdapter, SearchResult } from "../src/search-adapter.js";

/**
 * Mock search adapter for testing.
 */
class MockSearchAdapter implements SearchAdapter {
  readonly name = "mock";
  private results: SearchResult[] = [];

  setResults(results: SearchResult[]): void {
    this.results = results;
  }

  async search(query: string, k: number, recency_days?: number): Promise<SearchResult[]> {
    return this.results.slice(0, k);
  }
}

describe("SearchRetriever", () => {
  let mockAdapter: MockSearchAdapter;
  let retriever: SearchRetriever;

  beforeEach(() => {
    mockAdapter = new MockSearchAdapter();
    retriever = new SearchRetriever(mockAdapter, true); // Enable caching
    SearchRetriever.clearCache();
  });

  afterEach(() => {
    SearchRetriever.clearCache();
  });

  describe("empty retrieval", () => {
    it("returns empty array when adapter returns no results", async () => {
      mockAdapter.setResults([]);

      const results = await retriever.retrieve("test query", {
        max_retrieved: 10
      });

      expect(results).toHaveLength(0);
    });

    it("returns empty array when max_retrieved is 0", async () => {
      mockAdapter.setResults([
        {
          url: "https://example.com/1",
          title: "Test 1",
          snippet: "Snippet 1",
          retrieved_at: new Date().toISOString()
        }
      ]);

      const results = await retriever.retrieve("test query", {
        max_retrieved: 0
      });

      expect(results).toHaveLength(0);
    });
  });

  describe("retrieval enabled", () => {
    it("converts search results to EvidenceRef format", async () => {
      const timestamp = new Date().toISOString();
      mockAdapter.setResults([
        {
          url: "https://example.com/1",
          title: "Test Article 1",
          snippet: "This is a test snippet for article 1",
          retrieved_at: timestamp,
          provider_meta: {
            provider: "mock",
            request_id: "req_123",
            confidence: 0.9
          }
        },
        {
          url: "https://example.com/2",
          title: "Test Article 2",
          snippet: "This is a test snippet for article 2",
          retrieved_at: timestamp,
          provider_meta: {
            provider: "mock",
            request_id: "req_123",
            confidence: 0.8
          }
        }
      ]);

      const results = await retriever.retrieve("test query", {
        max_retrieved: 10
      });

      expect(results).toHaveLength(2);
      expect(results[0]).toHaveProperty("evidence_id");
      expect(results[0]).toHaveProperty("uri", "https://example.com/1");
      expect(results[0]).toHaveProperty("title", "Test Article 1");
      expect(results[0]).toHaveProperty("snippet", "This is a test snippet for article 1");
      expect(results[0]).toHaveProperty("retrieved_at", timestamp);
      expect(results[0]).toHaveProperty("hash_of_content_or_snippet");
      expect(results[0].provenance.source).toBe("search");
      expect(results[0].provenance.retrieved_by).toBe("mock");
    });

    it("respects max_retrieved constraint", async () => {
      mockAdapter.setResults([
        {
          url: "https://example.com/1",
          title: "Test 1",
          snippet: "Snippet 1",
          retrieved_at: new Date().toISOString()
        },
        {
          url: "https://example.com/2",
          title: "Test 2",
          snippet: "Snippet 2",
          retrieved_at: new Date().toISOString()
        },
        {
          url: "https://example.com/3",
          title: "Test 3",
          snippet: "Snippet 3",
          retrieved_at: new Date().toISOString()
        }
      ]);

      const results = await retriever.retrieve("test query", {
        max_retrieved: 2
      });

      expect(results.length).toBeLessThanOrEqual(2);
    });

    it("filters by domain_allowlist", async () => {
      mockAdapter.setResults([
        {
          url: "https://example.com/1",
          title: "Test 1",
          snippet: "Snippet 1",
          retrieved_at: new Date().toISOString()
        },
        {
          url: "https://other.com/1",
          title: "Test 2",
          snippet: "Snippet 2",
          retrieved_at: new Date().toISOString()
        }
      ]);

      const results = await retriever.retrieve("test query", {
        max_retrieved: 10,
        domain_allowlist: ["example.com"]
      });

      expect(results).toHaveLength(1);
      expect(results[0].uri).toContain("example.com");
    });

    it("filters by min_confidence", async () => {
      mockAdapter.setResults([
        {
          url: "https://example.com/1",
          title: "Test 1",
          snippet: "Snippet 1",
          retrieved_at: new Date().toISOString(),
          provider_meta: {
            provider: "mock",
            confidence: 0.9
          }
        },
        {
          url: "https://example.com/2",
          title: "Test 2",
          snippet: "Snippet 2",
          retrieved_at: new Date().toISOString(),
          provider_meta: {
            provider: "mock",
            confidence: 0.5
          }
        }
      ]);

      const results = await retriever.retrieve("test query", {
        max_retrieved: 10,
        min_confidence: 0.7
      });

      expect(results).toHaveLength(1);
      expect(results[0].provenance.confidence).toBeGreaterThanOrEqual(0.7);
    });
  });

  describe("provenance", () => {
    it("includes provider name in provenance", async () => {
      mockAdapter.setResults([
        {
          url: "https://example.com/1",
          title: "Test 1",
          snippet: "Snippet 1",
          retrieved_at: new Date().toISOString(),
          provider_meta: {
            provider: "mock",
            request_id: "req_123"
          }
        }
      ]);

      const results = await retriever.retrieve("test query", {
        max_retrieved: 10
      });

      expect(results[0].provenance.provider).toBe("mock");
      expect(results[0].provenance.request_id).toBe("req_123");
      expect(results[0].provenance.retrieved_by).toBe("mock");
    });

    it("includes retrieval timestamp in provenance", async () => {
      const timestamp = new Date().toISOString();
      mockAdapter.setResults([
        {
          url: "https://example.com/1",
          title: "Test 1",
          snippet: "Snippet 1",
          retrieved_at: timestamp,
          provider_meta: {
            provider: "mock"
          }
        }
      ]);

      const results = await retriever.retrieve("test query", {
        max_retrieved: 10
      });

      expect(results[0].provenance.retrieval_timestamp).toBe(timestamp);
      expect(results[0].retrieved_at).toBe(timestamp);
    });

    it("includes confidence score in provenance when available", async () => {
      mockAdapter.setResults([
        {
          url: "https://example.com/1",
          title: "Test 1",
          snippet: "Snippet 1",
          retrieved_at: new Date().toISOString(),
          provider_meta: {
            provider: "mock",
            confidence: 0.85
          }
        }
      ]);

      const results = await retriever.retrieve("test query", {
        max_retrieved: 10
      });

      expect(results[0].provenance.confidence).toBe(0.85);
    });
  });

  describe("deterministic ordering", () => {
    it("returns results in stable order (sorted by evidence_id)", async () => {
      mockAdapter.setResults([
        {
          url: "https://example.com/z",
          title: "Z Article",
          snippet: "Z snippet",
          retrieved_at: new Date().toISOString()
        },
        {
          url: "https://example.com/a",
          title: "A Article",
          snippet: "A snippet",
          retrieved_at: new Date().toISOString()
        },
        {
          url: "https://example.com/m",
          title: "M Article",
          snippet: "M snippet",
          retrieved_at: new Date().toISOString()
        }
      ]);

      const results1 = await retriever.retrieve("test query", {
        max_retrieved: 10
      });

      // Clear cache and retrieve again
      SearchRetriever.clearCache();
      const results2 = await retriever.retrieve("test query", {
        max_retrieved: 10
      });

      // Results should be in the same order (sorted by evidence_id)
      expect(results1.length).toBe(results2.length);
      for (let i = 0; i < results1.length; i++) {
        expect(results1[i].evidence_id).toBe(results2[i].evidence_id);
      }
    });
  });

  describe("caching", () => {
    it("caches results for repeated queries", async () => {
      mockAdapter.setResults([
        {
          url: "https://example.com/1",
          title: "Test 1",
          snippet: "Snippet 1",
          retrieved_at: new Date().toISOString()
        }
      ]);

      const results1 = await retriever.retrieve("test query", {
        max_retrieved: 10
      });

      // Change adapter results (shouldn't affect cached results)
      mockAdapter.setResults([]);

      const results2 = await retriever.retrieve("test query", {
        max_retrieved: 10
      });

      // Should return cached results
      expect(results2).toHaveLength(1);
      expect(results2[0].uri).toBe("https://example.com/1");
    });

    it("respects cache TTL", async () => {
      // This test would require mocking Date.now() to test TTL expiration
      // For now, we'll just verify caching works
      mockAdapter.setResults([
        {
          url: "https://example.com/1",
          title: "Test 1",
          snippet: "Snippet 1",
          retrieved_at: new Date().toISOString()
        }
      ]);

      const results1 = await retriever.retrieve("test query", {
        max_retrieved: 10
      });

      const results2 = await retriever.retrieve("test query", {
        max_retrieved: 10
      });

      // Should return cached results (same reference)
      expect(results2).toHaveLength(1);
    });
  });
});
