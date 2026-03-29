import { Badge } from "@/components/ui/badge";
import { DebateResultsSection } from "@/components/debate/DebateResultsSection";
import type { DecisionSupport } from "@/lib/types";
import { buildDecisionSupportViewModel } from "@/lib/decisionSupportViewModel";

export interface DecisionSupportPanelProps {
  decisionSupport: DecisionSupport | undefined;
}

export function DecisionSupportPanel({ decisionSupport }: DecisionSupportPanelProps) {
  if (!decisionSupport) return null;
  const vm = buildDecisionSupportViewModel(decisionSupport);
  if (vm.topOptions.length === 0) return null;

  return (
    <DebateResultsSection
      id="results-decision-support"
      title="What should I do now?"
      description={`Deterministic recommendation layer across ${vm.totalOptions} option${vm.totalOptions === 1 ? "" : "s"}.`}
    >
      <div className="space-y-4">
        {vm.topOptions.map((option) => (
          <article
            key={option.id}
            className="rounded-lg border border-border bg-muted/30 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-medium text-foreground">{option.title}</h4>
              {option.recommended ? <Badge>Recommended</Badge> : null}
              <Badge variant="outline">Utility {option.utilityScore}</Badge>
              <Badge variant="outline">{option.confidenceLabel}</Badge>
              <Badge variant="outline">CI {option.confidenceIntervalText}</Badge>
            </div>
            <p className="text-sm text-foreground">{option.source.expected_upside.text}</p>
            <p className="text-sm text-muted-foreground">{option.riskText}</p>
            <div className="text-sm">
              <span className="font-medium text-foreground">Reversible next step: </span>
              <span className="text-muted-foreground">{option.safeNextStep}</span>
            </div>
            <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
              <span className="rounded border border-border px-2 py-1">
                Claims: {option.links.claimCount}
              </span>
              <span className="rounded border border-border px-2 py-1">
                Cruxes: {option.links.cruxCount}
              </span>
              <span className="rounded border border-border px-2 py-1">
                Evidence refs: {option.links.evidenceCount}
              </span>
            </div>
          </article>
        ))}
      </div>
    </DebateResultsSection>
  );
}
