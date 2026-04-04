import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { DebateResultsSection } from "@/components/debate/DebateResultsSection";
import { EvidenceStrengthDrawer } from "@/components/debate/EvidenceStrengthDrawer";
import type { ClaimEvidenceDiagnostic, EvidenceItem } from "@/lib/types";
import { Info, Link2 } from "lucide-react";
import { cn } from "@/lib/utils";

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
  /** Used to explain empty-pack / placeholder citation context. */
  evidencePack?: Record<string, EvidenceItem>;
}

function riskVariant(grade: ClaimEvidenceDiagnostic["grade"]): "default" | "secondary" | "destructive" | "outline" {
  if (grade === "A" || grade === "B") return "default";
  if (grade === "C") return "secondary";
  return "destructive";
}

function gradeStripeClass(grade: ClaimEvidenceDiagnostic["grade"]): string {
  if (grade === "A" || grade === "B") return "bg-emerald-500";
  if (grade === "C") return "bg-amber-500";
  return "bg-red-500/90";
}

function rowKeyDiagnostic(row: ClaimEvidenceDiagnostic): string {
  return `${row.position_id ?? "na"}:${row.claim_id}`;
}

export function EvidenceStrengthPanel({
  diagnostics,
  evidencePack = {},
}: EvidenceStrengthPanelProps) {
  const [sortKey, setSortKey] = useState<SortKey>("score");
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [focusedRowIndex, setFocusedRowIndex] = useState(0);
  const detailsButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const rows = diagnostics ?? [];
  const selected = rows.find((r) => rowKeyDiagnostic(r) === selectedRowKey) ?? null;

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

  const blocks = useMemo(() => {
    const out: { stance: string; rows: ClaimEvidenceDiagnostic[] }[] = [];
    let current: { stance: string; rows: ClaimEvidenceDiagnostic[] } | null = null;
    for (const row of sorted) {
      const stance = row.stance_label?.trim() || "Other";
      if (!current || current.stance !== stance) {
        current = { stance, rows: [] };
        out.push(current);
      }
      current.rows.push(row);
    }
    return out;
  }, [sorted]);

  const sortedIndexByKey = useMemo(() => {
    const m = new Map<string, number>();
    sorted.forEach((r, i) => m.set(rowKeyDiagnostic(r), i));
    return m;
  }, [sorted]);

  if (rows.length === 0) return null;

  const packSize = Object.keys(evidencePack).length;
  const allZeroCorroboration = rows.every((r) => r.dimensions.corroboration_count === 0);
  const showLinkageBanner = packSize === 0 || allZeroCorroboration;

  const openDetailsByIndex = (index: number) => {
    const row = sorted[index];
    if (!row) return;
    setFocusedRowIndex(index);
    setSelectedRowKey(rowKeyDiagnostic(row));
  };

  const focusDetailsByIndex = (index: number) => {
    const clamped = Math.max(0, Math.min(sorted.length - 1, index));
    setFocusedRowIndex(clamped);
    detailsButtonRefs.current[clamped]?.focus();
  };

  const handleListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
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
      description="Structured rubric over citations in this bundle—not independent fact-checking. Scores reflect source linkage, corroboration counts, and conflict flags from the committed debate output."
    >
      <div className="space-y-4" data-testid="evidence-strength-panel">
        {showLinkageBanner && (
          <Alert className="border-border bg-muted/40">
            <Info className="h-4 w-4" aria-hidden />
            <AlertTitle>Citation linkage, not external verification</AlertTitle>
            <AlertDescription className="text-sm space-y-2">
              <p>
                {packSize === 0
                  ? "No evidence items are attached to this bundle, so grades reflect structure only."
                  : "Corroboration counts follow evidence IDs in the pack. Placeholder URIs (for example about:blank) still produce weak grades even when the prose is strong."}
              </p>
              <p className="flex items-start gap-2 text-muted-foreground">
                <Link2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
                <span>
                  Open <strong className="text-foreground">Details</strong> on a claim to see dimension
                  breakdowns and linked evidence IDs.
                </span>
              </p>
            </AlertDescription>
          </Alert>
        )}

        <p id="evidence-strength-keyboard-help" className="sr-only">
          Use Arrow Up and Arrow Down to move between claim rows. Press Enter or Space to open details.
        </p>

        <div className="flex flex-wrap items-center gap-2 text-sm" role="toolbar" aria-label="Sort evidence diagnostics">
          <span className="text-muted-foreground">Sort by:</span>
          <Button variant={sortKey === "score" ? "default" : "outline"} size="sm" onClick={() => setSortKey("score")} type="button" aria-pressed={sortKey === "score"}>
            Score
          </Button>
          <Button variant={sortKey === "grade" ? "default" : "outline"} size="sm" onClick={() => setSortKey("grade")} type="button" aria-pressed={sortKey === "grade"}>
            Grade
          </Button>
          <Button variant={sortKey === "corroboration" ? "default" : "outline"} size="sm" onClick={() => setSortKey("corroboration")} type="button" aria-pressed={sortKey === "corroboration"}>
            Corroboration
          </Button>
          <Button variant={sortKey === "conflicts" ? "default" : "outline"} size="sm" onClick={() => setSortKey("conflicts")} type="button" aria-pressed={sortKey === "conflicts"}>
            Conflicts
          </Button>
        </div>

        <div
          className="rounded-xl border border-border bg-card/50 p-3 sm:p-4 space-y-6"
          role="region"
          aria-label="Evidence diagnostics by stance"
          aria-describedby="evidence-strength-keyboard-help"
          tabIndex={0}
          onKeyDown={handleListKeyDown}
        >
          {blocks.map((block) => (
            <section key={block.stance} className="space-y-3">
              <div className="flex items-center gap-2 border-b border-border pb-2">
                <h3 className="text-sm font-semibold tracking-tight text-foreground">{block.stance}</h3>
                <span className="text-xs text-muted-foreground">
                  {block.rows.length} claim{block.rows.length === 1 ? "" : "s"}
                </span>
              </div>
              <ul className="space-y-2">
                {block.rows.map((row) => {
                  const rk = rowKeyDiagnostic(row);
                  const idx = sortedIndexByKey.get(rk) ?? 0;
                  return (
                    <li key={rk}>
                      <div
                        className={cn(
                          "flex gap-0 rounded-lg border border-border bg-background overflow-hidden shadow-sm",
                          "hover:border-muted-foreground/25 transition-colors"
                        )}
                      >
                        <div
                          className={cn("w-1 shrink-0", gradeStripeClass(row.grade))}
                          aria-hidden
                        />
                        <div className="flex flex-1 flex-col sm:flex-row sm:items-stretch min-w-0 gap-3 p-3">
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-sm text-foreground leading-snug line-clamp-3">
                              {row.claim_text || (
                                <span className="text-muted-foreground italic">No graph text for this claim</span>
                              )}
                            </p>
                            <p className="text-[11px] font-mono text-muted-foreground">{row.claim_id}</p>
                          </div>
                          <div className="flex sm:flex-col sm:items-end sm:justify-between gap-2 shrink-0 border-t sm:border-t-0 sm:border-l border-border pt-2 sm:pt-0 sm:pl-3 sm:min-w-[7.5rem]">
                            <div className="flex sm:flex-col items-center sm:items-end gap-2">
                              <span className="text-xl font-semibold tabular-nums">{row.evidence_strength_score}</span>
                              <Badge variant={riskVariant(row.grade)}>{row.grade}</Badge>
                            </div>
                            <div className="text-[11px] text-muted-foreground text-right tabular-nums">
                              <div>Corr. {row.dimensions.corroboration_count}</div>
                              <div>Conflicts {row.dimensions.conflict_flags_count}</div>
                            </div>
                            <button
                              type="button"
                              className="text-sm font-medium text-primary underline-offset-2 hover:underline sm:self-end"
                              onClick={() => openDetailsByIndex(idx)}
                              onFocus={() => setFocusedRowIndex(idx)}
                              ref={(el) => {
                                detailsButtonRefs.current[idx] = el;
                              }}
                              aria-label={`View evidence details for ${row.claim_id} under ${block.stance}`}
                              aria-keyshortcuts="Enter Space ArrowDown ArrowUp Home End"
                            >
                              Details
                            </button>
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
      <EvidenceStrengthDrawer
        open={!!selected}
        diagnostic={selected}
        onOpenChange={(open) => {
          if (!open) setSelectedRowKey(null);
        }}
      />
    </DebateResultsSection>
  );
}
