import { describe, it, expect } from "vitest";
import { buildDeterministicDecisionSupport } from "../src/decision-support.js";

describe("buildDeterministicDecisionSupport", () => {
  it("emits deterministic options with a single recommended choice", () => {
    const result = buildDeterministicDecisionSupport({
      positions: [
        {
          stance_id: "pro",
          stance: "PROPONENT",
          confidence: { overall: 4 },
          steelman: { key_claims: [{ claim_id: "c1", supported_by: ["ev1"] }] },
          vulnerabilities: { disconfirming_evidence_needed: ["x"] },
        },
        {
          stance_id: "con",
          stance: "DEVILS_ADVOCATE",
          confidence: { overall: 2 },
          steelman: { key_claims: [{ claim_id: "c2", supported_by: ["ev2"] }] },
          vulnerabilities: {},
        },
      ],
      synthesis: { cruxes: [{ hinge_id: "h1" }] },
      scorecard: {
        position_scores: [
          { stance_id: "pro", overall: 80 },
          { stance_id: "con", overall: 55 },
        ],
      },
      tournament: {
        rankings: [
          { stance_id: "pro", win_rate: 1, confidence_interval: { low: 0.6, high: 0.9 } },
          { stance_id: "con", win_rate: 0, confidence_interval: { low: 0.1, high: 0.4 } },
        ],
      },
      computedAt: "2026-01-01T00:00:00.000Z",
    });

    expect(result.version).toBe("decision_support.v1");
    expect(result.computed_at).toBe("2026-01-01T00:00:00.000Z");
    expect(result.options.length).toBe(2);
    expect(result.options.filter((o) => o.recommended)).toHaveLength(1);
    expect(result.options[0]?.links.crux_ids).toContain("h1");
  });
});
