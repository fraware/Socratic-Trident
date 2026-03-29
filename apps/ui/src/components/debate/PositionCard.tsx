import { FileText, Target, HelpCircle, AlertCircle } from "lucide-react";
import type { Position, Claim, EvidenceItem } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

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

      {position.argument && <p className="text-foreground mb-4">{position.argument}</p>}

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
