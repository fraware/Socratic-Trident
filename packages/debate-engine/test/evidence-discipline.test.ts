/**
 * Tests for evidence discipline checker.
 */

import { describe, it, expect } from "vitest";
import { checkEvidenceDiscipline, checkEvidenceDisciplineForPositions } from "../src/evidence-discipline.js";
import type { Position, EvidenceItem } from "../src/types.js";
import type { EvidenceRef } from "@trident/evidence-pack";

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
      
      // Check violation classification
      expect(result.violations.length).toBeGreaterThan(0);
      expect(result.violations[0].type).toBe("missing_citation");
      expect(result.violations[0].stance_id).toBe("stance_001");
      expect(result.violations[0].claim_id).toBe("c_001");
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
      
      // Check violation classification
      expect(result.violations.length).toBeGreaterThan(0);
      expect(result.violations[0].type).toBe("unknown_evidence_id");
      expect(result.violations[0].evidence_id).toBe("ev_unknown");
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

  describe("violation classification", () => {
    it("classifies decoy citation violations", () => {
      const evidencePackWithDecoy: EvidenceRef[] = [
        {
          evidence_id: "ev_001",
          uri: "https://example.com/ev1",
          hash_of_content_or_snippet: "hash1",
          provenance: {
            source: "manual"
          }
        },
        {
          evidence_id: "decoy_001",
          uri: "https://example.com/decoy",
          hash_of_content_or_snippet: "hash2",
          provenance: {
            source: "decoy"
          }
        }
      ];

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
              text: "Test claim citing decoy",
              type: "factual",
              strength: "medium",
              supported_by: ["decoy_001"], // Citing decoy evidence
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

      const result = checkEvidenceDiscipline(position, evidencePackWithDecoy);
      expect(result.valid).toBe(false);
      expect(result.violations.length).toBeGreaterThan(0);
      
      const decoyViolation = result.violations.find((v) => v.type === "decoy_citation");
      expect(decoyViolation).toBeDefined();
      expect(decoyViolation?.evidence_id).toBe("decoy_001");
      expect(decoyViolation?.message).toContain("decoy evidence");
    });

    it("classifies missing citation violations correctly", () => {
      const position: Position = {
        stance_id: "stance_002",
        stance: "DEVILS_ADVOCATE",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "Test thesis",
        steelman: {
          argument_md: "Test",
          key_claims: [
            {
              claim_id: "c_002",
              text: "Causal claim without citation",
              type: "causal",
              strength: "high",
              supported_by: [],
              attacked_by: [],
              assumptions: []
            }
          ],
          best_supporting_evidence: []
        },
        vulnerabilities: {
          best_counterarguments: [
            "First counterargument with sufficient length for substance.",
            "Second counterargument with sufficient length for substance."
          ],
          disconfirming_evidence_needed: [],
          known_failure_modes: []
        },
        evidence: [],
        confidence: { overall: 3, calibration_note: "Test" },
        safety: { policy_flags: [] }
      };

      const result = checkEvidenceDiscipline(position, mockEvidencePack);
      expect(result.valid).toBe(false);
      
      const missingCitationViolation = result.violations.find((v) => v.type === "missing_citation");
      expect(missingCitationViolation).toBeDefined();
      expect(missingCitationViolation?.claim_id).toBe("c_002");
      expect(missingCitationViolation?.message).toContain("must cite evidence or include uncertainty_note");
    });
  });
});
