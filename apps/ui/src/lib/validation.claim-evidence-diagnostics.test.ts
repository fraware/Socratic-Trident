import { describe, it, expect } from "vitest";
import { validateClaimEvidenceDiagnosticsContract } from "./validation";

function makeValidBundle() {
  return {
    debate: {
      debate_output: {
        claim_evidence_diagnostics: [
          {
            claim_id: "claim_1",
            evidence_strength_score: 82,
            grade: "B",
            dimensions: {
              source_quality: 80,
              recency_score: 75,
              corroboration_count: 2,
              conflict_flags_count: 1,
              citation_integrity: 90,
              coverage: 78,
            },
            supporting_evidence_ids: ["ev_1", "ev_2"],
            conflicting_evidence_ids: ["claim_counter_1"],
            missing_evidence_notes: [],
          },
        ],
      },
    },
  };
}

describe("validateClaimEvidenceDiagnosticsContract", () => {
  it("passes for valid payload", () => {
    const result = validateClaimEvidenceDiagnosticsContract(makeValidBundle());
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it("fails when expected payload is missing", () => {
    const result = validateClaimEvidenceDiagnosticsContract({
      display: { expected_claim_evidence_diagnostics: true },
      debate: { debate_output: {} },
    });
    expect(result.valid).toBe(false);
    expect(result.errors[0]?.path).toContain("claim_evidence_diagnostics");
  });

  it("fails when dimensions are malformed", () => {
    const invalid = makeValidBundle() as Record<string, unknown>;
    const diagnostics = (
      invalid.debate as { debate_output: { claim_evidence_diagnostics: Array<Record<string, unknown>> } }
    ).debate_output.claim_evidence_diagnostics;
    diagnostics[0]!.dimensions = { source_quality: "bad" };
    const result = validateClaimEvidenceDiagnosticsContract(invalid);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.path.includes("/dimensions/source_quality"))).toBe(true);
  });
});
