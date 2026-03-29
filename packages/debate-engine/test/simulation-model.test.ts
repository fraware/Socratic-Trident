import { describe, expect, it } from "vitest";
import { buildSimulationModel } from "../src/simulation-model.js";
import type { ArgumentGraph, Position, Synthesis } from "../src/types.js";

describe("buildSimulationModel", () => {
  it("builds deterministic simulation payload with required structures", () => {
    const positions = [
      {
        stance_id: "pro",
        stance: "PROPONENT",
        steelman: { key_claims: [{ assumptions: ["assumption_a"], claim_id: "claim_1", supported_by: ["ev_1"] }] },
      },
    ] as unknown as Position[];
    const synthesis = {
      cruxes: [{ hinge_id: "crux_1", description: "Main crux" }],
    } as unknown as Synthesis;
    const argumentGraph = {
      version: "argument_graph.v1",
      nodes: [
        { id: "a_node", kind: "assumption", position_id: "pro", assumption_id: "assumption_a", assumption_text: "A" },
        { id: "c_node", kind: "claim", position_id: "pro", claim_id: "claim_1", claim_text: "C", claim_type: "factual", claim_strength: "high", evidence_ids: ["ev_1"], has_uncertainty_marker: false, assumptions: ["assumption_a"] },
      ],
      edges: [{ from: "a_node", to: "c_node", kind: "depends_on" }],
    } as unknown as ArgumentGraph;
    const decisionSupport = {
      version: "decision_support.v1",
      computed_at: new Date().toISOString(),
      options: [
        {
          id: "opt_pro",
          title: "Pro",
          recommended: true,
          expected_upside: { text: "u", score_0_100: 80 },
          expected_downside: { text: "d", score_0_100: 30 },
          time_to_impact: "medium",
          reversibility: "medium",
          cost_level: "medium",
          confidence_band: "mid",
          confidence_interval: { low: 0.6, high: 0.8 },
          preconditions: [],
          kill_criteria: [],
          links: { claim_ids: ["claim_1"], crux_ids: ["crux_1"], evidence_ids: ["ev_1"] },
        },
      ],
    } as const;

    const model = buildSimulationModel({ positions, synthesis, argumentGraph, decisionSupport });
    expect(Array.isArray(model.assumptions)).toBe(true);
    expect(Array.isArray(model.cruxes)).toBe(true);
    expect(Array.isArray(model.dependency_edges)).toBe(true);
    expect(Array.isArray(model.delta_projection)).toBe(true);
    expect(model.base_outcomes.option_ordering[0]).toBe("opt_pro");
  });
});
