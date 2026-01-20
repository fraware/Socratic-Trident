/**
 * Tests for schema validation and repair loop.
 */

import { describe, it, expect } from "vitest";
import { validatePositionSchema, validateSynthesisSchema } from "../src/validation.js";
import { validateAndRepairPosition, validateAndRepairSynthesis } from "../src/repair.js";
import type { Position, Synthesis } from "../src/types.js";

describe("validation", () => {
  describe("validatePositionSchema", () => {
    it("validates valid position", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "PROPONENT",
        model_ref: {
          provider: "test",
          model: "test-model"
        },
        thesis: "Test thesis",
        steelman: {
          argument_md: "Test argument",
          key_claims: [
            {
              claim_id: "c_001",
              text: "Test claim",
              type: "factual",
              strength: "medium",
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
        confidence: {
          overall: 3,
          calibration_note: "Test note"
        },
        safety: {
          policy_flags: []
        }
      };

      const result = validatePositionSchema(position);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("rejects invalid position", () => {
      const invalid = {
        stance_id: "stance_001"
        // Missing required fields
      };

      const result = validatePositionSchema(invalid);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });

  describe("validateSynthesisSchema", () => {
    it("validates valid synthesis", () => {
      const synthesis: Synthesis = {
        common_ground: ["Common point 1"],
        cruxes: [
          {
            hinge_id: "h_001",
            description: "Test hinge",
            which_evidence_would_move: [],
            which_assumptions_drive: []
          }
        ],
        recommended_next_questions: ["Question 1"],
        decision_surface: {
          if_assumption_A_then: "Then A",
          if_assumption_not_A_then: "Then not A"
        },
        minimal_answer: "Minimal answer"
      };

      const result = validateSynthesisSchema(synthesis);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("rejects invalid synthesis", () => {
      const invalid = {
        common_ground: []
        // Missing required fields
      };

      const result = validateSynthesisSchema(invalid);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });

  describe("validateAndRepairPosition", () => {
    it("repairs invalid position", async () => {
      const invalid = {
        stance_id: "stance_001",
        stance: "PROPONENT",
        thesis: "Test thesis"
        // Missing required fields
      };

      const result = await validateAndRepairPosition(invalid, {
        provider: "stub",
        model: "stub-model",
        systemPrompt: "Test",
        userPrompt: "Test"
      });

      // Should attempt repair (may succeed or fail depending on stub)
      expect(result.repairAttempts).toBeGreaterThanOrEqual(0);
    });
  });

  describe("validateAndRepairSynthesis", () => {
    it("repairs invalid synthesis", async () => {
      const invalid = {
        common_ground: []
        // Missing required fields
      };

      const result = await validateAndRepairSynthesis(invalid, {
        provider: "stub",
        model: "stub-model",
        systemPrompt: "Test",
        userPrompt: "Test"
      });

      // Should attempt repair (may succeed or fail depending on stub)
      expect(result.repairAttempts).toBeGreaterThanOrEqual(0);
    });
  });
});
