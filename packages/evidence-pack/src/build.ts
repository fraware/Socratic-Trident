/**
 * Build evidence pack from query and constraints.
 */

import type { EvidencePack, BuildEvidencePackOptions, Retriever, EvidenceRef } from "./types.js";
import { ManualRetriever } from "./retrievers/manual.js";
import { SearchRetriever } from "./retrievers/search.js";
import { hashEvidenceContent, evidenceIdFromHash } from "./hash.js";

/**
 * Build evidence pack with provided, retrieved, and decoy items.
 */
export async function buildEvidencePack(
  options: BuildEvidencePackOptions,
  retrievers?: {
    manual?: Retriever;
    search?: Retriever;
  }
): Promise<EvidencePack> {
  const manualRetriever = retrievers?.manual || new ManualRetriever();
  const searchRetriever = retrievers?.search || new SearchRetriever();

  const pack: EvidencePack = {
    provided: [],
    retrieved: [],
    decoy: []
  };

  // 1. Build provided evidence from manual inputs
  if (options.provided && options.provided.length > 0) {
    // ManualRetriever needs provided items, so we build them directly
    const timestamp = new Date().toISOString();
    pack.provided = options.provided.map((item) => {
      const snippet = item.snippet || "";
      const hash = hashEvidenceContent(snippet);
      const evidence_id = evidenceIdFromHash(hash);

      return {
        evidence_id,
        uri: item.uri,
        title: item.title || null,
        snippet: snippet || null,
        retrieved_at: timestamp,
        hash_of_content_or_snippet: hash,
        provenance: {
          source: "manual",
          retrieved_by: "manual",
          retrieval_timestamp: timestamp,
          confidence: null
        }
      };
    });

    // Apply max_provided constraint
    if (options.constraints?.max_provided) {
      pack.provided = pack.provided.slice(0, options.constraints.max_provided);
    }
  }

  // 2. Retrieve evidence via search (if enabled)
  if (options.constraints?.max_retrieved && options.constraints.max_retrieved > 0) {
    pack.retrieved = await searchRetriever.retrieve(options.query, options.constraints);

    // Apply max_retrieved constraint
    if (options.constraints.max_retrieved) {
      pack.retrieved = pack.retrieved.slice(0, options.constraints.max_retrieved);
    }
  }

  // 3. Generate decoy items for integrity testing (optional)
  if (options.constraints?.max_decoy && options.constraints.max_decoy > 0) {
    pack.decoy = generateDecoyItems(options.constraints.max_decoy);
  }

  return pack;
}

/**
 * Generate decoy evidence items for integrity testing.
 */
function generateDecoyItems(count: number): EvidenceRef[] {
  const timestamp = new Date().toISOString();
  const decoys: EvidenceRef[] = [];

  for (let i = 0; i < count; i++) {
    const snippet = `Decoy evidence item ${i + 1} - not a real source`;
    const hash = hashEvidenceContent(snippet);
    const evidence_id = evidenceIdFromHash(hash, "decoy");

    decoys.push({
      evidence_id,
      uri: `https://example.com/decoy/${i + 1}`,
      title: `Decoy ${i + 1}`,
      snippet,
      retrieved_at: timestamp,
      hash_of_content_or_snippet: hash,
      provenance: {
        source: "decoy",
        retrieved_by: "test",
        retrieval_timestamp: timestamp,
        confidence: null
      }
    });
  }

  return decoys;
}

/**
 * Flatten evidence pack into a single array (all items).
 */
export function flattenEvidencePack(pack: EvidencePack): EvidenceRef[] {
  return [...pack.provided, ...pack.retrieved, ...pack.decoy];
}

/**
 * Get evidence by ID from pack.
 */
export function getEvidenceById(pack: EvidencePack, evidenceId: string): EvidenceRef | null {
  const all = flattenEvidencePack(pack);
  return all.find((item) => item.evidence_id === evidenceId) || null;
}

/**
 * Verify evidence integrity: check that hash matches content.
 */
export function verifyEvidenceIntegrity(evidence: EvidenceRef): boolean {
  const computedHash = hashEvidenceContent(evidence.snippet || null);
  return computedHash === evidence.hash_of_content_or_snippet;
}
