import { describe, expect, it } from "vitest";
import { computeClaimEvidenceDiagnostics } from "../src/evidence-diagnostics.js";

describe("computeClaimEvidenceDiagnostics", () => {
  it("computes deterministic diagnostics with score/grade/dimensions", () => {
    const diagnostics = computeClaimEvidenceDiagnostics(
      {
        positions: [
          {
            stance_id: "pro",
            stance: "PROPONENT",
            steelman: {
              key_claims: [
                {
                  claim_id: "c_1",
                  supported_by: ["ev_1", "ev_2"],
                  attacked_by: ["ev_counter"],
                },
              ],
            },
          },
        ],
      },
      {
        provided: [
          { evidence_id: "ev_1", provenance: { source: "manual" }, source_type: "paper", tier: 1 },
        ],
        retrieved: [
          { evidence_id: "ev_2", provenance: { source: "search" }, source_type: "report", tier: 2 },
        ],
        decoy: [],
      }
    );

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.claim_id).toBe("c_1");
    expect(diagnostics[0]?.evidence_strength_score).toBeGreaterThan(0);
    expect(["A", "B", "C", "D", "F"]).toContain(diagnostics[0]?.grade);
    expect(diagnostics[0]?.dimensions.corroboration_count).toBe(2);
    expect(diagnostics[0]?.dimensions.conflict_flags_count).toBe(1);
  });

  it("penalizes unknown and decoy citations aggressively", () => {
    const diagnostics = computeClaimEvidenceDiagnostics(
      {
        positions: [
          {
            stance_id: "pro",
            stance: "PROPONENT",
            steelman: {
              key_claims: [
                {
                  claim_id: "c_bad",
                  supported_by: ["unknown_id", "decoy_1"],
                },
              ],
            },
          },
        ],
      },
      {
        provided: [],
        retrieved: [],
        decoy: [{ evidence_id: "decoy_1", provenance: { source: "decoy" } }],
      }
    );

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.evidence_strength_score).toBeLessThanOrEqual(40);
    expect(diagnostics[0]?.dimensions.citation_integrity).toBeLessThanOrEqual(20);
    expect(diagnostics[0]?.missing_evidence_notes.join(" ")).toContain("Unknown evidence IDs");
    expect(diagnostics[0]?.missing_evidence_notes.join(" ")).toContain("Decoy citations detected");
  });
});
