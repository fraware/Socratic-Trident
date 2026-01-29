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
}

export interface TournamentResult {
  method: TournamentMethod;
  rankings: TournamentRanking[];
  matches: TournamentMatch[];
  metadata: {
    timestamp: string;
    total_matches: number;
    positions_count: number;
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
      average_confidence: 0
    }));

    return {
      method,
      rankings,
      matches: [],
      metadata: {
        timestamp: new Date().toISOString(),
        total_matches: 0,
        positions_count: positions.length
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
      positions_count: positions.length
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
  for (let i = 0; i < positions.length; i++) {
    for (let j = i + 1; j < positions.length; j++) {
      const posA = positions[i];
      const posB = positions[j];
      if (posA === undefined || posB === undefined) continue;

      const result = await comparePositionsPairwise(posA, posB, context, options);
      
      matches.push({
        position_a_id: posA.stance_id,
        position_b_id: posB.stance_id,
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

  // Build rankings
  const rankings: TournamentRanking[] = Array.from(stats.entries()).map(([stanceId, stat]) => {
    const totalGames = stat.wins + stat.losses + stat.ties;
    const winRate = totalGames > 0 ? stat.wins / totalGames : 0;
    const avgConfidence = stat.matchCount > 0 ? stat.totalConfidence / stat.matchCount : 0;

    return {
      stance_id: stanceId,
      rank: 0, // Will be set after sorting
      wins: stat.wins,
      losses: stat.losses,
      ties: stat.ties,
      win_rate: winRate,
      total_score: stat.wins * avgConfidence, // Weighted by confidence
      average_confidence: avgConfidence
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

    return {
      stance_id: stanceId,
      rank: 0,
      wins: stat.wins,
      losses: stat.losses,
      ties: stat.ties,
      win_rate: winRate,
      total_score: stat.wins * avgConfidence,
      average_confidence: avgConfidence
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
  let roundNumber = 1;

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
    roundNumber++;
  }

  // Build rankings based on elimination order and stats
  const rankings: TournamentRanking[] = Array.from(stats.entries()).map(([stanceId, stat]) => {
    const totalGames = stat.wins + stat.losses + stat.ties;
    const winRate = totalGames > 0 ? stat.wins / totalGames : 0;
    const avgConfidence = stat.matchCount > 0 ? stat.totalConfidence / stat.matchCount : 0;

    return {
      stance_id: stanceId,
      rank: 0,
      wins: stat.wins,
      losses: stat.losses,
      ties: stat.ties,
      win_rate: winRate,
      total_score: stat.wins * avgConfidence,
      average_confidence: avgConfidence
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
