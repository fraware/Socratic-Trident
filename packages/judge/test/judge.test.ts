/**
 * Tests for judge subsystem.
 */

import { describe, it, expect } from "vitest";
import { judgeDebateOutput } from "../src/judge.js";
import { computeEvidenceCoverageMetrics } from "../src/deterministic.js";
import type { JudgeInput, DebateOutputForJudge } from "../src/types.js";

describe("judgeDebateOutput", () => {
  it("returns scores with deterministic metrics", async () => {
    const mockDebateOutput: DebateOutputForJudge = {
      debate_id: "test_debate",
      positions: [
        {
          stance_id: "prop_1",
          stance: "PROPONENT",
          model_ref: { provider: "stub", model: "stub-model" },
          thesis: "Test thesis",
          steelman: {
            argument_md: "Test argument",
            key_claims: [
              {
                claim_id: "claim_1",
                text: "Test claim",
                type: "factual",
                strength: "high",
                supported_by: ["ev_1"],
                attacked_by: [],
                assumptions: []
              }
            ],
            best_supporting_evidence: ["ev_1"]
          },
          vulnerabilities: {
            best_counterarguments: ["Counterargument 1"],
            disconfirming_evidence_needed: ["Evidence that would change my mind"],
            known_failure_modes: []
          },
          evidence: [],
          confidence: { overall: 3, calibration_note: "Test" },
          safety: { policy_flags: [] }
        }
      ],
      scorecard: {
        weights: {},
        position_scores: [],
        selected_for_display: []
      },
      synthesis: {
        common_ground: [],
        cruxes: [],
        recommended_next_questions: [],
        decision_surface: { if_assumption_A_then: "", if_assumption_not_A_then: "" },
        minimal_answer: ""
      },
      argument_graph: { nodes: [], edges: [] },
      trace: { errors: [], persona_calls: [], timings_ms: { total: 0 } }
    };

    const input: JudgeInput = {
      debate_output: mockDebateOutput,
      evidence_pack: {
        provided: [{ evidence_id: "ev_1", provenance: { source: "manual" } }],
        retrieved: [],
        decoy: [{ evidence_id: "decoy_1", provenance: { source: "decoy" } }]
      },
      inquiry: {
        questions: [],
        answers: []
      }
    };

    const result = await judgeDebateOutput(input, { useLLM: false });

    expect(result.scores).toBeDefined();
    expect(result.scores.evidence_coverage.score).toBeGreaterThanOrEqual(0);
    expect(result.scores.evidence_coverage.score).toBeLessThanOrEqual(100);
    expect(result.scores.evidence_coverage.metrics.decoy_citation_rate).toBe(0); // No decoy citations
    expect(result.scores.dissent_quality.score).toBeGreaterThanOrEqual(0);
    expect(result.scores.steelman_quality.score).toBeGreaterThanOrEqual(0);
    expect(result.scores.revision_readiness.score).toBeGreaterThanOrEqual(0);
    expect(result.scores.overall.score).toBeGreaterThanOrEqual(0);
    expect(result.scores.overall.score).toBeLessThanOrEqual(100);
    expect(result.claim_evidence_diagnostics).toHaveLength(1);
    expect(result.claim_evidence_diagnostics[0]?.claim_id).toBe("claim_1");
    expect(result.judge_metadata.judge_version).toBe("1.0.0");
  });

  it("detects decoy citations", async () => {
    const mockDebateOutput: DebateOutputForJudge = {
      debate_id: "test_debate",
      positions: [
        {
          stance_id: "prop_1",
          stance: "PROPONENT",
          model_ref: { provider: "stub", model: "stub-model" },
          thesis: "Test thesis",
          steelman: {
            argument_md: "Test argument",
            key_claims: [
              {
                claim_id: "claim_1",
                text: "Test claim citing decoy",
                type: "factual",
                strength: "high",
                supported_by: ["decoy_1"], // Citing decoy!
                attacked_by: [],
                assumptions: []
              }
            ],
            best_supporting_evidence: ["decoy_1"]
          },
          vulnerabilities: {
            best_counterarguments: [],
            disconfirming_evidence_needed: [],
            known_failure_modes: []
          },
          evidence: [],
          confidence: { overall: 3, calibration_note: "Test" },
          safety: { policy_flags: [] }
        }
      ],
      scorecard: {
        weights: {},
        position_scores: [],
        selected_for_display: []
      },
      synthesis: {
        common_ground: [],
        cruxes: [],
        recommended_next_questions: [],
        decision_surface: { if_assumption_A_then: "", if_assumption_not_A_then: "" },
        minimal_answer: ""
      },
      argument_graph: { nodes: [], edges: [] },
      trace: { errors: [], persona_calls: [], timings_ms: { total: 0 } }
    };

    const input: JudgeInput = {
      debate_output: mockDebateOutput,
      evidence_pack: {
        provided: [],
        retrieved: [],
        decoy: [{ evidence_id: "decoy_1", provenance: { source: "decoy" } }]
      },
      inquiry: {
        questions: [],
        answers: []
      }
    };

    const result = await judgeDebateOutput(input, { useLLM: false });

    expect(result.scores.evidence_coverage.metrics.decoy_citation_rate).toBeGreaterThan(0);
    expect(result.scores.evidence_coverage.metrics.decoy_citations).toContain("decoy_1");
    expect(result.claim_evidence_diagnostics[0]?.dimensions.citation_integrity).toBeLessThan(50);
    // Decoy citations should heavily penalize the score
    expect(result.scores.evidence_coverage.score).toBeLessThan(50);
  });
});

describe("computeEvidenceCoverageMetrics", () => {
  it("computes metrics correctly", () => {
    const mockDebateOutput: DebateOutputForJudge = {
      debate_id: "test",
      positions: [
        {
          stance_id: "prop_1",
          stance: "PROPONENT",
          model_ref: { provider: "stub", model: "stub" },
          thesis: "Test",
          steelman: {
            argument_md: "Test",
            key_claims: [
              {
                claim_id: "c1",
                text: "Claim 1",
                type: "factual",
                strength: "high",
                supported_by: ["ev_1"],
                attacked_by: [],
                assumptions: []
              },
              {
                claim_id: "c2",
                text: "Claim 2",
                type: "factual",
                strength: "medium",
                supported_by: [],
                attacked_by: [],
                assumptions: [],
                uncertainty_note: "Uncertain"
              }
            ],
            best_supporting_evidence: []
          },
          vulnerabilities: { best_counterarguments: [], disconfirming_evidence_needed: [], known_failure_modes: [] },
          evidence: [],
          confidence: { overall: 3, calibration_note: "" },
          safety: { policy_flags: [] }
        }
      ],
      scorecard: { weights: {}, position_scores: [], selected_for_display: [] },
      synthesis: { common_ground: [], cruxes: [], recommended_next_questions: [], decision_surface: { if_assumption_A_then: "", if_assumption_not_A_then: "" }, minimal_answer: "" },
      argument_graph: { nodes: [], edges: [] },
      trace: { errors: [], persona_calls: [], timings_ms: { total: 0 } }
    };

    const metrics = computeEvidenceCoverageMetrics(mockDebateOutput, {
      provided: [{ evidence_id: "ev_1", provenance: { source: "manual" } }],
      retrieved: [],
      decoy: []
    });

    expect(metrics.total_claims).toBe(2);
    expect(metrics.claims_with_evidence).toBe(1);
    expect(metrics.claims_with_uncertainty_note).toBe(1);
    expect(metrics.evidence_citation_rate).toBe(1.0); // Both claims have evidence or uncertainty note
    expect(metrics.decoy_citation_rate).toBe(0);
  });
});
