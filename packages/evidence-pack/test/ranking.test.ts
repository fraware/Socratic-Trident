/**
 * Tests for deterministic evidence ranking
 */

import { describe, it, expect } from "vitest";
import { rankEvidenceCandidates, selectEvidenceItems, type RankingPolicy } from "../src/ranking.js";
import type { EvidenceRef } from "../src/types.js";

describe("rankEvidenceCandidates", () => {
  const query = "climate change renewable energy";

  it("ranks evidence by keyword overlap", () => {
    const candidates: EvidenceRef[] = [
      {
        evidence_id: "ev1",
        uri: "https://example.com/1",
        title: "Climate change and renewable energy solutions",
        snippet: "Renewable energy is key to addressing climate change",
        hash_of_content_or_snippet: "hash1",
        provenance: {
          source: "search",
          provider: "tavily",
          confidence: 0.8,
        },
      },
      {
        evidence_id: "ev2",
        uri: "https://example.com/2",
        title: "Unrelated topic",
        snippet: "This is about something completely different",
        hash_of_content_or_snippet: "hash2",
        provenance: {
          source: "search",
          provider: "tavily",
          confidence: 0.9,
        },
      },
    ];

    const ranked = rankEvidenceCandidates(candidates, query);

    expect(ranked.length).toBe(2);
    expect(ranked[0].evidence.evidence_id).toBe("ev1"); // Higher keyword overlap
    expect(ranked[0].score).toBeGreaterThan(ranked[1].score);
    expect(ranked[0].features.keywordOverlap).toBeGreaterThan(ranked[1].features.keywordOverlap);
  });

  it("produces deterministic scores for same inputs", () => {
    const candidates: EvidenceRef[] = [
      {
        evidence_id: "ev1",
        uri: "https://example.com/1",
        title: "Test evidence",
        snippet: "Test snippet about climate change",
        hash_of_content_or_snippet: "hash1",
        provenance: {
          source: "search",
          provider: "tavily",
        },
      },
    ];

    const ranked1 = rankEvidenceCandidates(candidates, query);
    const ranked2 = rankEvidenceCandidates(candidates, query);

    expect(ranked1[0].score).toBe(ranked2[0].score);
    expect(ranked1[0].features.keywordOverlap).toBe(ranked2[0].features.keywordOverlap);
  });

  it("uses evidence_id for deterministic tie-breaking", () => {
    const candidates: EvidenceRef[] = [
      {
        evidence_id: "ev2",
        uri: "https://example.com/2",
        title: "Test",
        snippet: "Test",
        hash_of_content_or_snippet: "hash2",
        provenance: { source: "search" },
      },
      {
        evidence_id: "ev1",
        uri: "https://example.com/1",
        title: "Test",
        snippet: "Test",
        hash_of_content_or_snippet: "hash1",
        provenance: { source: "search" },
      },
    ];

    const ranked = rankEvidenceCandidates(candidates, "test");

    // Scores should be equal, so ordering should be by evidence_id
    expect(ranked[0].score).toBeCloseTo(ranked[1].score, 10);
    expect(ranked[0].evidence.evidence_id).toBe("ev1"); // ev1 < ev2 lexicographically
  });

  it("includes all feature scores", () => {
    const candidates: EvidenceRef[] = [
      {
        evidence_id: "ev1",
        uri: "https://example.com/1",
        title: "Test",
        snippet: "Test",
        hash_of_content_or_snippet: "hash1",
        retrieved_at: new Date().toISOString(),
        provenance: {
          source: "search",
          provider: "tavily",
          confidence: 0.8,
          published_date: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(), // 7 days ago
        },
      },
    ];

    const ranked = rankEvidenceCandidates(candidates, "test");

    expect(ranked[0].features.keywordOverlap).toBeGreaterThanOrEqual(0);
    expect(ranked[0].features.recencyScore).toBeGreaterThanOrEqual(0);
    expect(ranked[0].features.domainTrustScore).toBeGreaterThanOrEqual(0);
    expect(ranked[0].features.confidenceScore).toBeGreaterThanOrEqual(0);
  });

  it("prefers recent evidence when recency is available", () => {
    const now = Date.now();
    const candidates: EvidenceRef[] = [
      {
        evidence_id: "ev1",
        uri: "https://example.com/1",
        title: "Recent",
        snippet: "Recent evidence",
        hash_of_content_or_snippet: "hash1",
        provenance: {
          source: "search",
          provider: "tavily",
          published_date: new Date(now - 1 * 24 * 60 * 60 * 1000).toISOString(), // 1 day ago
        },
      },
      {
        evidence_id: "ev2",
        uri: "https://example.com/2",
        title: "Old",
        snippet: "Old evidence",
        hash_of_content_or_snippet: "hash2",
        provenance: {
          source: "search",
          provider: "tavily",
          published_date: new Date(now - 365 * 24 * 60 * 60 * 1000).toISOString(), // 1 year ago
        },
      },
    ];

    const ranked = rankEvidenceCandidates(candidates, "evidence");

    expect(ranked[0].features.recencyScore).toBeGreaterThan(ranked[1].features.recencyScore);
  });

  it("prefers trusted domains", () => {
    const candidates: EvidenceRef[] = [
      {
        evidence_id: "ev1",
        uri: "https://example.edu/article",
        title: "Academic source",
        snippet: "Academic content",
        hash_of_content_or_snippet: "hash1",
        provenance: {
          source: "search",
          provider: "tavily",
        },
      },
      {
        evidence_id: "ev2",
        uri: "https://blog.example.com/article",
        title: "Blog source",
        snippet: "Blog content",
        hash_of_content_or_snippet: "hash2",
        provenance: {
          source: "search",
          provider: "tavily",
        },
      },
    ];

    const ranked = rankEvidenceCandidates(candidates, "content");

    expect(ranked[0].features.domainTrustScore).toBeGreaterThan(ranked[1].features.domainTrustScore);
  });
});

