/**
 * Tests for evidence discipline checker.
 */

import { describe, it, expect } from "vitest";
import { checkEvidenceDiscipline, checkEvidenceDisciplineForPositions } from "../src/evidence-discipline.js";
import type { Position, EvidenceItem } from "../src/types.js";

describe("evidence discipline", () => {
  const mockEvidencePack: EvidenceItem[] = [
    {
      evidence_id: "ev_001",
      uri: "https://example.com/ev1",
      source_type: "paper",
      reliability: { tier: 1, rationale: "Peer reviewed" },
      relevance: 3
    },
    {
      evidence_id: "ev_002",
      uri: "https://example.com/ev2",
      source_type: "report",
      reliability: { tier: 2, rationale: "Institutional report" },
      relevance: 2
    }
  ];

  describe("checkEvidenceDiscipline", () => {
    it("passes for claims with evidence citations", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "PROPONENT",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "Test thesis",
        steelman: {
          argument_md: "Test",
          key_claims: [
            {
              claim_id: "c_001",
              text: "Test factual claim",
              type: "factual",
              strength: "medium",
              supported_by: ["ev_001"],
              attacked_by: [],
              assumptions: []
            }
          ],
          best_supporting_evidence: ["ev_001"]
        },
        vulnerabilities: {
          best_counterarguments: [],
          disconfirming_evidence_needed: [],
          known_failure_modes: []
        },
        evidence: mockEvidencePack,
        confidence: { overall: 3, calibration_note: "Test" },
        safety: { policy_flags: [] }
      };

      const result = checkEvidenceDiscipline(position, mockEvidencePack);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("passes for claims with uncertainty_note", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "PROPONENT",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "Test thesis",
        steelman: {
          argument_md: "Test",
          key_claims: [
            {
              claim_id: "c_001",
              text: "Test factual claim",
              type: "factual",
              strength: "medium",
              supported_by: [],
              attacked_by: [],
              assumptions: [],
              uncertainty_note: "This is uncertain"
            }
          ],
          best_supporting_evidence: []
        },
        vulnerabilities: {
          best_counterarguments: [],
          disconfirming_evidence_needed: [],
          known_failure_modes: []
        },
        evidence: [],
        confidence: { overall: 3, calibration_note: "Test" },
        safety: { policy_flags: [] }
      };

      const result = checkEvidenceDiscipline(position, mockEvidencePack);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("fails for medium/high factual claims without evidence or uncertainty", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "PROPONENT",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "Test thesis",
        steelman: {
          argument_md: "Test",
          key_claims: [
            {
              claim_id: "c_001",
              text: "Test factual claim",
              type: "factual",
              strength: "medium",
              supported_by: [],
              attacked_by: [],
              assumptions: []
              // Missing uncertainty_note
            }
          ],
          best_supporting_evidence: []
        },
        vulnerabilities: {
          best_counterarguments: [],
          disconfirming_evidence_needed: [],
          known_failure_modes: []
        },
        evidence: [],
        confidence: { overall: 3, calibration_note: "Test" },
        safety: { policy_flags: [] }
      };

      const result = checkEvidenceDiscipline(position, mockEvidencePack);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors[0].error).toContain("must cite evidence or include uncertainty_note");
    });

    it("fails for unknown evidence IDs", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "PROPONENT",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "Test thesis",
        steelman: {
          argument_md: "Test",
          key_claims: [
            {
              claim_id: "c_001",
              text: "Test claim",
              type: "factual",
              strength: "medium",
              supported_by: ["ev_unknown"],
              attacked_by: [],
              assumptions: []
            }
          ],
          best_supporting_evidence: []
        },
        vulnerabilities: {
          best_counterarguments: [],
          disconfirming_evidence_needed: [],
          known_failure_modes: []
        },
        evidence: [],
        confidence: { overall: 3, calibration_note: "Test" },
        safety: { policy_flags: [] }
      };

      const result = checkEvidenceDiscipline(position, mockEvidencePack);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors[0].error).toContain("Unknown evidence_id");
    });

    it("allows low-strength claims without evidence", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "PROPONENT",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "Test thesis",
        steelman: {
          argument_md: "Test",
          key_claims: [
            {
              claim_id: "c_001",
              text: "Test factual claim",
              type: "factual",
              strength: "low",
              supported_by: [],
              attacked_by: [],
              assumptions: []
            }
          ],
          best_supporting_evidence: []
        },
        vulnerabilities: {
          best_counterarguments: [],
          disconfirming_evidence_needed: [],
          known_failure_modes: []
        },
        evidence: [],
        confidence: { overall: 3, calibration_note: "Test" },
        safety: { policy_flags: [] }
      };

      const result = checkEvidenceDiscipline(position, mockEvidencePack);
      expect(result.valid).toBe(true);
    });

    it("allows normative claims without evidence", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "PROPONENT",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "Test thesis",
        steelman: {
          argument_md: "Test",
          key_claims: [
            {
              claim_id: "c_001",
              text: "Test normative claim",
              type: "normative",
              strength: "high",
              supported_by: [],
              attacked_by: [],
              assumptions: []
            }
          ],
          best_supporting_evidence: []
        },
        vulnerabilities: {
          best_counterarguments: [],
          disconfirming_evidence_needed: [],
          known_failure_modes: []
        },
        evidence: [],
        confidence: { overall: 3, calibration_note: "Test" },
        safety: { policy_flags: [] }
      };

      const result = checkEvidenceDiscipline(position, mockEvidencePack);
      expect(result.valid).toBe(true);
    });
  });

  describe("checkEvidenceDisciplineForPositions", () => {
    it("checks multiple positions", () => {
      const positions: Position[] = [
        {
          stance_id: "stance_001",
          stance: "PROPONENT",
          model_ref: { provider: "test", model: "test-model" },
          thesis: "Test",
          steelman: {
            argument_md: "Test",
            key_claims: [
              {
                claim_id: "c_001",
                text: "Test",
                type: "factual",
                strength: "medium",
                supported_by: ["ev_001"],
                attacked_by: [],
                assumptions: []
              }
            ],
            best_supporting_evidence: []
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
      ];

      const result = checkEvidenceDisciplineForPositions(positions, mockEvidencePack);
      expect(result.valid).toBe(true);
    });
  });
});
