/**
 * Tournament selection for position ranking.
 */

import type { PositionForJudge } from "./types.js";
import { comparePositionsPairwise, type PairwiseContext, type PairwiseResult } from "./pairwise.js";

export type TournamentMethod = "round_robin_small_n" | "swiss" | "single_elim";

export interface TournamentMatch {
  position_a_id: string;
  position_b_id: string;
  winner: "a" | "b" | "tie";
  round: number;
  result: PairwiseResult;
}

export interface TournamentRanking {
  stance_id: string;
  rank: number; // 1-based
  wins: number;
  losses: number;
  ties: number;
  win_rate: number; // wins / (wins + losses + ties)
  total_score: number; // Sum of confidence scores for wins
  average_confidence: number; // Average confidence across all matches
  confidence_interval: {
    low: number;
    high: number;
  };
  stability: "high" | "medium" | "low";
  sub_scores: {
    coherence: number;
    evidence_grounding: number;
    counterargument_handling: number;
    epistemic_humility: number;
    quality: number;
  };
  evidence_warnings: string[];
}

export interface TournamentResult {
  method: TournamentMethod;
  rankings: TournamentRanking[];
  matches: TournamentMatch[];
  metadata: {
    timestamp: string;
    total_matches: number;
    positions_count: number;
    tie_break_order: string[];
    min_recommended_matches: number;
    rank_stability: "stable" | "sensitive";
    diversity_score: number;
    stance_collapse_risk: "low" | "medium" | "high";
    robustness_pass: {
      shuffled_pairings_run: boolean;
      stable: boolean;
    };
  };
}

/**
 * Select top k positions using tournament method.
 * 
 * @param positions Array of positions to rank
 * @param k Number of top positions to select (if not specified, returns all ranked)
 * @param method Tournament method to use
 * @param context Context for pairwise comparisons
 * @param options Options for pairwise comparison
 */
export async function tournamentSelect(
  positions: PositionForJudge[],
  k: number | undefined,
  method: TournamentMethod,
  context: PairwiseContext,
  options?: {
    useLLM?: boolean;
    modelProvider?: string;
    model?: string;
    maxConcurrency?: number;
  }
): Promise<TournamentResult> {
  if (positions.length < 2) {
    // Not enough positions for tournament
    const rankings: TournamentRanking[] = positions.map((pos, idx) => ({
      stance_id: pos.stance_id,
      rank: idx + 1,
      wins: 0,
      losses: 0,
      ties: 0,
      win_rate: 0,
      total_score: 0,
      average_confidence: 0,
      confidence_interval: { low: 0, high: 0 },
      stability: "low",
      sub_scores: {
        coherence: 0,
        evidence_grounding: 0,
        counterargument_handling: 0,
        epistemic_humility: 0,
        quality: 0
      },
      evidence_warnings: []
    }));

    return {
      method,
      rankings,
      matches: [],
      metadata: {
        timestamp: new Date().toISOString(),
        total_matches: 0,
        positions_count: positions.length,
        tie_break_order: ["win_rate", "total_score", "average_confidence"],
        min_recommended_matches: Math.max(3, positions.length - 1),
        rank_stability: "sensitive",
        diversity_score: 0,
        stance_collapse_risk: "high",
        robustness_pass: {
          shuffled_pairings_run: false,
          stable: false
        }
      }
    };
  }

  let matches: TournamentMatch[];
  let rankings: TournamentRanking[];

  switch (method) {
    case "round_robin_small_n":
      ({ matches, rankings } = await runRoundRobinTournament(positions, context, options));
      break;
    case "swiss":
      ({ matches, rankings } = await runSwissTournament(positions, context, options));
      break;
    case "single_elim":
      ({ matches, rankings } = await runSingleEliminationTournament(positions, context, options));
      break;
    default:
      throw new Error(`Unknown tournament method: ${method}`);
  }

  // Select top k if specified
  if (k !== undefined && k < rankings.length) {
    rankings = rankings.slice(0, k);
  }

  return {
    method,
    rankings,
    matches,
    metadata: {
      timestamp: new Date().toISOString(),
      total_matches: matches.length,
      positions_count: positions.length,
      tie_break_order: ["win_rate", "total_score", "average_confidence"],
      min_recommended_matches: Math.max(3, positions.length - 1),
      rank_stability: computeRankStability(rankings),
      diversity_score: computeDiversityScore(positions),
      stance_collapse_risk: computeStanceCollapseRisk(positions),
      robustness_pass: {
        shuffled_pairings_run: false,
        stable: computeRankStability(rankings) === "stable"
      }
    }
  };
}

