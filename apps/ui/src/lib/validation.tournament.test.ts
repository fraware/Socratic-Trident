import { describe, it, expect } from "vitest";
import { validateTournamentContract } from "./validation";

function makeValidTournamentBundle() {
  return {
    debate: {
      debate_output: {
        tournament: {
          version: "tournament.v1",
          method: "round_robin_small_n",
          rankings: [
            {
              stance_id: "proponent_position",
              rank: 1,
              wins: 1,
              losses: 0,
              ties: 0,
              win_rate: 1,
              total_score: 0.8,
              average_confidence: 0.8,
              confidence_interval: { low: 0.52, high: 0.99 },
              stability: "low",
              sub_scores: {
                coherence: 0.8,
                evidence_grounding: 0.8,
                counterargument_handling: 0.8,
                epistemic_humility: 0.8,
                quality: 0.8,
              },
              evidence_warnings: [],
            },
          ],
          matches: [
            {
              position_a_id: "proponent_position",
              position_b_id: "devils_advocate_position",
              winner: "a",
              round: 1,
              rationale: "A wins",
              confidence: 0.8,
              judge_metadata: {
                method: "heuristic",
                timestamp: new Date().toISOString(),
                calibration: "fallback",
                basis: ["evidence quality"],
              },
            },
          ],
          metadata: {
            timestamp: new Date().toISOString(),
            total_matches: 1,
            positions_count: 2,
            tie_break_order: ["win_rate", "total_score", "average_confidence"],
            min_recommended_matches: 3,
            rank_stability: "sensitive",
            diversity_score: 0.4,
            stance_collapse_risk: "medium",
            robustness_pass: {
              shuffled_pairings_run: false,
              stable: false,
            },
          },
        },
      },
    },
  };
}

describe("validateTournamentContract", () => {
  it("passes for a valid tournament payload", () => {
    const result = validateTournamentContract(makeValidTournamentBundle());
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it("fails when expected tournament is missing", () => {
    const result = validateTournamentContract({
      display: { expected_tournament: true },
      debate: { debate_output: {} },
    });
    expect(result.valid).toBe(false);
    expect(result.errors[0]?.path).toContain("tournament");
  });

  it("fails when required nested fields are missing", () => {
    const invalid = makeValidTournamentBundle();
    delete (invalid.debate.debate_output.tournament.matches[0] as { round?: number }).round;
    const result = validateTournamentContract(invalid);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.path.includes("/matches/0/round"))).toBe(true);
  });
});

