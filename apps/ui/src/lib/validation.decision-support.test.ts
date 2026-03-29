import { describe, it, expect } from "vitest";
import { validateDecisionSupportContract } from "./validation";

function makeValidBundle() {
  return {
    debate: {
      debate_output: {
        decision_support: {
          version: "decision_support.v1",
          computed_at: new Date().toISOString(),
          options: [
            {
              id: "opt_1",
              title: "Option 1",
              recommended: true,
              expected_upside: { text: "Upside", score_0_100: 70 },
              expected_downside: { text: "Downside", score_0_100: 30 },
              time_to_impact: "medium",
              reversibility: "high",
              cost_level: "low",
              confidence_band: "mid",
              confidence_interval: { low: 0.5, high: 0.8 },
              preconditions: [],
              kill_criteria: [],
              links: { claim_ids: [], crux_ids: [], evidence_ids: [] },
            },
          ],
        },
      },
    },
  };
}

describe("validateDecisionSupportContract", () => {
  it("passes for valid payload", () => {
    const result = validateDecisionSupportContract(makeValidBundle());
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it("fails when expected payload is missing", () => {
    const result = validateDecisionSupportContract({
      display: { expected_decision_support: true },
      debate: { debate_output: {} },
    });
    expect(result.valid).toBe(false);
    expect(result.errors[0]?.path).toContain("decision_support");
  });

  it("fails when required option links are missing", () => {
    const invalid = makeValidBundle() as Record<string, unknown>;
    const options = ((invalid.debate as { debate_output: { decision_support: { options: unknown[] } } })
      .debate_output.decision_support.options);
    delete (options[0] as Record<string, unknown>).links;
    const result = validateDecisionSupportContract(invalid);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.path.includes("/options/0/links"))).toBe(true);
  });
});
