# Evidence Ranking

## Overview

Evidence ranking provides deterministic, high-quality selection of evidence items from a larger retrieved set. The ranking system ensures that retrieval can return "a lot" of candidates, but the debate engine uses a curated, high-quality subset deterministically.

## Key Principles

1. **Deterministic**: Same inputs produce identical selected evidence ordering
2. **No Randomization**: All scoring and selection is deterministic
3. **No LLM Ranking**: v1 uses rule-based features only (no LLM calls)
4. **Evidence Discipline Compatible**: Ranking preserves evidence IDs and references

## Ranking Features

The ranking system computes four features for each evidence candidate:

### 1. Keyword Overlap (40% weight)

- **Computation**: Jaccard similarity between query keywords and evidence text (title + snippet)
- **Normalization**: Keywords are lowercased, punctuation removed, words > 2 characters
- **Purpose**: Ensures evidence is relevant to the query

### 2. Recency Score (20% weight)

- **Computation**: Exponential decay based on publication date
  - 1 day ago: ~0.99 score
  - 7 days ago: ~0.90 score
  - 30 days ago: ~0.50 score
- **Fallback**: Uses `retrieved_at` if `published_date` unavailable
- **Purpose**: Prefers recent, up-to-date evidence

### 3. Domain Trust Score (20% weight)

- **Computation**: Heuristic-based domain classification
  - **Trusted domains** (score = 1.0): `.edu`, `.gov`, `.ac.`, `arxiv.org`, `pubmed.ncbi.nlm.nih.gov`, `nature.com`, `science.org`, `reuters.com`, `bbc.com`, `npr.org`
  - **Low-trust domains** (score = 0.2): `.blogspot.`, `.wordpress.com`, `.tumblr.com`, `.medium.com`, `.substack.com`
  - **Default** (score = 0.6): Unknown domains
- **Purpose**: Prefers authoritative sources

### 4. Confidence Score (20% weight)

- **Computation**: Uses provider confidence score if available (0-1 range)
- **Fallback**: 0.5 if confidence unavailable
- **Purpose**: Leverages provider quality signals

## Scoring Formula

```
score = (keywordOverlap * 0.4) + (recencyScore * 0.2) + (domainTrustScore * 0.2) + (confidenceScore * 0.2)
```

All features are normalized to 0-1 range for deterministic scoring.

## Selection Policy

### max_evidence_items

- **Type**: `number` (optional)
- **Purpose**: Maximum number of evidence items to select after ranking
- **Behavior**: If set, selects top N items by score
- **Default**: If not set, all ranked items are returned

### min_provider_diversity

- **Type**: `number` (optional)
- **Purpose**: Minimum number of different providers in selected evidence
- **Behavior**: Ensures selected evidence includes items from at least N providers
- **Example**: `min_provider_diversity: 2` ensures at least 2 providers (e.g., "tavily" and "serpapi")
- **Default**: If not set, no diversity requirement

## Usage

### In Evidence Pack Builder

```typescript
import { buildEvidencePack } from "@trident/evidence-pack";

const pack = await buildEvidencePack({
  query: "climate change renewable energy",
  constraints: {
    max_retrieved: 50, // Retrieve many candidates
  },
  retrieval_config: {
    max_evidence_items: 10, // Select top 10 after ranking
    min_provider_diversity: 2, // Ensure at least 2 providers
  },
});
```

### Via API

```json
{
  "retrieval_config": {
    "max_retrieved": 50,
    "max_evidence_items": 10,
    "min_provider_diversity": 2
  }
}
```

## Determinism Guarantees

1. **Same Query + Same Candidates = Same Order**: Identical inputs produce identical ranking
2. **Tie-Breaking**: When scores are equal (within 1e-10), ordering uses `evidence_id` lexicographically
3. **No Randomization**: No random number generation or non-deterministic operations
4. **Stable Selection**: Provider diversity selection maintains deterministic ordering

## Evidence Discipline Compatibility

- **Evidence IDs Preserved**: Ranking does not modify evidence IDs
- **References Intact**: All evidence references remain valid after ranking
- **No Unknown IDs**: Selected evidence IDs are guaranteed to exist in the pack

## Implementation Details

### Ranking Flow

1. **Retrieval**: Retrieve more candidates than needed (e.g., 2x `max_evidence_items`)
2. **Ranking**: Compute scores for all candidates
3. **Sorting**: Sort by score (descending), then by `evidence_id` for tie-breaking
4. **Selection**: Apply `max_evidence_items` and `min_provider_diversity` policies
5. **Ordering**: Maintain deterministic order in final selection

### Provider Diversity Algorithm

1. **First Pass**: Select items prioritizing diversity (prefer new providers)
2. **Second Pass**: If diversity not met, fill remaining slots with diverse providers
3. **Ordering**: Final selection maintains original rank order

## Testing

Tests verify:

- **Deterministic Scoring**: Same inputs produce same scores
- **Stable Ordering**: Same inputs produce same ordering
- **Policy Enforcement**: `max_evidence_items` and `min_provider_diversity` are respected
- **Tie-Breaking**: Equal scores produce deterministic ordering via `evidence_id`

## Limitations (v1)

- **No LLM Ranking**: Rule-based features only
- **Fixed Weights**: Feature weights are hardcoded (not configurable)
- **Simple Keyword Matching**: Basic word overlap (no semantic similarity)
- **Domain Heuristics**: Trust scores based on patterns (not comprehensive)

## Future Enhancements

Potential improvements for future versions:

- Configurable feature weights
- Semantic similarity (embedding-based)
- Comprehensive domain trust database
- LLM-based relevance scoring (optional)
- Custom ranking policies per query type

## Related Documentation

- [Evidence Pack](../packages/evidence-pack/README.md)
- [Evidence Discipline](./EVIDENCE_DISCIPLINE.md)
- [API Reference](./API.md)
