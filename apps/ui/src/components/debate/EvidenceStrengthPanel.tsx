import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DebateResultsSection } from "@/components/debate/DebateResultsSection";
import { EvidenceStrengthDrawer } from "@/components/debate/EvidenceStrengthDrawer";
import type { ClaimEvidenceDiagnostic } from "@/lib/types";

type SortKey = "score" | "grade" | "corroboration" | "conflicts";

const gradeOrder: Record<ClaimEvidenceDiagnostic["grade"], number> = {
  A: 5,
  B: 4,
  C: 3,
  D: 2,
  F: 1,
};

export interface EvidenceStrengthPanelProps {
  diagnostics: ClaimEvidenceDiagnostic[] | undefined;
}

function riskVariant(grade: ClaimEvidenceDiagnostic["grade"]): "default" | "secondary" | "destructive" | "outline" {
  if (grade === "A" || grade === "B") return "default";
  if (grade === "C") return "secondary";
  return "destructive";
}

export function EvidenceStrengthPanel({ diagnostics }: EvidenceStrengthPanelProps) {
  const [sortKey, setSortKey] = useState<SortKey>("score");
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);
  const [focusedRowIndex, setFocusedRowIndex] = useState(0);
  const detailsButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const rows = diagnostics ?? [];
  const selected = rows.find((r) => r.claim_id === selectedClaimId) ?? null;

  const sorted = useMemo(() => {
    const clone = [...rows];
    clone.sort((a, b) => {
      if (sortKey === "score") return b.evidence_strength_score - a.evidence_strength_score;
      if (sortKey === "grade") return gradeOrder[b.grade] - gradeOrder[a.grade];
      if (sortKey === "corroboration") {
        return b.dimensions.corroboration_count - a.dimensions.corroboration_count;
      }
      return b.dimensions.conflict_flags_count - a.dimensions.conflict_flags_count;
    });
    return clone;
  }, [rows, sortKey]);

  if (rows.length === 0) return null;

  const openDetailsByIndex = (index: number) => {
    const row = sorted[index];
    if (!row) return;
    setFocusedRowIndex(index);
    setSelectedClaimId(row.claim_id);
  };

  const focusDetailsByIndex = (index: number) => {
    const clamped = Math.max(0, Math.min(sorted.length - 1, index));
    setFocusedRowIndex(clamped);
    detailsButtonRefs.current[clamped]?.focus();
  };

  const handleTableKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (sorted.length === 0) return;
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusDetailsByIndex(focusedRowIndex + 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        focusDetailsByIndex(focusedRowIndex - 1);
        break;
      case "Home":
        event.preventDefault();
        focusDetailsByIndex(0);
        break;
      case "End":
        event.preventDefault();
        focusDetailsByIndex(sorted.length - 1);
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        openDetailsByIndex(focusedRowIndex);
        break;
      default:
        break;
    }
  };

  return (
    <DebateResultsSection
      id="results-evidence-strength"
      title="Evidence strength"
      description="Claim-level diagnostics with deterministic scoring."
    >
      <div className="space-y-3" data-testid="evidence-strength-panel">
        <p id="evidence-strength-keyboard-help" className="sr-only">
          Use Arrow Up and Arrow Down to move between claim rows. Press Enter or Space to open details.
        </p>
        <div className="flex flex-wrap items-center gap-2 text-sm" role="toolbar" aria-label="Sort evidence diagnostics">
          <span className="text-muted-foreground">Sort by:</span>
          <Button variant={sortKey === "score" ? "default" : "outline"} size="sm" onClick={() => setSortKey("score")} type="button" aria-pressed={sortKey === "score"}>Score</Button>
          <Button variant={sortKey === "grade" ? "default" : "outline"} size="sm" onClick={() => setSortKey("grade")} type="button" aria-pressed={sortKey === "grade"}>Grade</Button>
          <Button variant={sortKey === "corroboration" ? "default" : "outline"} size="sm" onClick={() => setSortKey("corroboration")} type="button" aria-pressed={sortKey === "corroboration"}>Corroboration</Button>
          <Button variant={sortKey === "conflicts" ? "default" : "outline"} size="sm" onClick={() => setSortKey("conflicts")} type="button" aria-pressed={sortKey === "conflicts"}>Conflicts</Button>
        </div>
        <div
          className="overflow-x-auto rounded-lg border border-border"
          role="region"
          aria-label="Evidence diagnostics table"
          aria-describedby="evidence-strength-keyboard-help"
          tabIndex={0}
          onKeyDown={handleTableKeyDown}
        >
          <table className="min-w-full text-sm">
            <thead className="bg-muted/40">
              <tr>
                <th className="text-left px-3 py-2">Claim</th>
                <th className="text-left px-3 py-2">Score</th>
                <th className="text-left px-3 py-2">Grade</th>
                <th className="text-left px-3 py-2">Corroboration</th>
                <th className="text-left px-3 py-2">Conflicts</th>
                <th className="text-left px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((row, idx) => (
                <tr key={row.claim_id} className="border-t border-border">
                  <td className="px-3 py-2 font-mono text-xs">{row.claim_id}</td>
                  <td className="px-3 py-2">{row.evidence_strength_score}</td>
                  <td className="px-3 py-2">
                    <Badge variant={riskVariant(row.grade)}>{row.grade}</Badge>
                  </td>
                  <td className="px-3 py-2">{row.dimensions.corroboration_count}</td>
                  <td className="px-3 py-2">{row.dimensions.conflict_flags_count}</td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      className="underline text-primary"
                      onClick={() => openDetailsByIndex(idx)}
                      onFocus={() => setFocusedRowIndex(idx)}
                      ref={(el) => {
                        detailsButtonRefs.current[idx] = el;
                      }}
                      aria-label={`View evidence details for claim ${row.claim_id}`}
                      aria-keyshortcuts="Enter Space ArrowDown ArrowUp Home End"
                    >
                      Details
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <EvidenceStrengthDrawer
        open={!!selected}
        diagnostic={selected}
        onOpenChange={(open) => {
          if (!open) setSelectedClaimId(null);
        }}
      />
    </DebateResultsSection>
  );
}
