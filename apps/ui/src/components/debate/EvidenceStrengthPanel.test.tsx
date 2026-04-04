import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EvidenceStrengthPanel } from "./EvidenceStrengthPanel";
import type { ClaimEvidenceDiagnostic } from "@/lib/types";

const diagnostics: ClaimEvidenceDiagnostic[] = [
  {
    claim_id: "claim_a",
    evidence_strength_score: 84,
    grade: "B",
    dimensions: {
      source_quality: 80,
      recency_score: 78,
      corroboration_count: 2,
      conflict_flags_count: 0,
      citation_integrity: 92,
      coverage: 81,
    },
    supporting_evidence_ids: ["ev-1", "ev-2"],
    conflicting_evidence_ids: [],
    missing_evidence_notes: [],
  },
  {
    claim_id: "claim_b",
    evidence_strength_score: 66,
    grade: "D",
    dimensions: {
      source_quality: 67,
      recency_score: 60,
      corroboration_count: 1,
      conflict_flags_count: 2,
      citation_integrity: 75,
      coverage: 58,
    },
    supporting_evidence_ids: ["ev-3"],
    conflicting_evidence_ids: ["claim_a"],
    missing_evidence_notes: ["Need independent replication."],
  },
];

describe("EvidenceStrengthPanel", () => {
  it("renders diagnostics rows and opens drawer via details button", () => {
    render(<EvidenceStrengthPanel diagnostics={diagnostics} evidencePack={{}} />);
    expect(screen.getByText("Evidence strength")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /evidence diagnostics by stance/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /view evidence details for claim_a under other/i }));
    expect(screen.getByRole("heading", { name: /evidence diagnostic details/i })).toBeInTheDocument();
    expect(screen.getByText(/Supporting evidence IDs:/i)).toBeInTheDocument();
  });

  it("shows citation linkage banner when corroboration is zero for all rows", () => {
    const zero: ClaimEvidenceDiagnostic[] = [
      {
        claim_id: "c1",
        stance_label: "PROPONENT",
        evidence_strength_score: 10,
        grade: "F",
        dimensions: {
          source_quality: 0,
          recency_score: 0,
          corroboration_count: 0,
          conflict_flags_count: 0,
          citation_integrity: 0,
          coverage: 0,
        },
        supporting_evidence_ids: [],
        conflicting_evidence_ids: [],
        missing_evidence_notes: [],
      },
    ];
    render(<EvidenceStrengthPanel diagnostics={zero} evidencePack={{}} />);
    expect(screen.getByText(/Citation linkage/i)).toBeInTheDocument();
  });

  it("supports keyboard opening from table region", () => {
    render(<EvidenceStrengthPanel diagnostics={diagnostics} />);
    const region = screen.getByRole("region", { name: /evidence diagnostics by stance/i });
    region.focus();
    fireEvent.keyDown(region, { key: "ArrowDown" });
    fireEvent.keyDown(region, { key: "Enter" });
    expect(screen.getByRole("heading", { name: /evidence diagnostic details/i })).toBeInTheDocument();
  });
});
