import { useState } from "react";
import { FileText, Target, HelpCircle, AlertCircle, ChevronDown } from "lucide-react";
import type { Position, Claim, EvidenceItem } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

function pickTrimmed(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t.length > 0 ? t : undefined;
}

/** Above this length, the full case starts collapsed with a preview. */
const ARGUMENT_COLLAPSE_THRESHOLD = 900;
const ARGUMENT_PREVIEW_CHARS = 480;

function severityBadgeProps(sev: string | undefined): {
  variant: "destructive" | "secondary" | "outline";
  className?: string;
  label: string;
} {
  const n = (sev || "").toLowerCase();
  if (n === "high") {
    return { variant: "destructive", label: "High" };
  }
  if (n === "medium") {
    return {
      variant: "outline",
      className: "border-warning/60 bg-warning-muted text-warning-foreground border",
      label: "Medium",
    };
  }
  if (n === "low") {
    return { variant: "secondary", label: "Low" };
  }
  return { variant: "outline", label: sev ? sev : "—" };
}

interface CitationChipProps {
  evidenceId: string;
  evidencePack: Record<string, EvidenceItem>;
  onClick: (id: string) => void;
}

function CitationChip({ evidenceId, evidencePack, onClick }: CitationChipProps) {
  const exists = !!evidencePack[evidenceId];

  return (
    <button
      type="button"
      onClick={() => onClick(evidenceId)}
      className={`
        inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-mono
        transition-colors cursor-pointer
        ${
          exists
            ? "bg-verify-muted text-verify hover:bg-verify/20"
            : "bg-warning-muted text-warning-foreground hover:bg-warning/20"
        }
      `}
      title={exists ? `View evidence: ${evidenceId}` : "Evidence not found"}
    >
      <FileText className="h-3 w-3" aria-hidden="true" />
      {evidenceId.slice(0, 8)}
      {!exists && <AlertCircle className="h-3 w-3" aria-hidden="true" />}
    </button>
  );
}

interface ClaimItemProps {
  claim: Claim;
  evidencePack: Record<string, EvidenceItem>;
  onEvidenceClick: (id: string) => void;
}

function ClaimItem({ claim, evidencePack, onEvidenceClick }: ClaimItemProps) {
  return (
    <li className="text-sm text-foreground">
      <span>{claim.text}</span>

      {claim.supported_by && claim.supported_by.length > 0 && (
        <span className="inline-flex flex-wrap gap-1 ml-2">
          {claim.supported_by.map((evidenceId) => (
            <CitationChip
              key={evidenceId}
              evidenceId={evidenceId}
              evidencePack={evidencePack}
              onClick={onEvidenceClick}
            />
          ))}
        </span>
      )}

      {claim.uncertainty_note && (
        <p className="text-xs text-muted-foreground italic mt-1 pl-3 border-l-2 border-muted">
          {claim.uncertainty_note}
        </p>
      )}
    </li>
  );
}