describe("selectEvidenceItems", () => {
  const createRanked = (
    count: number,
    provider?: string,
    startIndex = 0
  ): Array<{ evidence: EvidenceRef; score: number; features: any }> => {
    const ranked = [];
    for (let i = 0; i < count; i++) {
      ranked.push({
        evidence: {
          evidence_id: `ev${startIndex + i}`,
          uri: `https://example.com/${i}`,
          title: `Evidence ${i}`,
          snippet: `Snippet ${i}`,
          hash_of_content_or_snippet: `hash${i}`,
          provenance: {
            source: "search" as const,
            provider: provider || "tavily",
          },
        },
        score: 1.0 - i * 0.1, // Decreasing scores
        features: {
          keywordOverlap: 0.5,
          recencyScore: 0.5,
          domainTrustScore: 0.5,
          confidenceScore: 0.5,
        },
      });
    }
    return ranked;
  };

  it("selects top N items when max_evidence_items is set", () => {
    const ranked = createRanked(10);
    const policy: RankingPolicy = {
      max_evidence_items: 5,
    };

    const selected = selectEvidenceItems(ranked, policy);

    expect(selected.length).toBe(5);
    expect(selected[0].evidence_id).toBe("ev0"); // Highest score
    expect(selected[4].evidence_id).toBe("ev4");
  });

  it("returns all items when no policy is provided", () => {
    const ranked = createRanked(10);
    const selected = selectEvidenceItems(ranked);

    expect(selected.length).toBe(10);
  });

  it("enforces provider diversity when min_provider_diversity is set", () => {
    const ranked = [
      ...createRanked(5, "tavily", 0),
      ...createRanked(5, "serpapi", 5),
    ];
    
    const policy: RankingPolicy = {
      max_evidence_items: 5,
      min_provider_diversity: 2,
    };

    const selected = selectEvidenceItems(ranked, policy);

    expect(selected.length).toBe(5);
    
    // Check that we have at least 2 providers
    const providers = new Set(selected.map((e) => e.provenance.provider));
    expect(providers.size).toBeGreaterThanOrEqual(2);
  });

  it("maintains deterministic ordering", () => {
    const ranked = createRanked(10);
    const policy: RankingPolicy = {
      max_evidence_items: 5,
    };

    const selected1 = selectEvidenceItems(ranked, policy);
    const selected2 = selectEvidenceItems(ranked, policy);

    expect(selected1.map((e) => e.evidence_id)).toEqual(selected2.map((e) => e.evidence_id));
  });

  it("handles provider diversity when not enough providers available", () => {
    const ranked = createRanked(10, "tavily"); // All same provider
    const policy: RankingPolicy = {
      max_evidence_items: 5,
      min_provider_diversity: 3, // More than available
    };

    const selected = selectEvidenceItems(ranked, policy);

    // Should still select items (can't enforce diversity if not enough providers)
    expect(selected.length).toBe(5);
  });
});
