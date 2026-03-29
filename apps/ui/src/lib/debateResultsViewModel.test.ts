import { describe, it, expect } from "vitest";
import {
  buildDebateResultsViewModel,
  getPositionStableKey,
  getPositionsFromBundle,
} from "./debateResultsViewModel";
import { createMockBundle } from "@/mocks/data";
import type { Position } from "./types";

describe("debateResultsViewModel", () => {
  it("builds a consistent model from mock bundle", () => {
    const bundle = createMockBundle("test-session-abc12345");
    const vm = buildDebateResultsViewModel(bundle);
    expect(vm.positions.length).toBeGreaterThanOrEqual(2);
    expect(vm.synthesis?.minimal_answer).toBeDefined();
    expect(getPositionsFromBundle(bundle)).toEqual(vm.positions);
  });

  it("returns empty model for null bundle", () => {
    const vm = buildDebateResultsViewModel(null);
    expect(vm.positions).toEqual([]);
    expect(vm.synthesis).toBeNull();
    expect(vm.expectedTournament).toBe(false);
  });

  it("getPositionStableKey prefers stance_id", () => {
    const p = { stance: "PROPONENT", stance_id: "s1" } as unknown as Position;
    expect(getPositionStableKey(p, 0)).toBe("stance_id:s1");
  });

  it("extracts claim evidence diagnostics and expected flag", () => {
    const bundle = createMockBundle("test-session-claims");
    (bundle.display as Record<string, unknown>).expected_claim_evidence_diagnostics = true;
    const debateOutput = (bundle.debate?.debate_output ?? {}) as Record<string, unknown>;
    debateOutput.claim_evidence_diagnostics = [
      {
        claim_id: "claim_1",
        evidence_strength_score: 88,
        grade: "B",
        dimensions: {
          source_quality: 85,
          recency_score: 80,
          corroboration_count: 2,
          conflict_flags_count: 0,
          citation_integrity: 90,
          coverage: 84,
        },
        supporting_evidence_ids: ["ev_1"],
        conflicting_evidence_ids: [],
        missing_evidence_notes: [],
      },
    ];
    if (bundle.debate?.debate_output) {
      (bundle.debate.debate_output as Record<string, unknown>).claim_evidence_diagnostics =
        debateOutput.claim_evidence_diagnostics;
    }
    const vm = buildDebateResultsViewModel(bundle);
    expect(vm.expectedClaimEvidenceDiagnostics).toBe(true);
    expect(vm.claimEvidenceDiagnostics?.[0]?.claim_id).toBe("claim_1");
  });

  it("extracts scenario simulator payload and expected flag", () => {
    const bundle = createMockBundle("test-session-sim");
    (bundle.display as Record<string, unknown>).expected_scenario_simulator = true;
    if (bundle.debate?.debate_output) {
      (bundle.debate.debate_output as Record<string, unknown>).simulation_model = {
        assumptions: [{ id: "a1", label: "A1", default_state: "on", confidence: 0.6 }],
        cruxes: [{ id: "c1", label: "C1", states: ["supports", "uncertain", "opposes"], default_state: "uncertain" }],
        dependency_edges: [],
        base_outcomes: { option_ordering: ["opt_1"], option_confidence: [{ option_id: "opt_1", confidence: 0.7 }] },
        delta_projection: [],
      };
    }
    const vm = buildDebateResultsViewModel(bundle);
    expect(vm.expectedScenarioSimulator).toBe(true);
    expect(vm.scenarioSimulator?.assumptions?.[0]?.id).toBe("a1");
  });
});
