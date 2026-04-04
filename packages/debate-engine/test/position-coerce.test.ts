import { describe, it, expect } from "vitest";
import {
  coercePositionPayloadForValidation,
  unwrapPositionModelJson
} from "../src/position-coerce.js";
import { validatePositionSchema } from "../src/validation.js";

describe("coercePositionPayloadForValidation", () => {
  it("fills evidence reliability so loose model JSON validates", () => {
    const loose = {
      stance_id: "p",
      stance: "PROPONENT",
      model_ref: { provider: "x", model: "m" },
      thesis: "t",
      steelman: {
        argument_md: "a",
        key_claims: [
          {
            claim_id: "c1",
            text: "claim",
            type: "factual",
            strength: "high",
            supported_by: [],
            attacked_by: [],
            assumptions: ["a1"]
          }
        ],
        best_supporting_evidence: []
      },
      vulnerabilities: {
        best_counterarguments: [],
        disconfirming_evidence_needed: [],
        known_failure_modes: []
      },
      evidence: [{ evidence_id: "e1", uri: "https://example.com" }],
      confidence: { overall: 3, calibration_note: "ok" },
      safety: { policy_flags: [] }
    };
    const coerced = coercePositionPayloadForValidation(loose, {
      stance: "PROPONENT",
      provider: "prime_intellect",
      model: "openai/gpt-5"
    });
    const v = validatePositionSchema(coerced);
    expect(v.valid).toBe(true);
  });

  it("overrides model stance with caller identity (both stances must validate)", () => {
    const wrongStance = {
      stance_id: "x",
      stance: "PROPONENT",
      model_ref: { provider: "p", model: "m" },
      thesis: "t",
      steelman: {
        argument_md: "a",
        key_claims: [
          {
            claim_id: "c1",
            text: "c",
            type: "factual",
            strength: "low",
            supported_by: [],
            attacked_by: [],
            assumptions: ["a"]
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
      confidence: { overall: 2, calibration_note: "n" },
      safety: { policy_flags: [] }
    };
    const forDevils = coercePositionPayloadForValidation(wrongStance, {
      stance: "DEVILS_ADVOCATE",
      provider: "prime_intellect",
      model: "m"
    }) as { stance: string; stance_id: string };
    expect(forDevils.stance).toBe("DEVILS_ADVOCATE");
    expect(validatePositionSchema(forDevils).valid).toBe(true);
  });

  it("unwraps single-element array and position wrapper", () => {
    const inner = { thesis: "t", steelman: { argument_md: "a", key_claims: [], best_supporting_evidence: [] } };
    expect(unwrapPositionModelJson([inner])).toEqual(inner);
    expect(unwrapPositionModelJson({ position: inner })).toEqual(inner);
  });

  it("normalizes model casing (key_claim type/strength, source_type) and rounds confidence.overall", () => {
    const loose = {
      stance_id: "p",
      stance: "PROPONENT",
      model_ref: { provider: "x", model: "m" },
      thesis: "t",
      steelman: {
        argument_md: "a",
        key_claims: [
          {
            claim_id: "c1",
            text: "claim",
            type: "FACTUAL",
            strength: "High",
            supported_by: [],
            attacked_by: [],
            assumptions: ["a1"]
          }
        ],
        best_supporting_evidence: []
      },
      vulnerabilities: {
        best_counterarguments: [],
        disconfirming_evidence_needed: [],
        known_failure_modes: []
      },
      evidence: [
        {
          evidence_id: "e1",
          uri: "https://example.com",
          source_type: "Article",
          reliability: { tier: 2, rationale: "r" },
          relevance: 2
        }
      ],
      confidence: { overall: 3.4, calibration_note: "ok" },
      safety: { policy_flags: [] }
    };
    const coerced = coercePositionPayloadForValidation(loose, {
      stance: "PROPONENT",
      provider: "prime_intellect",
      model: "openai/gpt-5"
    }) as {
      steelman: { key_claims: Array<{ type: string; strength: string }> };
      evidence: Array<{ source_type: string }>;
      confidence: { overall: number };
    };
    expect(coerced.steelman.key_claims[0]?.type).toBe("factual");
    expect(coerced.steelman.key_claims[0]?.strength).toBe("high");
    expect(coerced.evidence[0]?.source_type).toBe("article");
    expect(coerced.confidence.overall).toBe(3);
    expect(validatePositionSchema(coerced).valid).toBe(true);
  });

  it("fills key_claims when the model only returns text (or alternate keys)", () => {
    const loose = {
      stance_id: "p",
      stance: "PROPONENT",
      model_ref: { provider: "x", model: "m" },
      thesis: "This is a substantive thesis line here.",
      steelman: {
        argument_md: "A long enough argument body for substance checks to pass without issue.",
        key_claims: [{ text: "This claim has enough characters to satisfy substance rules." }],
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
    const coerced = coercePositionPayloadForValidation(loose, {
      stance: "PROPONENT",
      provider: "prime_intellect",
      model: "m"
    }) as {
      steelman: { key_claims: Array<{ claim_id: string; type: string; supported_by: string[] }> };
    };
    expect(coerced.steelman.key_claims[0]?.claim_id).toBe("claim_1");
    expect(coerced.steelman.key_claims[0]?.type).toBe("factual");
    expect(coerced.steelman.key_claims[0]?.supported_by).toEqual([]);
    const v = validatePositionSchema(coerced);
    expect(v.valid).toBe(true);
  });

  it("coerces numeric-key object key_claims into an array", () => {
    const loose = {
      stance_id: "p",
      stance: "PROPONENT",
      model_ref: { provider: "x", model: "m" },
      thesis: "This is a substantive thesis line here.",
      steelman: {
        argument_md: "A long enough argument body for substance checks to pass without issue.",
        key_claims: {
          "0": { statement: "This claim has enough characters to satisfy substance rules." }
        } as unknown,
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
    const coerced = coercePositionPayloadForValidation(loose, {
      stance: "PROPONENT",
      provider: "prime_intellect",
      model: "m"
    });
    expect(Array.isArray((coerced as { steelman: { key_claims: unknown } }).steelman.key_claims)).toBe(true);
    expect(validatePositionSchema(coerced).valid).toBe(true);
  });

  it("coerces best_supporting_evidence objects with evidence_id into string ids", () => {
    const loose = {
      stance_id: "p",
      stance: "PROPONENT",
      model_ref: { provider: "x", model: "m" },
      thesis: "t",
      steelman: {
        argument_md: "a",
        key_claims: [
          {
            claim_id: "c1",
            text: "claim",
            type: "factual",
            strength: "high",
            supported_by: ["e1"],
            attacked_by: [],
            assumptions: ["a1"]
          }
        ],
        best_supporting_evidence: [{ evidence_id: "e1" }, { evidence_id: "  e2  " }, { foo: 1 }, "e3"]
      },
      vulnerabilities: {
        best_counterarguments: [],
        disconfirming_evidence_needed: [],
        known_failure_modes: []
      },
      evidence: [
        {
          evidence_id: "e1",
          uri: "https://a",
          source_type: "article",
          reliability: { tier: 2, rationale: "r" },
          relevance: 2
        },
        {
          evidence_id: "e2",
          uri: "https://b",
          source_type: "article",
          reliability: { tier: 2, rationale: "r" },
          relevance: 2
        },
        {
          evidence_id: "e3",
          uri: "https://c",
          source_type: "article",
          reliability: { tier: 2, rationale: "r" },
          relevance: 2
        }
      ],
      confidence: { overall: 3, calibration_note: "ok" },
      safety: { policy_flags: [] }
    };
    const coerced = coercePositionPayloadForValidation(loose, {
      stance: "PROPONENT",
      provider: "prime_intellect",
      model: "m"
    }) as { steelman: { best_supporting_evidence: string[] } };
    expect(coerced.steelman.best_supporting_evidence).toEqual(["e1", "e2", "e3"]);
    expect(validatePositionSchema(coerced).valid).toBe(true);
  });
});
