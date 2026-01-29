/**
 * Deterministic Evidence Ranking
 * 
 * Ranks evidence candidates using deterministic features:
 * - Keyword overlap with query
 * - Recency (if available)
 * - Domain trust heuristic
 * - Provider confidence (if available)
 * 
 * No randomization or LLM-based ranking in v1.
 */

import type { EvidenceRef } from "./types.js";

export interface RankingPolicy {
  /**
   * Maximum number of evidence items to select after ranking
   */
  max_evidence_items?: number;
  
  /**
   * Minimum provider diversity (e.g., at least 2 different providers)
   * If enabled, ensures selected evidence includes items from multiple providers
   */
  min_provider_diversity?: number;
}

export interface RankedEvidence {
  evidence: EvidenceRef;
  score: number;
  features: {
    keywordOverlap: number;
    recencyScore: number;
    domainTrustScore: number;
    confidenceScore: number;
  };
}

/**
 * Extract keywords from text (simple word-based approach)
 */
function extractKeywords(text: string): Set<string> {
  // Normalize: lowercase, remove punctuation, split on whitespace
  const normalized = text
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2); // Filter out very short words
  
  return new Set(normalized);
}

/**
 * Compute keyword overlap score between query and evidence snippet/title
 */
function computeKeywordOverlap(query: string, evidence: EvidenceRef): number {
  const queryKeywords = extractKeywords(query);
  if (queryKeywords.size === 0) {
    return 0;
  }

  const evidenceText = `${evidence.title || ""} ${evidence.snippet || ""}`.trim();
  const evidenceKeywords = extractKeywords(evidenceText);
  
  if (evidenceKeywords.size === 0) {
    return 0;
  }

  // Count overlapping keywords
  let overlapCount = 0;
  for (const keyword of queryKeywords) {
    if (evidenceKeywords.has(keyword)) {
      overlapCount++;
    }
  }

  // Normalize by query length (Jaccard similarity)
  return overlapCount / queryKeywords.size;
}

/**
 * Compute recency score (0-1, higher for more recent)
 */
function computeRecencyScore(evidence: EvidenceRef): number {
  // Check if retrieved_at is available
  if (!evidence.retrieved_at) {
    return 0.5; // Neutral score if no timestamp
  }

  try {
    const retrievedDate = new Date(evidence.retrieved_at);
    const now = Date.now();
    const ageMs = now - retrievedDate.getTime();
    
    // Check if published_date is in provenance
    const publishedDate = evidence.provenance.published_date;
    if (publishedDate) {
      const published = new Date(publishedDate);
      const publishedAgeMs = now - published.getTime();
      
      // Prefer more recent publications (exponential decay)
      // 30 days = 0.5 score, 7 days = 0.9 score, 1 day = 0.99 score
      const daysAgo = publishedAgeMs / (1000 * 60 * 60 * 24);
      return Math.max(0, Math.min(1, Math.exp(-daysAgo / 15)));
    }

    // Fallback to retrieved_at (less reliable but better than nothing)
    const daysAgo = ageMs / (1000 * 60 * 60 * 24);
    return Math.max(0, Math.min(1, Math.exp(-daysAgo / 30)));
  } catch {
    return 0.5; // Neutral if date parsing fails
  }
}

/**
 * Compute domain trust score based on domain heuristics
 */
function computeDomainTrustScore(evidence: EvidenceRef): number {
  try {
    const url = new URL(evidence.uri);
    const hostname = url.hostname.toLowerCase();
    
    // Trusted domains (academic, government, established news)
    const trustedPatterns = [
      /\.edu$/,
      /\.gov$/,
      /\.ac\./,
      /arxiv\.org/,
      /pubmed\.ncbi\.nlm\.nih\.gov/,
      /scholar\.google\.com/,
      /nature\.com/,
      /science\.org/,
      /reuters\.com/,
      /ap\.org/,
      /bbc\.com/,
      /npr\.org/,
    ];
    
    // Low-trust domains (avoid)
    const lowTrustPatterns = [
      /\.blogspot\./,
      /\.wordpress\.com/,
      /\.tumblr\.com/,
      /\.livejournal\.com/,
      /\.medium\.com/,
      /\.substack\.com/,
    ];
    
    // Check low-trust first
    for (const pattern of lowTrustPatterns) {
      if (pattern.test(hostname)) {
        return 0.2;
      }
    }
    
    // Check trusted domains
    for (const pattern of trustedPatterns) {
      if (pattern.test(hostname)) {
        return 1.0;
      }
    }
    
    // Default: moderate trust for unknown domains
    return 0.6;
  } catch {
    // Invalid URL: low trust
    return 0.3;
  }
}

/**
 * Compute confidence score from provider metadata
 */
