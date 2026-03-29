import { describe, expect, it } from "vitest";
import { validateScenarioSimulatorContract } from "./validation";

function makeValidBundle() {
  return {
    debate: {
      debate_output: {
        simulation_model: {
          assumptions: [{ id: "a1", label: "Assumption 1", default_state: "on", confidence: 0.6 }],
          cruxes: [{ id: "c1", label: "Crux 1", states: ["supports", "uncertain", "opposes"], default_state: "uncertain" }],
          dependency_edges: [{ from_type: "assumption", from_id: "a1", to_type: "ranking", to_id: "global_ranking", weight: 0.3 }],
          base_outcomes: { option_ordering: ["opt_1"], option_confidence: [{ option_id: "opt_1", confidence: 0.7 }] },
          delta_projection: [],
        },
      },
    },
  };
}

describe("validateScenarioSimulatorContract", () => {
  it("passes for valid payload", () => {
    const result = validateScenarioSimulatorContract(makeValidBundle());
    expect(result.valid).toBe(true);
  });

  it("fails when expected payload is missing", () => {
    const result = validateScenarioSimulatorContract({
      display: { expected_scenario_simulator: true },
      debate: { debate_output: {} },
    });
    expect(result.valid).toBe(false);
  });

  it("fails when required arrays are malformed", () => {
    const invalid = makeValidBundle() as Record<string, unknown>;
    ((invalid.debate as { debate_output: { simulation_model: Record<string, unknown> } }).debate_output.simulation_model).assumptions = "bad";
    const result = validateScenarioSimulatorContract(invalid);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.path.includes("/assumptions"))).toBe(true);
  });
});
