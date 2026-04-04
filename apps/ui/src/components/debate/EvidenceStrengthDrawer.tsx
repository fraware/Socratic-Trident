import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ClaimEvidenceDiagnostic } from "@/lib/types";

export interface EvidenceStrengthDrawerProps {
  diagnostic: ClaimEvidenceDiagnostic | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function EvidenceStrengthDrawer({
  diagnostic,
  open,
  onOpenChange,
}: EvidenceStrengthDrawerProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Evidence diagnostic details</DialogTitle>
          <DialogDescription>
            {diagnostic
              ? `Claim ${diagnostic.claim_id} with grade ${diagnostic.grade} and score ${diagnostic.evidence_strength_score}.`
              : "No claim selected."}
          </DialogDescription>
        </DialogHeader>
        {!diagnostic ? null : (
          <div className="space-y-4">
            {diagnostic.claim_text ? (
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1">
                  Claim (from argument graph)
                </p>
                <p className="text-sm text-foreground leading-relaxed">{diagnostic.claim_text}</p>
              </div>
            ) : null}
            <div className="grid sm:grid-cols-2 gap-3 text-sm">
              <div className="rounded border border-border p-3">
                <p className="text-muted-foreground">Source quality</p>
                <p className="font-medium">{diagnostic.dimensions.source_quality}</p>
              </div>
              <div className="rounded border border-border p-3">
                <p className="text-muted-foreground">Recency</p>
                <p className="font-medium">{diagnostic.dimensions.recency_score}</p>
              </div>
              <div className="rounded border border-border p-3">
                <p className="text-muted-foreground">Citation integrity</p>
                <p className="font-medium">{diagnostic.dimensions.citation_integrity}</p>
              </div>
              <div className="rounded border border-border p-3">
                <p className="text-muted-foreground">Coverage</p>
                <p className="font-medium">{diagnostic.dimensions.coverage}</p>
              </div>
            </div>

            <div className="text-sm space-y-2">
              <p>
                <span className="font-medium">Supporting evidence IDs: </span>
                <span className="text-muted-foreground">
                  {diagnostic.supporting_evidence_ids.join(", ") || "none"}
                </span>
              </p>
              <p>
                <span className="font-medium">Conflicting evidence IDs: </span>
                <span className="text-muted-foreground">
                  {diagnostic.conflicting_evidence_ids.join(", ") || "none"}
                </span>
              </p>
            </div>

            {diagnostic.missing_evidence_notes.length > 0 && (
              <div className="rounded border border-border p-3">
                <p className="font-medium text-sm mb-2">Missing evidence notes</p>
                <ul className="list-disc pl-5 text-sm text-muted-foreground">
                  {diagnostic.missing_evidence_notes.map((note, idx) => (
                    <li key={`${diagnostic.claim_id}_note_${idx}`}>{note}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
