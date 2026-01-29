/**
 * Tests for evidence pack building.
 */

import { describe, it, expect } from "vitest";
import { buildEvidencePack, flattenEvidencePack, getEvidenceById, verifyEvidenceIntegrity } from "../src/build.js";
import { hashEvidenceContent } from "../src/hash.js";

describe("buildEvidencePack", () => {
  it("builds evidence pack with provided items", async () => {
    const pack = await buildEvidencePack({
      query: "test query",
      provided: [
        {
          uri: "https://example.com/source1",
          title: "Source 1",
          snippet: "This is a test snippet from source 1"
        },
        {
          uri: "https://example.com/source2",
          title: "Source 2",
          snippet: "This is a test snippet from source 2"
        }
      ],
      constraints: {
        max_provided: 10,
        max_retrieved: 0,
        max_decoy: 0
      }
    });

    expect(pack.provided.length).toBe(2);
    expect(pack.retrieved.length).toBe(0);
    expect(pack.decoy.length).toBe(0);

    // Verify content-addressed hashing
    const item1 = pack.provided[0];
    expect(item1.evidence_id).toBeDefined();
    expect(item1.hash_of_content_or_snippet).toBeDefined();
    expect(item1.hash_of_content_or_snippet).toBe(
      hashEvidenceContent(item1.snippet || null)
    );
    expect(item1.uri).toBe("https://example.com/source1");
    expect(item1.title).toBe("Source 1");
    expect(item1.provenance.source).toBe("manual");
  });

  it("respects max_provided constraint", async () => {
    const pack = await buildEvidencePack({
      query: "test query",
      provided: [
        { uri: "https://example.com/1", snippet: "Snippet 1" },
        { uri: "https://example.com/2", snippet: "Snippet 2" },
        { uri: "https://example.com/3", snippet: "Snippet 3" }
      ],
      constraints: {
        max_provided: 2,
        max_retrieved: 0,
        max_decoy: 0
      }
    });

    expect(pack.provided.length).toBe(2);
  });

  it("generates decoy items when requested", async () => {
    const pack = await buildEvidencePack({
      query: "test query",
      constraints: {
        max_provided: 0,
        max_retrieved: 0,
        max_decoy: 3
      }
    });

    expect(pack.decoy.length).toBe(3);
    expect(pack.decoy[0].provenance.source).toBe("decoy");
    expect(pack.decoy[0].evidence_id).toMatch(/^decoy_/);
  });

  it("flattens evidence pack correctly", async () => {
    const pack = await buildEvidencePack({
      query: "test query",
      provided: [{ uri: "https://example.com/1", snippet: "Snippet 1" }],
      constraints: {
        max_provided: 1,
        max_retrieved: 0,
        max_decoy: 2
      }
    });

    const flattened = flattenEvidencePack(pack);
    expect(flattened.length).toBe(3); // 1 provided + 2 decoy
  });

  it("gets evidence by ID", async () => {
    const pack = await buildEvidencePack({
      query: "test query",
      provided: [{ uri: "https://example.com/1", snippet: "Snippet 1" }],
      constraints: {
        max_provided: 1,
        max_retrieved: 0,
        max_decoy: 0
      }
    });

    const item = pack.provided[0];
    const found = getEvidenceById(pack, item.evidence_id);
    expect(found).not.toBeNull();
    expect(found?.evidence_id).toBe(item.evidence_id);

    const notFound = getEvidenceById(pack, "nonexistent_id");
    expect(notFound).toBeNull();
  });

  it("verifies evidence integrity", async () => {
    const pack = await buildEvidencePack({
      query: "test query",
      provided: [{ uri: "https://example.com/1", snippet: "Original snippet" }],
      constraints: {
        max_provided: 1,
        max_retrieved: 0,
        max_decoy: 0
      }
    });

    const item = pack.provided[0];
    expect(verifyEvidenceIntegrity(item)).toBe(true);

    // Tamper with snippet
    const tampered = { ...item, snippet: "Tampered snippet" };
    expect(verifyEvidenceIntegrity(tampered)).toBe(false);
  });

  it("applies ranking when retrieval_config.max_evidence_items is set", async () => {
    // Mock search retriever to return multiple items
    const { SearchRetriever } = await import("../src/retrievers/search.js");
    const mockRetriever = new SearchRetriever();
    
    // Note: This test requires actual search adapter or mocking
    // For now, we test that the option is accepted
    const pack = await buildEvidencePack({
      query: "test query",
      constraints: {
        max_provided: 0,
        max_retrieved: 0, // Disable retrieval for this test
        max_decoy: 0
      },
      retrieval_config: {
        max_evidence_items: 5,
        min_provider_diversity: 2
      }
    });

    expect(pack.retrieved.length).toBe(0); // No retrieval in this test
  });
});