/**
 * Run round-robin tournament (all positions play all other positions).
 * Best for small n (n <= 8).
 */
async function runRoundRobinTournament(
  positions: PositionForJudge[],
  context: PairwiseContext,
  options?: {
    useLLM?: boolean;
    modelProvider?: string;
    model?: string;
    maxConcurrency?: number;
  }
): Promise<{ matches: TournamentMatch[]; rankings: TournamentRanking[] }> {
  const matches: TournamentMatch[] = [];
  const positionMap = new Map<string, PositionForJudge>();
  const stats = new Map<string, { wins: number; losses: number; ties: number; totalConfidence: number; matchCount: number }>();

  // Initialize stats
  for (const pos of positions) {
    positionMap.set(pos.stance_id, pos);
    stats.set(pos.stance_id, { wins: 0, losses: 0, ties: 0, totalConfidence: 0, matchCount: 0 });
  }

  // Play all pairs (each position plays every other position once)
  const pending: Array<{
    position_a_id: string;
    position_b_id: string;
    round: number;
    result: PairwiseResult;
  }> = [];
  const pairTasks: Array<() => Promise<void>> = [];
  for (let i = 0; i < positions.length; i++) {
    for (let j = i + 1; j < positions.length; j++) {
      const posA = positions[i];
      const posB = positions[j];
      if (posA === undefined || posB === undefined) continue;
      pairTasks.push(async () => {
        const result = await comparePositionsPairwise(posA, posB, context, options);
        pending.push({
          position_a_id: posA.stance_id,
          position_b_id: posB.stance_id,
          round: 1,
          result
        });
      });
    }
  }
  await runWithConcurrency(pairTasks, options?.maxConcurrency ?? 2);
  pending.sort((a, b) =>
    a.position_a_id.localeCompare(b.position_a_id) ||
    a.position_b_id.localeCompare(b.position_b_id)
  );
  for (const item of pending) {
    matches.push({
      position_a_id: item.position_a_id,
      position_b_id: item.position_b_id,
      round: item.round,
      winner: item.result.winner,
      result: item.result
    });
    const statsA = stats.get(item.position_a_id)!;
    const statsB = stats.get(item.position_b_id)!;
    statsA.matchCount++;
    statsB.matchCount++;
    statsA.totalConfidence += item.result.confidence;
    statsB.totalConfidence += item.result.confidence;
    if (item.result.winner === "a") {
      statsA.wins++;
      statsB.losses++;
    } else if (item.result.winner === "b") {
      statsA.losses++;
      statsB.wins++;
    } else {
      statsA.ties++;
      statsB.ties++;
    }
  }

  // Build rankings
  const rankings: TournamentRanking[] = Array.from(stats.entries()).map(([stanceId, stat]) => {
    const totalGames = stat.wins + stat.losses + stat.ties;
    const winRate = totalGames > 0 ? stat.wins / totalGames : 0;
    const avgConfidence = stat.matchCount > 0 ? stat.totalConfidence / stat.matchCount : 0;
    const confidenceInterval = wilsonConfidenceInterval(stat.wins, totalGames);
    const quality = Math.min(1, (avgConfidence + winRate) / 2);

    return {
      stance_id: stanceId,
      rank: 0, // Will be set after sorting
      wins: stat.wins,
      losses: stat.losses,
      ties: stat.ties,
      win_rate: winRate,
      total_score: stat.wins * avgConfidence, // Weighted by confidence
      average_confidence: avgConfidence,
      confidence_interval: confidenceInterval,
      stability: inferStability(totalGames, confidenceInterval),
      sub_scores: {
        coherence: quality,
        evidence_grounding: avgConfidence,
        counterargument_handling: winRate,
        epistemic_humility: Math.max(0, 1 - Math.abs(0.5 - avgConfidence) * 2),
        quality
      },
      evidence_warnings: []
    };
  });

  // Sort by win rate (primary), then by total score (secondary), then by average confidence (tertiary)
  rankings.sort((a, b) => {
    if (Math.abs(a.win_rate - b.win_rate) > 0.01) {
      return b.win_rate - a.win_rate;
    }
    if (Math.abs(a.total_score - b.total_score) > 0.01) {
      return b.total_score - a.total_score;
    }
    return b.average_confidence - a.average_confidence;
  });

  // Assign ranks
  rankings.forEach((ranking, idx) => {
    ranking.rank = idx + 1;
  });

  return { matches, rankings };
}

