import { Badge } from "@/components/ui/badge";
import { DebateResultsSection } from "@/components/debate/DebateResultsSection";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import type { DecisionSupport } from "@/lib/types";
import { buildDecisionSupportViewModel } from "@/lib/decisionSupportViewModel";
import { cn } from "@/lib/utils";
import { ChevronDown, Sparkles } from "lucide-react";

export interface DecisionSupportPanelProps {
  decisionSupport: DecisionSupport | undefined;
}

function ScoreBar({ value, className }: { value: number; className?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div
      className={cn("h-2 w-full rounded-full bg-muted overflow-hidden", className)}
      role="presentation"
    >
      <div
        className="h-full rounded-full bg-foreground/80 transition-[width] duration-300"
        style={{ width: `${v}%` }}
      />
    </div>
  );
}

export function DecisionSupportPanel({ decisionSupport }: DecisionSupportPanelProps) {
  if (!decisionSupport) return null;
  const vm = buildDecisionSupportViewModel(decisionSupport);
  if (vm.topOptions.length === 0) return null;

  return (
    <DebateResultsSection
      id="results-decision-support"
      title="Decision support"
      description="Built from this debate: upside and downside are 0–100 judgments per stance (model when available, otherwise engine fallbacks), then blended into a utility score for ranking. Narratives below should reflect each stance’s thesis and risks—if you still see parallel boilerplate, expand the positions above. Advisory only."
    >
      <div className="space-y-8">
        <section
          className="rounded-xl border border-border bg-gradient-to-b from-muted/50 to-card p-4 sm:p-5"
          aria-label="Option comparison"
        >
          <h3 className="text-sm font-semibold text-foreground mb-3">Compare at a glance</h3>
          <ul className="space-y-4">
            {vm.topOptions.map((opt) => (
              <li key={opt.id} className="space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-sm font-medium text-foreground flex items-center gap-2">
                    {opt.recommended ? (
                      <Sparkles className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden />
                    ) : null}
                    {opt.title}
                    {opt.recommended ? (
                      <Badge className="text-[10px] px-1.5 py-0">Recommended</Badge>
                    ) : null}
                  </span>
                  <span className="text-xs font-mono text-muted-foreground tabular-nums">
                    Utility {opt.utilityScore}
                    <span className="text-muted-foreground/80 font-sans">
                      {" "}
                      · up {opt.upsideScore} / down {opt.downsideScore}
                    </span>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <ScoreBar value={opt.utilityScore} className="flex-1" />
                </div>
              </li>
            ))}
          </ul>
        </section>

        <div className="space-y-5">
          {vm.topOptions.map((option) => (
            <article
              key={option.id}
              className={cn(
                "rounded-xl border bg-card overflow-hidden shadow-sm",
                option.recommended
                  ? "border-primary/40 ring-1 ring-primary/20"
                  : "border-border"
              )}
            >
              <div
                className={cn(
                  "px-4 py-3 border-b flex flex-wrap items-center gap-2",
                  option.recommended ? "bg-primary/[0.06]" : "bg-muted/30"
                )}
              >
                <h4 className="font-semibold text-base text-foreground">{option.title}</h4>
                {option.recommended ? <Badge>Recommended</Badge> : null}
                <Badge variant="outline" className="font-mono text-xs">
                  CI {option.confidenceIntervalText}
                </Badge>
                <Badge variant="secondary" className="text-xs">
                  {option.confidenceLabel}
                </Badge>
              </div>

              <div className="p-4 sm:p-5 space-y-4">
                <div className="grid sm:grid-cols-3 gap-3">
                  <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] p-3 space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                      Utility (blended)
                    </p>
                    <p className="text-2xl font-semibold tabular-nums">{option.utilityScore}</p>
                    <ScoreBar value={option.utilityScore} className="bg-emerald-950/10" />
                  </div>
                  <div className="rounded-lg border border-sky-500/20 bg-sky-500/[0.05] p-3 space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-sky-900 dark:text-sky-200">
                      Upside
                    </p>
                    <p className="text-2xl font-semibold tabular-nums">{option.upsideScore}</p>
                    <ScoreBar value={option.upsideScore} className="bg-sky-950/10" />
                  </div>
                  <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.06] p-3 space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-900 dark:text-amber-200">
                      Downside risk
                    </p>
                    <p className="text-2xl font-semibold tabular-nums">{option.downsideScore}</p>
                    <ScoreBar value={option.downsideScore} className="bg-amber-950/10" />
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-3">
                  <div className="rounded-lg border border-border bg-muted/20 p-3">
                    <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 mb-2">
                      Why this option can work
                    </p>
                    <p className="text-sm text-foreground leading-relaxed">
                      {option.source.expected_upside.text}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/20 p-3">
                    <p className="text-xs font-semibold text-amber-900 dark:text-amber-200 mb-2">
                      What breaks it
                    </p>
                    <p className="text-sm text-muted-foreground leading-relaxed">{option.riskText}</p>
                  </div>
                </div>

                <div className="rounded-lg border border-dashed border-border bg-background/80 px-3 py-2.5">
                  <p className="text-xs font-semibold text-foreground mb-1">Suggested next step</p>
                  <p className="text-sm text-foreground">{option.safeNextStep}</p>
                </div>

                {option.source.earliest_disconfirming_signal?.trim() ? (
                  <div className="rounded-lg border border-border bg-muted/20 px-3 py-2 text-sm">
                    <p className="text-xs font-semibold text-foreground mb-1">Earliest disconfirming signal</p>
                    <p className="text-muted-foreground leading-relaxed">
                      {option.source.earliest_disconfirming_signal.trim()}
                    </p>
                  </div>
                ) : null}

                {(option.source.preconditions?.length || option.source.kill_criteria?.length) ? (
                  <Collapsible className="group rounded-lg border border-border bg-muted/15">
                    <CollapsibleTrigger className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-medium hover:bg-muted/40 rounded-lg">
                      <span>Structured conditions from the engine</span>
                      <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-data-[state=open]:rotate-180" />
                    </CollapsibleTrigger>
                    <CollapsibleContent className="px-3 pb-3 space-y-3 text-sm">
                      {option.source.preconditions && option.source.preconditions.length > 0 ? (
                        <div>
                          <p className="text-xs font-semibold text-muted-foreground mb-1.5">Preconditions</p>
                          <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
                            {option.source.preconditions.map((p, i) => (
                              <li key={`pre-${option.id}-${i}`}>{p}</li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                      {option.source.kill_criteria && option.source.kill_criteria.length > 0 ? (
                        <div>
                          <p className="text-xs font-semibold text-muted-foreground mb-1.5">Kill criteria</p>
                          <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
                            {option.source.kill_criteria.map((k, i) => (
                              <li key={`kill-${option.id}-${i}`}>{k}</li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                    </CollapsibleContent>
                  </Collapsible>
                ) : null}

                <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                  <span className="rounded-md bg-muted/60 px-2 py-1">{option.timeHorizon}</span>
                  <span className="rounded-md bg-muted/60 px-2 py-1">{option.reversibilityLabel}</span>
                  <span className="rounded-md bg-muted/60 px-2 py-1">{option.costLabel}</span>
                  {option.preconditionCount > 0 ? (
                    <span className="rounded-md bg-muted/60 px-2 py-1">
                      Preconditions: {option.preconditionCount}
                    </span>
                  ) : null}
                  {option.killCriteriaCount > 0 ? (
                    <span className="rounded-md bg-muted/60 px-2 py-1">
                      Kill criteria: {option.killCriteriaCount}
                    </span>
                  ) : null}
                </div>

                <div className="flex flex-wrap gap-2 text-xs text-muted-foreground border-t border-border pt-3">
                  <span className="rounded border border-border px-2 py-1 bg-muted/30">
                    Claims linked: {option.links.claimCount}
                  </span>
                  <span className="rounded border border-border px-2 py-1 bg-muted/30">
                    Cruxes: {option.links.cruxCount}
                  </span>
                  <span className="rounded border border-border px-2 py-1 bg-muted/30">
                    Evidence refs: {option.links.evidenceCount}
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>

        <p className="text-xs text-muted-foreground leading-relaxed border-t border-border pt-4">
          <span className="font-medium text-foreground">How utility is computed: </span>
          each option uses upside and downside scores (0–100). We compute{" "}
          <span className="font-mono">round(upside − 0.6 × downside)</span>, clamped to 0–100. A utility
          of <span className="font-mono">0</span> can mean high downside relative to upside, not a failed
          calculation.
        </p>
      </div>
    </DebateResultsSection>
  );
}
