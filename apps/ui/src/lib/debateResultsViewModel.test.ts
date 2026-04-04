import { describe, it, expect } from "vitest";
import {
  buildDebateResultsViewModel,
  getPositionStableKey,
  getPositionsFromBundle,
  normalizePositionForDebateUi,
  normalizeSynthesisForDebateUi,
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

  it("normalizePositionForDebateUi maps nested steelman to flat argument and key_claims", () => {
    const pos = {
      stance: "DEVILS_ADVOCATE",
      steelman: {
        argument_md:
          "Long enough nested argument for the devil position to display in the card body.",
        key_claims: [{ text: "A substantive counter-claim text for the UI list." }],
      },
    } as unknown as Position;
    const out = normalizePositionForDebateUi(pos);
    expect(out.argument).toBe(
      "Long enough nested argument for the devil position to display in the card body."
    );
    expect(out.key_claims?.[0]?.text).toContain("counter-claim");
  });

  it("normalizePositionForDebateUi lifts thesis from nested extension when top-level missing", () => {
    const pos = {
      stance: "PROPONENT",
      thesis: "  Core claim in one line. ",
      steelman: { argument_md: "Body", key_claims: [] },
    } as unknown as Position;
    const out = normalizePositionForDebateUi(pos);
    expect(out.thesis).toBe("Core claim in one line.");
  });

  it("normalizePositionForDebateUi maps claim.statement to Claim.text", () => {
    const pos = {
      stance: "PROPONENT",
      key_claims: [{ statement: "Alternate field from some providers." }],
    } as unknown as Position;
    const out = normalizePositionForDebateUi(pos);
    expect(out.key_claims?.[0]?.text).toBe("Alternate field from some providers.");
  });

  it("normalizeSynthesisForDebateUi coalesces summary and open_questions into canonical fields", () => {
    const raw = {
      common_ground: [],
      cruxes: [],
      recommended_next_questions: [],
      decision_surface: { if_assumption_A_then: "a", if_assumption_not_A_then: "b" },
      minimal_answer: "",
      summary: "Executive answer from model.",
      open_questions: ["First follow-up"],
    } as unknown as import("./types").Synthesis;
    const out = normalizeSynthesisForDebateUi(raw);
    expect(out?.minimal_answer).toBe("Executive answer from model.");
    expect(out?.next_questions).toContain("First follow-up");
  });

  it("normalizeSynthesisForDebateUi fills common_ground from areas_of_agreement", () => {
    const raw = {
      cruxes: [],
      recommended_next_questions: [],
      decision_surface: { if_assumption_A_then: "a", if_assumption_not_A_then: "b" },
      minimal_answer: "m",
      areas_of_agreement: ["We agree on X", "We agree on Y"],
    } as unknown as import("./types").Synthesis;
    const out = normalizeSynthesisForDebateUi(raw);
    expect(out?.common_ground).toEqual(["We agree on X", "We agree on Y"]);
  });

  it("enriches claim evidence diagnostics with stance from argument graph", () => {
    const bundle = createMockBundle("test-session-stance-col");
    const debateOutput = (bundle.debate?.debate_output ?? {}) as Record<string, unknown>;
    debateOutput.claim_evidence_diagnostics = [
      {
        claim_id: "claim_graph_1",
        evidence_strength_score: 50,
        grade: "C",
        dimensions: {
          source_quality: 50,
          recency_score: 50,
          corroboration_count: 0,
          conflict_flags_count: 0,
          citation_integrity: 50,
          coverage: 50,
        },
        supporting_evidence_ids: [],
        conflicting_evidence_ids: [],
        missing_evidence_notes: [],
      },
    ];
    debateOutput.argument_graph = {
      version: "argument_graph.v1",
      nodes: [
        {
          id: "n1",
          kind: "claim",
          position_id: "proponent_position",
          claim_id: "claim_graph_1",
          claim_text: "t",
          claim_type: "factual",
          claim_strength: "medium",
          evidence_ids: [],
          has_uncertainty_marker: false,
          assumptions: [],
        },
      ],
      edges: [],
    };
    debateOutput.positions = [
      {
        stance: "PROPONENT",
        stance_id: "proponent_position",
        steelman: { key_claims: [], argument_md: "x", best_supporting_evidence: [] },
        vulnerabilities: {
          best_counterarguments: [],
          disconfirming_evidence_needed: [],
          known_failure_modes: [],
        },
        evidence: [],
        confidence: { overall: 3, calibration_note: "" },
        safety: { policy_flags: [] },
        model_ref: { provider: "p", model: "m" },
        thesis: "T",
      },
    ];
    if (bundle.debate?.debate_output) {
      Object.assign(bundle.debate.debate_output as object, debateOutput);
    }
    const vm = buildDebateResultsViewModel(bundle);
    expect(vm.claimEvidenceDiagnostics?.[0]?.stance_label).toMatch(/proponent/i);
    expect(vm.claimEvidenceDiagnostics?.[0]?.position_id).toBe("proponent_position");
    expect(vm.claimEvidenceDiagnostics?.[0]?.claim_text).toBe("t");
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
