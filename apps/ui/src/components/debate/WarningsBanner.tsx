import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DisplayWarning } from "@/lib/types";

export interface WarningsBannerProps {
  warnings: DisplayWarning[];
}

export function WarningsBanner({ warnings }: WarningsBannerProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  if (warnings.length === 0) return null;

  const grouped = warnings.reduce(
    (acc, warning) => {
      const type = warning.type || "general";
      if (!acc[type]) acc[type] = [];
      acc[type].push(warning);
      return acc;
    },
    {} as Record<string, DisplayWarning[]>
  );

  const typeLabels: Record<string, string> = {
    uncited_claim: "Uncited Claims",
    unknown_evidence: "Unknown Evidence IDs",
    decoy_citation: "Decoy Citations",
    general: "General Warnings",
  };

  return (
    <div className="bg-warning-muted border border-warning/30 rounded-lg p-4 mb-6 animate-fade-in">
      <div className="flex items-start gap-3">
        <AlertTriangle className="h-5 w-5 text-warning shrink-0 mt-0.5" aria-hidden="true" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="font-medium text-foreground">Evidence warnings detected</h4>
              <p className="text-sm text-muted-foreground mt-0.5">
                {warnings.length} warning{warnings.length !== 1 ? "s" : ""} found during debate
                generation. Results are available but may have epistemic gaps.
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setIsExpanded(!isExpanded)}
              className="shrink-0"
              type="button"
              aria-expanded={isExpanded}
            >
              {isExpanded ? "Hide" : "Show"} details
            </Button>
          </div>

          {isExpanded && (
            <div className="mt-4 space-y-4">
              {Object.entries(grouped).map(([type, typeWarnings]) => (
                <div key={type}>
                  <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                    {typeLabels[type] || type.replace(/_/g, " ")} ({typeWarnings.length})
                  </h5>
                  <ul className="space-y-2">
                    {typeWarnings.map((warning, i) => (
                      <li key={i} className="text-sm bg-background border border-border rounded p-2">
                        <span className="text-foreground">{warning.message}</span>
                        {warning.claim_text && (
                          <p className="text-xs text-muted-foreground mt-1 italic">
                            Claim: &quot;{warning.claim_text}&quot;
                          </p>
                        )}
                        {warning.evidence_id && (
                          <code className="text-xs bg-muted px-1 py-0.5 rounded ml-1">
                            {warning.evidence_id}
                          </code>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
