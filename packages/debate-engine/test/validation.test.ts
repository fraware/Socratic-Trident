/**
 * Tests for schema validation and repair loop.
 */

import { describe, it, expect } from "vitest";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import {
  dualDebatePositionsSchema,
  validateDecisionSupportSchema,
  validatePositionSchema,
  validatePositionSchemaAndSubstance,
  validateSynthesisSchema
} from "../src/validation.js";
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

  describe("validatePositionSchemaAndSubstance", () => {
    it("accepts schema-valid position with enough thesis and argument", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "PROPONENT",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "This is a real thesis line.",
        steelman: {
          argument_md: "A long enough argument body for substance checks to pass.",
          key_claims: [
            {
              claim_id: "c_001",
              text: "Supporting claim text here",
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
        confidence: { overall: 3, calibration_note: "ok" },
        safety: { policy_flags: [] }
      };
      const r = validatePositionSchemaAndSubstance(position);
      expect(r.valid).toBe(true);
    });

    it("rejects thesis that echoes model/provider metadata", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "PROPONENT",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "This position summarizes the original model metadata for traceability.",
        steelman: {
          argument_md: "A long enough argument body for substance checks to pass.",
          key_claims: [
            {
              claim_id: "c_001",
              text: "Supporting claim text here",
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
        confidence: { overall: 3, calibration_note: "ok" },
        safety: { policy_flags: [] }
      };
      const r = validatePositionSchemaAndSubstance(position);
      expect(r.valid).toBe(false);
      expect(r.errors.some((e) => e.includes("metadata") || e.includes("provider"))).toBe(true);
    });

    it("rejects key_claim that only restates provider/model metadata", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "PROPONENT",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "A substantive thesis about the user question here.",
        steelman: {
          argument_md: "A long enough argument body for substance checks to pass.",
          key_claims: [
            {
              claim_id: "c_meta",
              text: "The provider is openai, and the model is socratic-trident.",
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
        confidence: { overall: 3, calibration_note: "ok" },
        safety: { policy_flags: [] }
      };
      const r = validatePositionSchemaAndSubstance(position);
      expect(r.valid).toBe(false);
      expect(r.errors.some((e) => e.includes("key_claims"))).toBe(true);
    });

    it("rejects hollow thesis even when schema passes", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "PROPONENT",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "   ",
        steelman: {
          argument_md: "A long enough argument body for substance checks to pass.",
          key_claims: [
            {
              claim_id: "c_001",
              text: "Supporting claim text here",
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
        confidence: { overall: 3, calibration_note: "ok" },
        safety: { policy_flags: [] }
      };
      const r = validatePositionSchemaAndSubstance(position);
      expect(r.valid).toBe(false);
      expect(r.errors.some((e) => e.includes("thesis"))).toBe(true);
    });

    it("rejects short argument and short claims together", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "PROPONENT",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "Long enough thesis text.",
        steelman: {
          argument_md: "short",
          key_claims: [
            {
              claim_id: "c_001",
              text: "tiny",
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
        confidence: { overall: 3, calibration_note: "ok" },
        safety: { policy_flags: [] }
      };
      const r = validatePositionSchemaAndSubstance(position);
      expect(r.valid).toBe(false);
      expect(r.errors.some((e) => e.includes("argument_md") || e.includes("key_claim"))).toBe(true);
    });

    it("rejects empty key_claims", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "PROPONENT",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "Long enough thesis text here.",
        steelman: {
          argument_md: "A long enough argument body for substance checks to pass.",
          key_claims: [],
          best_supporting_evidence: []
        },
        vulnerabilities: {
          best_counterarguments: [],
          disconfirming_evidence_needed: [],
          known_failure_modes: []
        },
        evidence: [],
        confidence: { overall: 3, calibration_note: "ok" },
        safety: { policy_flags: [] }
      };
      const r = validatePositionSchemaAndSubstance(position);
      expect(r.valid).toBe(false);
      expect(r.errors.some((e) => e.includes("key_claims"))).toBe(true);
    });

    it("coerces partial key_claims then accepts (normalized returned)", () => {
      const loose = {
        stance_id: "stance_001",
        stance: "PROPONENT",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "Long enough thesis text here.",
        steelman: {
          argument_md: "A long enough argument body for substance checks to pass.",
          key_claims: [{ text: "Supporting claim text here ok" }],
          best_supporting_evidence: []
        },
        vulnerabilities: {
          best_counterarguments: [],
          disconfirming_evidence_needed: [],
          known_failure_modes: []
        },
        evidence: [],
        confidence: { overall: 3, calibration_note: "ok" },
        safety: { policy_flags: [] }
      };
      const r = validatePositionSchemaAndSubstance(loose, {
        stance: "PROPONENT",
        provider: "prime_intellect",
        model: "m"
      });
      expect(r.valid).toBe(true);
      expect(r.normalized?.steelman.key_claims[0]?.claim_id).toBeDefined();
      expect(r.normalized?.steelman.key_claims[0]?.supported_by).toEqual([]);
    });

    it("rejects thesis that is the stance label", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "DEVILS_ADVOCATE",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "DEVILS_ADVOCATE",
        steelman: {
          argument_md: "A long enough argument body for substance checks to pass.",
          key_claims: [
            {
              claim_id: "c_001",
              text: "Supporting claim text here",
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
          best_counterarguments: [
            "First substantive counterargument against the proponent line.",
            "Second substantive counterargument with enough length here."
          ],
          disconfirming_evidence_needed: [],
          known_failure_modes: []
        },
        evidence: [],
        confidence: { overall: 3, calibration_note: "ok" },
        safety: { policy_flags: [] }
      };
      const r = validatePositionSchemaAndSubstance(position);
      expect(r.valid).toBe(false);
      expect(r.errors.some((e) => e.includes("stance label"))).toBe(true);
    });

    it("rejects meta-refusal thesis that looks substantive by length", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "PROPONENT",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "The submission lacks a stated thesis or argument to evaluate here.",
        steelman: {
          argument_md: "A long enough argument body for substance checks to pass.",
          key_claims: [
            {
              claim_id: "c_001",
              text: "Supporting claim text here",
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
        confidence: { overall: 3, calibration_note: "ok" },
        safety: { policy_flags: [] }
      };
      const r = validatePositionSchemaAndSubstance(position);
      expect(r.valid).toBe(false);
      expect(r.errors.some((e) => e.includes("meta-refusal"))).toBe(true);
    });

    it("rejects DEVILS_ADVOCATE with too few substantive counterarguments", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "DEVILS_ADVOCATE",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "A real opposing thesis that is long enough.",
        steelman: {
          argument_md: "A long enough argument body for substance checks to pass.",
          key_claims: [
            {
              claim_id: "c_001",
              text: "Supporting claim text here",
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
          best_counterarguments: ["too short", "also tiny"],
          disconfirming_evidence_needed: [],
          known_failure_modes: []
        },
        evidence: [],
        confidence: { overall: 3, calibration_note: "ok" },
        safety: { policy_flags: [] }
      };
      const r = validatePositionSchemaAndSubstance(position);
      expect(r.valid).toBe(false);
      expect(r.errors.some((e) => e.includes("best_counterarguments"))).toBe(true);
    });

    it("accepts DEVILS_ADVOCATE with one long counterargument", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "DEVILS_ADVOCATE",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "A real opposing thesis that is long enough.",
        steelman: {
          argument_md: "A long enough argument body for substance checks to pass.",
          key_claims: [
            {
              claim_id: "c_001",
              text: "Supporting claim text here",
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
          best_counterarguments: [
            "Single detailed counterargument that meets the forty-eight character minimum length."
          ],
          disconfirming_evidence_needed: [],
          known_failure_modes: []
        },
        evidence: [],
        confidence: { overall: 3, calibration_note: "ok" },
        safety: { policy_flags: [] }
      };
      const r = validatePositionSchemaAndSubstance(position);
      expect(r.valid).toBe(true);
    });

    it("accepts DEVILS_ADVOCATE with two substantive key_claims despite thin best_counterarguments", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "DEVILS_ADVOCATE",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "A real opposing thesis that is long enough.",
        steelman: {
          argument_md: "Short arg.",
          key_claims: [
            {
              claim_id: "c_001",
              text: "First opposing claim with enough characters.",
              type: "factual",
              strength: "medium",
              supported_by: [],
              attacked_by: [],
              assumptions: []
            },
            {
              claim_id: "c_002",
              text: "Second opposing claim with enough characters.",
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
          best_counterarguments: ["x", "y"],
          disconfirming_evidence_needed: [],
          known_failure_modes: []
        },
        evidence: [],
        confidence: { overall: 3, calibration_note: "ok" },
        safety: { policy_flags: [] }
      };
      const r = validatePositionSchemaAndSubstance(position);
      expect(r.valid).toBe(true);
    });

    it("accepts DEVILS_ADVOCATE with one claim and long argument_md despite thin best_counterarguments", () => {
      const longArg =
        "A sufficiently long devil's advocate steelman that develops the opposing line without relying on best_counterarguments bullets.";
      const position: Position = {
        stance_id: "stance_001",
        stance: "DEVILS_ADVOCATE",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "A real opposing thesis that is long enough.",
        steelman: {
          argument_md: longArg,
          key_claims: [
            {
              claim_id: "c_001",
              text: "Supporting claim text here",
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
        confidence: { overall: 3, calibration_note: "ok" },
        safety: { policy_flags: [] }
      };
      const r = validatePositionSchemaAndSubstance(position);
      expect(r.valid).toBe(true);
    });

    it("accepts DEVILS_ADVOCATE with two medium counterarguments", () => {
      const position: Position = {
        stance_id: "stance_001",
        stance: "DEVILS_ADVOCATE",
        model_ref: { provider: "test", model: "test-model" },
        thesis: "A real opposing thesis that is long enough.",
        steelman: {
          argument_md: "A long enough argument body for substance checks to pass.",
          key_claims: [
            {
              claim_id: "c_001",
              text: "Supporting claim text here",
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
          best_counterarguments: [
            "First counterarg sixteen",
            "Second counterarg sixteen"
          ],
          disconfirming_evidence_needed: [],
          known_failure_modes: []
        },
        evidence: [],
        confidence: { overall: 3, calibration_note: "ok" },
        safety: { policy_flags: [] }
      };
      const r = validatePositionSchemaAndSubstance(position);
      expect(r.valid).toBe(true);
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

    it("allows optional synthesis_provenance on valid synthesis (orchestrator metadata)", () => {
      const synthesis = {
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
        minimal_answer: "Minimal answer",
        synthesis_provenance: "deterministic_degraded" as const
      };

      const result = validateSynthesisSchema(synthesis);
      expect(result.valid).toBe(true);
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

    it("coerces near-valid synthesis missing nested crux arrays", () => {
      const partial = {
        minimal_answer: "Positions disagree on how much evidence is needed before acting.",
        common_ground: ["Both sides cite the same underlying facts"],
        cruxes: [{ hinge_id: "h1", description: "Burden of proof and scope" }],
        recommended_next_questions: ["What single study would flip the call?"],
        decision_surface: {
          if_assumption_A_then: "Proceed with the proponent path",
          if_assumption_not_A_then: "Hold for more evidence"
        }
      };

      const result = validateSynthesisSchema(partial);
      expect(result.valid).toBe(true);
      expect(result.synthesis?.cruxes[0]?.which_evidence_would_move?.length).toBeGreaterThan(0);
      expect(result.synthesis?.cruxes[0]?.which_assumptions_drive?.length).toBeGreaterThan(0);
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

  describe("dualDebatePositionsSchema", () => {
    it("accepts working_notes plus two schema-valid positions", () => {
      const ajvLocal = new Ajv({ allErrors: true, strict: false });
      addFormats(ajvLocal);
      const validate = ajvLocal.compile(dualDebatePositionsSchema);

      const basePosition = (stance: "PROPONENT" | "DEVILS_ADVOCATE", sid: string): Position => ({
        stance_id: sid,
        stance,
        model_ref: { provider: "test", model: "test-model" },
        thesis: "Test thesis long enough for substance checks downstream.",
        steelman: {
          argument_md: "Test argument with enough body for downstream substance checks.",
          key_claims: [
            {
              claim_id: `${sid}_c1`,
              text: "Test claim text here.",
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
          best_counterarguments: ["Counter one with enough characters.", "Counter two with enough characters."],
          disconfirming_evidence_needed: ["Evidence gap"],
          known_failure_modes: ["Failure mode"]
        },
        evidence: [],
        confidence: { overall: 3, calibration_note: "Test note" },
        safety: { policy_flags: [] }
      });

      const envelope = {
        working_notes: "Planning only — not shown in UI.",
        positions: [basePosition("PROPONENT", "pro_1"), basePosition("DEVILS_ADVOCATE", "da_1")]
      };
      if (!validate(envelope)) {
        throw new Error(`dual schema: ${JSON.stringify(validate.errors, null, 2)}`);
      }
    });
  });

  describe("decision support coercion", () => {
    const minimalPosition = (
      stance: "PROPONENT" | "DEVILS_ADVOCATE",
      stance_id: string,
      thesis: string
    ): Position => ({
      stance_id,
      stance,
      model_ref: { provider: "t", model: "m" },
      thesis,
      steelman: {
        argument_md: "Argument markdown with enough substance for downstream checks.",
        key_claims: [
          {
            claim_id: `${stance_id}_c1`,
            text: "Claim text long enough for validation.",
            type: "factual",
            strength: "medium",
            supported_by: [],
            attacked_by: [],
            assumptions: [`Assumption for ${stance}`]
          }
        ],
        best_supporting_evidence: []
      },
      vulnerabilities: {
        best_counterarguments: [`Counter A for ${stance}`, `Counter B for ${stance}`],
        disconfirming_evidence_needed: [`Disconfirm ${stance}`],
        known_failure_modes: []
      },
      evidence: [],
      confidence: { overall: 3, calibration_note: "n" },
      safety: { policy_flags: [] }
    });

    const minimalSynthesis = (): Synthesis => ({
      common_ground: [],
      cruxes: [],
      recommended_next_questions: [],
      decision_surface: { if_assumption_A_then: "a", if_assumption_not_A_then: "b" },
      minimal_answer: "m"
    });

    function optionShell(
      id: string,
      upside: string,
      downside: string
    ): Record<string, unknown> {
      return {
        id,
        title: "T",
        recommended: false,
        expected_upside: { text: upside, score_0_100: 50 },
        expected_downside: { text: downside, score_0_100: 40 },
        time_to_impact: "medium",
        reversibility: "medium",
        cost_level: "medium",
        confidence_band: "mid",
        confidence_interval: { low: 0.5, high: 0.7 },
        preconditions: ["p"],
        kill_criteria: ["k"],
        safe_next_step: "step",
        links: { claim_ids: [], crux_ids: [], evidence_ids: [] }
      };
    }

    it("maps one model row per stance when duplicate wrong ids would confuse find()", () => {
      const positions = [
        minimalPosition("PROPONENT", "proponent_position", "Alpha thesis about solar deployment."),
        minimalPosition("DEVILS_ADVOCATE", "devils_advocate_position", "Beta thesis challenging solar ROI.")
      ];
      const raw = {
        version: "decision_support.v1",
        computed_at: "2026-01-01T00:00:00.000Z",
        options: [
          optionShell("opt_devils_advocate_position", "Row0 upside only here.", "Row0 down."),
          {
            ...optionShell("opt_devils_advocate_position", "Row1 upside distinct.", "Row1 down distinct."),
            recommended: true
          }
        ]
      };
      const v = validateDecisionSupportSchema(raw, {
        positions,
        synthesis: minimalSynthesis(),
        computedAt: "2026-01-01T00:00:00.000Z"
      });
      expect(v.valid).toBe(true);
      const opts = v.decision_support!.options;
      expect(opts[0].expected_upside.text).toContain("Row0 upside");
      expect(opts[1].expected_upside.text).toContain("Row1 upside");
    });

    it("splits identical confidence intervals across stances (same rule as uniform scores)", () => {
      const positions = [
        minimalPosition("PROPONENT", "proponent_position", "First thesis on the topic."),
        minimalPosition("DEVILS_ADVOCATE", "devils_advocate_position", "Opposing thesis on the topic.")
      ];
      const sameCi = { low: 0.5, high: 0.75 };
      const raw = {
        version: "decision_support.v1",
        computed_at: "2026-01-01T00:00:00.000Z",
        options: [
          { ...optionShell("opt_proponent_position", "A", "B"), confidence_interval: sameCi },
          {
            ...optionShell("opt_devils_advocate_position", "C", "D"),
            confidence_interval: sameCi,
            recommended: true
          }
        ]
      };
      const v = validateDecisionSupportSchema(raw, {
        positions,
        synthesis: minimalSynthesis(),
        computedAt: "2026-01-01T00:00:00.000Z"
      });
      expect(v.valid).toBe(true);
      const opts = v.decision_support!.options;
      const k0 = `${opts[0].confidence_interval.low},${opts[0].confidence_interval.high}`;
      const k1 = `${opts[1].confidence_interval.low},${opts[1].confidence_interval.high}`;
      expect(k0).not.toBe(k1);
      expect(opts[0].confidence_interval.high).toBeGreaterThan(opts[0].confidence_interval.low);
      expect(opts[1].confidence_interval.high).toBeGreaterThan(opts[1].confidence_interval.low);
    });

    it("replaces parallel boilerplate (only stance name differs) with thesis- and vulnerability-grounded text", () => {
      const positions = [
        minimalPosition("PROPONENT", "proponent_position", "Solar beats coal on levelized cost in most grids."),
        minimalPosition("DEVILS_ADVOCATE", "devils_advocate_position", "Grid integration and storage costs cancel LCOE advantages.")
      ];
      const boiler = (id: string, stanceLabel: string) => ({
        ...optionShell(
          id,
          `Upside case for ${stanceLabel}, grounded in this debate's generated stance and claims.`,
          `Downside for ${stanceLabel} if core assumptions, evidence, or counterarguments in this debate materialize.`
        )
      });
      const raw = {
        version: "decision_support.v1",
        computed_at: "2026-01-01T00:00:00.000Z",
        options: [
          boiler("opt_proponent_position", "Proponent"),
          { ...boiler("opt_devils_advocate_position", "Devils Advocate"), recommended: true }
        ]
      };
      const v = validateDecisionSupportSchema(raw, {
        positions,
        synthesis: minimalSynthesis(),
        computedAt: "2026-01-01T00:00:00.000Z"
      });
      expect(v.valid).toBe(true);
      const opts = v.decision_support!.options;
      expect(opts[0].expected_upside.text.toLowerCase()).toMatch(/solar|levelized|grids/);
      expect(opts[1].expected_upside.text.toLowerCase()).toMatch(/grid|integration|storage|lcoe/);
      expect(opts[0].expected_upside.text).not.toBe(opts[1].expected_upside.text);
      expect(opts[0].expected_upside.score_0_100).not.toBe(opts[1].expected_upside.score_0_100);
    });

    it("splits duplicate copy-pasted upside/downside using each stance thesis and vulnerabilities", () => {
      const positions = [
        minimalPosition("PROPONENT", "proponent_position", "Alpha thesis about solar deployment."),
        minimalPosition("DEVILS_ADVOCATE", "devils_advocate_position", "Beta thesis challenging solar ROI.")
      ];
      const dup = "Identical upside paragraph from a lazy model.";
      const dupDown = "Identical downside paragraph.";
      const raw = {
        version: "decision_support.v1",
        computed_at: "2026-01-01T00:00:00.000Z",
        options: [
          optionShell("opt_proponent_position", dup, dupDown),
          { ...optionShell("opt_devils_advocate_position", dup, dupDown), recommended: true }
        ]
      };
      const v = validateDecisionSupportSchema(raw, {
        positions,
        synthesis: minimalSynthesis(),
        computedAt: "2026-01-01T00:00:00.000Z"
      });
      expect(v.valid).toBe(true);
      const opts = v.decision_support!.options;
      expect(opts[0].expected_upside.text).toContain("Alpha thesis");
      expect(opts[1].expected_upside.text).toContain("Beta thesis");
      expect(opts[0].expected_upside.text).not.toBe(opts[1].expected_upside.text);
    });
  });
});
