/**
 * Tests for tournament selection.
 */

import { describe, it, expect } from "vitest";
import { tournamentSelect, type TournamentMethod } from "../src/tournament.js";
import type { PositionForJudge } from "../src/types.js";
import type { PairwiseContext } from "../src/pairwise.js";

// Mock positions for testing
function createMockPosition(stanceId: string, thesis: string, evidenceCount: number = 3): PositionForJudge {
  return {
    stance_id: stanceId,
    stance: "PROPONENT" as const,
    model_ref: {
      provider: "stub",
      model: "stub-model"
    },
    thesis,
    steelman: {
      argument_md: `Argument for ${thesis}`,
      key_claims: Array.from({ length: 3 }, (_, i) => ({
        claim_id: `claim_${stanceId}_${i}`,
        text: `Claim ${i} for ${thesis}`,
        supported_by: Array.from({ length: evidenceCount }, (_, j) => `ev_${stanceId}_${j}`),
        attacked_by: [],
        assumptions: [],
        uncertainty_note: i === 0 ? "Some uncertainty" : null
      })),
      best_supporting_evidence: Array.from({ length: evidenceCount }, (_, i) => `ev_${stanceId}_${i}`)
    },
    vulnerabilities: {
      best_counterarguments: ["counter1", "counter2"],
      disconfirming_evidence_needed: ["disconfirm1"],
      known_failure_modes: ["failure1"]
    },
    evidence: [],
    confidence: {
      overall: 3,
      calibration_note: "Moderate confidence"
    },
    safety: {
      policy_flags: []
    }
  };
}

const mockContext: PairwiseContext = {
  query: "Test query"
};

describe("tournamentSelect", () => {
  it("returns empty tournament for single position", async () => {
    const positions = [createMockPosition("pos1", "Thesis 1")];
    const result = await tournamentSelect(positions, undefined, "round_robin_small_n", mockContext);

    expect(result.rankings.length).toBe(1);
    expect(result.matches.length).toBe(0);
    expect(result.metadata.positions_count).toBe(1);
    expect(result.metadata.total_matches).toBe(0);
  });

  it("runs round-robin tournament deterministically", async () => {
    const positions = [
      createMockPosition("pos1", "Thesis 1", 5), // More evidence
      createMockPosition("pos2", "Thesis 2", 2)  // Less evidence
    ];

    const result1 = await tournamentSelect(positions, undefined, "round_robin_small_n", mockContext);
    const result2 = await tournamentSelect(positions, undefined, "round_robin_small_n", mockContext);

    // Should be deterministic (heuristic mode)
    expect(result1.rankings.length).toBe(2);
    expect(result2.rankings.length).toBe(2);
    expect(result1.rankings[0].stance_id).toBe(result2.rankings[0].stance_id);
    expect(result1.matches.length).toBe(1);
    expect(result2.matches.length).toBe(1);
  });

  it("produces correct number of matches for round-robin", async () => {
    const positions = [
      createMockPosition("pos1", "Thesis 1"),
      createMockPosition("pos2", "Thesis 2"),
      createMockPosition("pos3", "Thesis 3")
    ];

    const result = await tournamentSelect(positions, undefined, "round_robin_small_n", mockContext);

    // Round-robin: n*(n-1)/2 matches for n positions
    expect(result.matches.length).toBe(3); // 3*2/2 = 3
    expect(result.rankings.length).toBe(3);
  });

  it("selects top k positions when k is specified", async () => {
    const positions = [
      createMockPosition("pos1", "Thesis 1", 5),
      createMockPosition("pos2", "Thesis 2", 3),
      createMockPosition("pos3", "Thesis 3", 2)
    ];

    const result = await tournamentSelect(positions, 2, "round_robin_small_n", mockContext);

    expect(result.rankings.length).toBe(2);
    expect(result.metadata.positions_count).toBe(3);
  });

  it("runs swiss tournament", async () => {
    const positions = [
      createMockPosition("pos1", "Thesis 1"),
      createMockPosition("pos2", "Thesis 2"),
      createMockPosition("pos3", "Thesis 3"),
      createMockPosition("pos4", "Thesis 4")
    ];

    const result = await tournamentSelect(positions, undefined, "swiss", mockContext);

    expect(result.method).toBe("swiss");
    expect(result.rankings.length).toBe(4);
    expect(result.matches.length).toBeGreaterThan(0);
  });

  it("runs single-elimination tournament", async () => {
    const positions = [
      createMockPosition("pos1", "Thesis 1"),
      createMockPosition("pos2", "Thesis 2"),
      createMockPosition("pos3", "Thesis 3"),
      createMockPosition("pos4", "Thesis 4")
    ];

    const result = await tournamentSelect(positions, undefined, "single_elim", mockContext);

    expect(result.method).toBe("single_elim");
    expect(result.rankings.length).toBe(4);
    expect(result.matches.length).toBeGreaterThan(0);
  });

  it("produces valid rankings with win/loss/ties", async () => {
    const positions = [
      createMockPosition("pos1", "Thesis 1", 5),
      createMockPosition("pos2", "Thesis 2", 2)
    ];

    const result = await tournamentSelect(positions, undefined, "round_robin_small_n", mockContext);

    expect(result.rankings.length).toBe(2);
    for (const ranking of result.rankings) {
      expect(ranking.rank).toBeGreaterThan(0);
      expect(ranking.wins).toBeGreaterThanOrEqual(0);
      expect(ranking.losses).toBeGreaterThanOrEqual(0);
      expect(ranking.ties).toBeGreaterThanOrEqual(0);
      expect(ranking.win_rate).toBeGreaterThanOrEqual(0);
      expect(ranking.win_rate).toBeLessThanOrEqual(1);
      expect(ranking.average_confidence).toBeGreaterThanOrEqual(0);
      expect(ranking.average_confidence).toBeLessThanOrEqual(1);
    }
  });

  it("produces valid match results", async () => {
    const positions = [
      createMockPosition("pos1", "Thesis 1"),
      createMockPosition("pos2", "Thesis 2")
    ];

    const result = await tournamentSelect(positions, undefined, "round_robin_small_n", mockContext);

    expect(result.matches.length).toBe(1);
    const match = result.matches[0];
    expect(match.position_a_id).toBeDefined();
    expect(match.position_b_id).toBeDefined();
    expect(["a", "b", "tie"]).toContain(match.winner);
    expect(match.result.confidence).toBeGreaterThanOrEqual(0);
    expect(match.result.confidence).toBeLessThanOrEqual(1);
    expect(match.result.rationale.length).toBeGreaterThan(0);
    expect(["llm", "heuristic"]).toContain(match.result.judge_metadata.method);
  });
});