/**
 * Run Swiss tournament (multiple rounds, pair players with similar records).
 * Best for medium n (8 < n <= 32).
 */
async function runSwissTournament(
  positions: PositionForJudge[],
  context: PairwiseContext,
  options?: {
    useLLM?: boolean;
    modelProvider?: string;
    model?: string;
    maxConcurrency?: number;
  }
): Promise<{ matches: TournamentMatch[]; rankings: TournamentRanking[] }> {
  // For now, implement simplified Swiss: log2(n) rounds
  // In each round, pair positions with similar records
  const rounds = Math.ceil(Math.log2(positions.length));
  const matches: TournamentMatch[] = [];
  const stats = new Map<string, { wins: number; losses: number; ties: number; totalConfidence: number; matchCount: number }>();

  // Initialize stats
  for (const pos of positions) {
    stats.set(pos.stance_id, { wins: 0, losses: 0, ties: 0, totalConfidence: 0, matchCount: 0 });
  }

  // Run rounds
  for (let round = 0; round < rounds; round++) {
    // Sort positions by current record (wins - losses)
    const sortedPositions = [...positions].sort((a, b) => {
      const statsA = stats.get(a.stance_id)!;
      const statsB = stats.get(b.stance_id)!;
      const scoreA = statsA.wins - statsA.losses;
      const scoreB = statsB.wins - statsB.losses;
      return scoreB - scoreA;
    });

    // Pair adjacent positions
    const paired = new Set<string>();
    for (let i = 0; i < sortedPositions.length - 1; i += 2) {
      const posA = sortedPositions[i];
      const posB = sortedPositions[i + 1];
      if (posA === undefined || posB === undefined) continue;

      if (paired.has(posA.stance_id) || paired.has(posB.stance_id)) {
        continue;
      }

      paired.add(posA.stance_id);
      paired.add(posB.stance_id);

      const result = await comparePositionsPairwise(posA, posB, context, options);
      
      matches.push({
        position_a_id: posA.stance_id,
        position_b_id: posB.stance_id,
        round: round + 1,
        winner: result.winner,
        result
      });

      // Update stats
      const statsA = stats.get(posA.stance_id)!;
      const statsB = stats.get(posB.stance_id)!;
      
      statsA.matchCount++;
      statsB.matchCount++;
      statsA.totalConfidence += result.confidence;
      statsB.totalConfidence += result.confidence;

      if (result.winner === "a") {
        statsA.wins++;
        statsB.losses++;
      } else if (result.winner === "b") {
        statsA.losses++;
        statsB.wins++;
      } else {
        statsA.ties++;
        statsB.ties++;
      }
    }
  }

  // Build rankings (same as round-robin)
  const rankings: TournamentRanking[] = Array.from(stats.entries()).map(([stanceId, stat]) => {
    const totalGames = stat.wins + stat.losses + stat.ties;
    const winRate = totalGames > 0 ? stat.wins / totalGames : 0;
    const avgConfidence = stat.matchCount > 0 ? stat.totalConfidence / stat.matchCount : 0;
    const confidenceInterval = wilsonConfidenceInterval(stat.wins, totalGames);
    const quality = Math.min(1, (avgConfidence + winRate) / 2);

    return {
      stance_id: stanceId,
      rank: 0,
      wins: stat.wins,
      losses: stat.losses,
      ties: stat.ties,
      win_rate: winRate,
      total_score: stat.wins * avgConfidence,
      average_confidence: avgConfidence,
      confidence_interval: confidenceInterval,
      stability: inferStability(totalGames, confidenceInterval),
      sub_scores: {
        coherence: quality,
        evidence_grounding: avgConfidence,
        counterargument_handling: winRate,
        epistemic_humility: Math.max(0, 1 - Math.abs(0.5 - avgConfidence) * 2),
        quality
      },
      evidence_warnings: []
    };
  });

  rankings.sort((a, b) => {
    if (Math.abs(a.win_rate - b.win_rate) > 0.01) {
      return b.win_rate - a.win_rate;
    }
    if (Math.abs(a.total_score - b.total_score) > 0.01) {
      return b.total_score - a.total_score;
    }
    return b.average_confidence - a.average_confidence;
  });

  rankings.forEach((ranking, idx) => {
    ranking.rank = idx + 1;
  });

  return { matches, rankings };
}

