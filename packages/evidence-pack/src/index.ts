/**
 * Evidence Pack: Content-addressed evidence retrieval and management.
 */

export type {
  EvidenceRef,
  EvidencePack,
  BuildEvidencePackOptions,
  Retriever
} from "./types.js";

export { buildEvidencePack, flattenEvidencePack, getEvidenceById, verifyEvidenceIntegrity } from "./build.js";
export { hashEvidenceContent, evidenceIdFromHash } from "./hash.js";
export { ManualRetriever } from "./retrievers/manual.js";
export { SearchRetriever } from "./retrievers/search.js";
export type { SearchAdapter, SearchResult } from "./search-adapter.js";
export { TavilySearchAdapter } from "./retrievers/tavily.js";
export { rankEvidenceCandidates, selectEvidenceItems } from "./ranking.js";
export type { RankingPolicy, RankedEvidence } from "./ranking.js";