function computeConfidenceScore(evidence: EvidenceRef): number {
  const confidence = evidence.provenance.confidence;
  
  if (confidence !== null && confidence !== undefined) {
    // Normalize to 0-1 range (assuming confidence is already 0-1)
    return Math.max(0, Math.min(1, confidence));
  }
  
  // Default: moderate confidence if not available
  return 0.5;
}

/**
 * Rank evidence candidates deterministically
 * 
 * Scoring formula:
 * score = (keywordOverlap * 0.4) + (recencyScore * 0.2) + (domainTrustScore * 0.2) + (confidenceScore * 0.2)
 * 
 * All features are normalized to 0-1 range for deterministic scoring.
 */
export function rankEvidenceCandidates(
  candidates: EvidenceRef[],
  query: string,
  policy?: RankingPolicy
): RankedEvidence[] {
  // Compute scores for all candidates
  const ranked: RankedEvidence[] = candidates.map((evidence) => {
    const keywordOverlap = computeKeywordOverlap(query, evidence);
    const recencyScore = computeRecencyScore(evidence);
    const domainTrustScore = computeDomainTrustScore(evidence);
    const confidenceScore = computeConfidenceScore(evidence);
    
    // Weighted combination (deterministic)
    const score =
      keywordOverlap * 0.4 +
      recencyScore * 0.2 +
      domainTrustScore * 0.2 +
      confidenceScore * 0.2;
    
    return {
      evidence,
      score,
      features: {
        keywordOverlap,
        recencyScore,
        domainTrustScore,
        confidenceScore,
      },
    };
  });
  
  // Sort by score (descending), then by evidence_id for deterministic tie-breaking
  ranked.sort((a, b) => {
    if (Math.abs(a.score - b.score) < 1e-10) {
      // Scores are effectively equal, use evidence_id for deterministic ordering
      return a.evidence.evidence_id.localeCompare(b.evidence.evidence_id);
    }
    return b.score - a.score; // Higher score first
  });
  
  return ranked;
}

/**
 * Select evidence items based on ranking and policy
 */
export function selectEvidenceItems(
  ranked: RankedEvidence[],
  policy?: RankingPolicy
): EvidenceRef[] {
  if (!policy || !policy.max_evidence_items) {
    // No selection policy: return all ranked items
    return ranked.map((r) => r.evidence);
  }
  
  const maxItems = policy.max_evidence_items;
  const minProviderDiversity = policy.min_provider_diversity;
  
  // If no provider diversity requirement, just take top N
  if (!minProviderDiversity || minProviderDiversity <= 1) {
    return ranked.slice(0, maxItems).map((r) => r.evidence);
  }
  
  // Enforce provider diversity: ensure at least minProviderDiversity providers
  const selected: EvidenceRef[] = [];
  const providerCounts = new Map<string, number>();
  const selectedIds = new Set<string>();
  
  // First pass: select items prioritizing diversity
  for (const rankedItem of ranked) {
    if (selected.length >= maxItems) {
      break;
    }
    
    const provider = rankedItem.evidence.provenance.provider || "unknown";
    const uniqueProviders = new Set(providerCounts.keys());
    const needsDiversity = uniqueProviders.size < minProviderDiversity;
    
    // Add if:
    // 1. We haven't reached max items, AND
    // 2. Either we don't need diversity, OR this provider adds diversity, OR we already have enough diversity
    if (
      !selectedIds.has(rankedItem.evidence.evidence_id) &&
      (!needsDiversity || !uniqueProviders.has(provider) || uniqueProviders.size >= minProviderDiversity)
    ) {
      selected.push(rankedItem.evidence);
      selectedIds.add(rankedItem.evidence.evidence_id);
      providerCounts.set(provider, (providerCounts.get(provider) || 0) + 1);
    }
  }
  
  // Second pass: if we still need diversity and have room, add more diverse providers
  const uniqueProviders = new Set(providerCounts.keys());
  if (uniqueProviders.size < minProviderDiversity && selected.length < maxItems) {
    // Look for items from providers we haven't selected yet
    for (const rankedItem of ranked) {
      if (selected.length >= maxItems) {
        break;
      }
      
      const provider = rankedItem.evidence.provenance.provider || "unknown";
      if (!selectedIds.has(rankedItem.evidence.evidence_id) && !uniqueProviders.has(provider)) {
        selected.push(rankedItem.evidence);
        selectedIds.add(rankedItem.evidence.evidence_id);
        providerCounts.set(provider, (providerCounts.get(provider) || 0) + 1);
        uniqueProviders.add(provider);
      }
    }
  }
  
  // Sort selected items by original rank (maintain deterministic order)
  const orderedSelected: EvidenceRef[] = [];
  for (const rankedItem of ranked) {
    if (selectedIds.has(rankedItem.evidence.evidence_id)) {
      orderedSelected.push(rankedItem.evidence);
    }
  }
  
  return orderedSelected;
}