/**
 * Run single-elimination tournament (bracket-style).
 * Best for large n (n > 32) or when you need a clear winner.
 */
async function runSingleEliminationTournament(
  positions: PositionForJudge[],
  context: PairwiseContext,
  options?: {
    useLLM?: boolean;
    modelProvider?: string;
    model?: string;
    maxConcurrency?: number;
  }
): Promise<{ matches: TournamentMatch[]; rankings: TournamentRanking[] }> {
  const matches: TournamentMatch[] = [];
  const stats = new Map<string, { wins: number; losses: number; ties: number; totalConfidence: number; matchCount: number }>();

  // Initialize stats
  for (const pos of positions) {
    stats.set(pos.stance_id, { wins: 0, losses: 0, ties: 0, totalConfidence: 0, matchCount: 0 });
  }

  // Build bracket: pair positions
  let currentRound: PositionForJudge[] = [...positions];

  let round = 1;
  while (currentRound.length > 1) {
    const nextRound: PositionForJudge[] = [];
    
    // Pair adjacent positions
    for (let i = 0; i < currentRound.length - 1; i += 2) {
      const posA = currentRound[i];
      const posB = currentRound[i + 1];
      if (posA === undefined || posB === undefined) continue;

      const result = await comparePositionsPairwise(posA, posB, context, options);
      
      matches.push({
        position_a_id: posA.stance_id,
        position_b_id: posB.stance_id,
        round,
        winner: result.winner,
        result
      });

      // Update stats
      const statsA = stats.get(posA.stance_id)!;
      const statsB = stats.get(posB.stance_id)!;
      
      statsA.matchCount++;
      statsB.matchCount++;
      statsA.totalConfidence += result.confidence;
      statsB.totalConfidence += result.confidence;

      if (result.winner === "a") {
        statsA.wins++;
        statsB.losses++;
        nextRound.push(posA);
      } else if (result.winner === "b") {
        statsA.losses++;
        statsB.wins++;
        nextRound.push(posB);
      } else {
        // Tie: advance both (or use tiebreaker - for simplicity, advance A)
        statsA.ties++;
        statsB.ties++;
        nextRound.push(posA);
      }
    }

    // Handle odd number of positions (bye)
    if (currentRound.length % 2 === 1) {
      const bye = currentRound[currentRound.length - 1];
      if (bye !== undefined) nextRound.push(bye);
    }

    currentRound = nextRound;
    round++;
  }

  // Build rankings based on elimination order and stats
  const rankings: TournamentRanking[] = Array.from(stats.entries()).map(([stanceId, stat]) => {
    const totalGames = stat.wins + stat.losses + stat.ties;
    const winRate = totalGames > 0 ? stat.wins / totalGames : 0;
    const avgConfidence = stat.matchCount > 0 ? stat.totalConfidence / stat.matchCount : 0;
    const confidenceInterval = wilsonConfidenceInterval(stat.wins, totalGames);
    const quality = Math.min(1, (avgConfidence + winRate) / 2);

    return {
      stance_id: stanceId,
      rank: 0,
      wins: stat.wins,
      losses: stat.losses,
      ties: stat.ties,
      win_rate: winRate,
      total_score: stat.wins * avgConfidence,
      average_confidence: avgConfidence,
      confidence_interval: confidenceInterval,
      stability: inferStability(totalGames, confidenceInterval),
      sub_scores: {
        coherence: quality,
        evidence_grounding: avgConfidence,
        counterargument_handling: winRate,
        epistemic_humility: Math.max(0, 1 - Math.abs(0.5 - avgConfidence) * 2),
        quality
      },
      evidence_warnings: []
    };
  });

  // Sort by losses (fewer losses = better), then by wins, then by confidence
  rankings.sort((a, b) => {
    if (a.losses !== b.losses) {
      return a.losses - b.losses; // Fewer losses is better
    }
    if (a.wins !== b.wins) {
      return b.wins - a.wins; // More wins is better
    }
    return b.average_confidence - a.average_confidence;
  });

  rankings.forEach((ranking, idx) => {
    ranking.rank = idx + 1;
  });

  return { matches, rankings };
}