function PositionArgumentBlock({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const trimmed = text.trim();
  if (trimmed.length <= ARGUMENT_COLLAPSE_THRESHOLD) {
    return (
      <div className="mb-4 max-w-prose">
        <h4 className="text-sm font-semibold text-foreground mb-2">Full case</h4>
        <p className="text-foreground text-sm leading-relaxed whitespace-pre-wrap">{trimmed}</p>
      </div>
    );
  }
  const preview =
    trimmed.length > ARGUMENT_PREVIEW_CHARS
      ? `${trimmed.slice(0, ARGUMENT_PREVIEW_CHARS).trimEnd()}…`
      : trimmed;
  return (
    <div className="mb-4 max-w-prose">
      <h4 className="text-sm font-semibold text-foreground mb-2">Full case</h4>
      <p className="text-foreground text-sm leading-relaxed whitespace-pre-wrap">{preview}</p>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" className="mt-2 h-8 px-2 text-primary -ml-2" type="button">
            <ChevronDown
              className={cn("h-4 w-4 mr-1 transition-transform", open && "rotate-180")}
              aria-hidden
            />
            {open ? "Show less" : "Expand full case"}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <p className="text-foreground text-sm leading-relaxed whitespace-pre-wrap pt-3 border-t border-border/60 mt-3">
            {trimmed}
          </p>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

export interface PositionCardProps {
  position: Position;
  evidencePack: Record<string, EvidenceItem>;
  onEvidenceClick: (id: string) => void;
}

export function PositionCard({ position, evidencePack, onEvidenceClick }: PositionCardProps) {
  const stanceSource =
    position.stance ?? (position as { stance_id?: string }).stance_id ?? "unknown";
  const stanceLabel = String(stanceSource).replace(/_/g, " ");
  const claims = position.key_claims || position.claims || [];
  const vulnerabilities = position.vulnerabilities || position.what_would_change_mind || [];

  const confidence = (position as { confidence?: { overall?: number; calibration_note?: string } })
    .confidence;
  const modelRef = (position as { model_ref?: { provider?: string; model?: string } }).model_ref;
  const revisionNote = pickTrimmed(
    (position as { revision_note?: unknown }).revision_note
  );
  const policyFlags = (position as { safety?: { policy_flags?: string[] } }).safety?.policy_flags?.filter(
    (f): f is string => typeof f === "string" && f.trim().length > 0
  );

  const stanceNorm = String(stanceSource);
  const isProponent =
    stanceNorm === "PROPONENT" ||
    stanceNorm === "pro" ||
    stanceNorm.toLowerCase().includes("pro");
  const isDevil =
    stanceNorm === "DEVILS_ADVOCATE" ||
    stanceNorm === "con" ||
    stanceNorm.toLowerCase().includes("devil") ||
    stanceNorm.toLowerCase().includes("con");

  const stanceClass = isProponent ? "pro" : isDevil ? "con" : "alt";
  const badgeClass = isProponent
    ? "bg-pro text-pro-foreground"
    : isDevil
      ? "bg-con text-con-foreground"
      : "bg-alt text-alt-foreground";

  return (
    <div className={`position-card ${stanceClass} flex flex-col h-full`} data-testid="position-card">
      <div className="flex items-center gap-2 mb-4">
        <span className={`px-2.5 py-1 text-xs font-semibold rounded ${badgeClass}`}>
          {stanceLabel}
        </span>
        {position.title && (
          <span className="text-sm font-medium text-foreground">{position.title}</span>
        )}
      </div>

      {typeof position.thesis === "string" && position.thesis.trim().length > 0 && (
        <div className="mb-4 rounded-lg border border-border/80 bg-muted/20 px-3 py-2.5">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">
            Thesis
          </h4>
          <p className="text-sm font-medium text-foreground leading-snug">{position.thesis.trim()}</p>
        </div>
      )}

      {position.argument && position.argument.trim().length > 0 && (
        <PositionArgumentBlock text={position.argument} />
      )}

      {claims.length > 0 && (
        <div className="mb-4">
          <h4 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-1.5">
            <Target className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
            Key claims
          </h4>
          <ul className="space-y-3">
            {claims.map((claim, i) => (
              <ClaimItem
                key={i}
                claim={typeof claim === "string" ? { text: claim } : claim}
                evidencePack={evidencePack}
                onEvidenceClick={onEvidenceClick}
              />
            ))}
          </ul>
        </div>
      )}

      {revisionNote && (
        <div className="mb-4 rounded-md border border-dashed border-border/80 bg-muted/25 px-3 py-2 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">Revision note: </span>
          {revisionNote}
        </div>
      )}

      {confidence &&
      (typeof confidence.overall === "number" ||
        (typeof confidence.calibration_note === "string" && confidence.calibration_note.trim())) ? (
        <div className="mb-4 rounded-md border border-border bg-card/60 px-3 py-2 text-xs">
          <p className="font-semibold text-foreground mb-1">Model confidence</p>
          {typeof confidence.overall === "number" ? (
            <p className="text-muted-foreground tabular-nums">Overall: {confidence.overall} / 5</p>
          ) : null}
          {confidence.calibration_note?.trim() ? (
            <p className="text-muted-foreground mt-1 leading-relaxed">{confidence.calibration_note.trim()}</p>
          ) : null}
        </div>
      ) : null}

      {modelRef && (modelRef.provider || modelRef.model) ? (
        <p className="mb-4 text-[11px] text-muted-foreground font-mono">
          {[modelRef.provider, modelRef.model].filter(Boolean).join(" · ")}
        </p>
      ) : null}

      {policyFlags && policyFlags.length > 0 ? (
        <div className="mb-4 rounded-md border border-warning/30 bg-warning-muted/50 px-3 py-2 text-xs text-warning-foreground">
          <p className="font-semibold mb-1">Safety flags</p>
          <ul className="list-disc pl-4 space-y-0.5">
            {policyFlags.map((f, i) => (
              <li key={`${f}-${i}`}>{f}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {vulnerabilities.length > 0 && (
        <div className="mt-auto pt-4 border-t border-border/50">
          <h4 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-1.5">
            <HelpCircle className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
            What would change this view
          </h4>
          <ul className="space-y-3 border-l-2 border-primary/25 pl-4 ml-0.5">
            {vulnerabilities.map((v, i) => {
              const vulnText = typeof v === "string" ? v : v?.text || "";
              const vulnSeverity = typeof v === "object" && v !== null ? v.severity : undefined;
              const sev = severityBadgeProps(
                typeof vulnSeverity === "string" ? vulnSeverity : undefined
              );

              return (
                <li
                  key={i}
                  className="text-sm text-foreground flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3"
                >
                  <span className="min-w-0 leading-relaxed">
                    <span className="font-mono text-xs text-muted-foreground mr-2">{i + 1}.</span>
                    {vulnText}
                  </span>
                  {vulnSeverity && (
                    <Badge
                      variant={sev.variant}
                      className={cn("shrink-0 self-start sm:mt-0.5", sev.className)}
                    >
                      {sev.label}
                    </Badge>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {position.uncertainty_note && (
        <p className="text-xs text-muted-foreground italic mt-3 p-2 bg-muted/50 rounded">
          {position.uncertainty_note}
        </p>
      )}
    </div>
  );
}