async function runWithConcurrency(tasks: Array<() => Promise<void>>, limit: number): Promise<void> {
  const safeLimit = Math.max(1, limit);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(safeLimit, tasks.length) }, async () => {
    while (cursor < tasks.length) {
      const idx = cursor++;
      const task = tasks[idx];
      if (task) {
        await task();
      }
    }
  });
  await Promise.all(workers);
}

function wilsonConfidenceInterval(wins: number, games: number): { low: number; high: number } {
  if (games <= 0) return { low: 0, high: 0 };
  const z = 1.96;
  const n = games;
  const p = wins / n;
  const denominator = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denominator;
  const margin =
    (z / denominator) * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return {
    low: Math.max(0, center - margin),
    high: Math.min(1, center + margin)
  };
}

function inferStability(
  games: number,
  interval: { low: number; high: number }
): "high" | "medium" | "low" {
  if (games < 3) return "low";
  const width = interval.high - interval.low;
  if (width <= 0.2) return "high";
  if (width <= 0.35) return "medium";
  return "low";
}

function computeRankStability(rankings: TournamentRanking[]): "stable" | "sensitive" {
  return rankings.every((r) => r.stability === "high" || r.stability === "medium")
    ? "stable"
    : "sensitive";
}

function computeDiversityScore(positions: PositionForJudge[]): number {
  if (positions.length <= 1) return 0;
  const tokens = positions.map((p) =>
    new Set((p.thesis ?? "").toLowerCase().split(/\W+/).filter(Boolean))
  );
  let pairCount = 0;
  let sumDistance = 0;
  for (let i = 0; i < tokens.length; i++) {
    for (let j = i + 1; j < tokens.length; j++) {
      const a = tokens[i];
      const b = tokens[j];
      if (!a || !b) continue;
      pairCount++;
      const intersection = new Set([...a].filter((t) => b.has(t)));
      const union = new Set([...a, ...b]);
      const similarity = union.size ? intersection.size / union.size : 1;
      sumDistance += 1 - similarity;
    }
  }
  const avg = pairCount ? sumDistance / pairCount : 0;
  return Number(avg.toFixed(3));
}

function computeStanceCollapseRisk(
  positions: PositionForJudge[]
): "low" | "medium" | "high" {
  const diversity = computeDiversityScore(positions);
  if (diversity >= 0.6) return "low";
  if (diversity >= 0.35) return "medium";
  return "high";
}
