import { Sparkles, MessageSquare, Check, Lightbulb, HelpCircle, GitBranch, AlertTriangle } from "lucide-react";
import type { Synthesis } from "@/lib/types";
import { mergeFollowUpQuestions } from "@/lib/synthesisMerge";
import { getCruxDisplayText, getCruxStableKey } from "@/lib/synthesisCrux";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

/** Legacy bundles without synthesis_provenance: only flag obvious error phrases (not normal words like "fallback"). */
function synthesisLooksDegradedLegacy(s: Synthesis): boolean {
  const blob = JSON.stringify(s).toLowerCase();
  return blob.includes("model failure") || blob.includes("upstream model");
}

function synthesisIsDegraded(s: Synthesis): boolean {
  if (s.synthesis_provenance === "deterministic_degraded") return true;
  if (s.synthesis_provenance === "model") return false;
  return synthesisLooksDegradedLegacy(s);
}

export interface SynthesisSectionProps {
  synthesis: Synthesis;
}

export function SynthesisSection({ synthesis }: SynthesisSectionProps) {
  const followUps = mergeFollowUpQuestions(synthesis);
  const hasRecommendedOnly =
    (!synthesis.next_questions || synthesis.next_questions.length === 0) &&
    (synthesis.recommended_next_questions?.length ?? 0) > 0;
  const degraded = synthesisIsDegraded(synthesis);

  return (
    <div
      id="results-synthesis"
      className="rounded-xl border border-border bg-muted/30 p-5 md:p-6 space-y-6 shadow-sm"
      role="region"
      aria-labelledby="synthesis-heading"
    >
      <h3
        id="synthesis-heading"
        className="font-serif text-xl font-semibold text-foreground flex items-center gap-2"
      >
        <Sparkles className="h-5 w-5 text-primary" aria-hidden="true" />
        Synthesis
      </h3>

      {degraded && (
        <Alert className="border-warning/40 bg-warning-muted text-warning-foreground [&>svg]:text-warning">
          <AlertTriangle className="h-4 w-4" aria-hidden />
          <AlertTitle>Degraded synthesis</AlertTitle>
          <AlertDescription>
            Some of this content was produced by fallback paths (for example after an upstream model
            error). Treat it as provisional; consider re-running the debate when the model service is
            healthy.
          </AlertDescription>
        </Alert>
      )}

      {/* Minimal Answer */}
      {synthesis.minimal_answer && (
        <div>
          <h4 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-1.5">
            <MessageSquare className="h-4 w-4 text-primary" aria-hidden="true" />
            Minimal Answer
          </h4>
          <p className="text-foreground bg-card p-4 rounded-lg border border-border">
            {synthesis.minimal_answer}
          </p>
        </div>
      )}

      {/* Common Ground */}
      {synthesis.common_ground && synthesis.common_ground.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-1.5">
            <Check className="h-4 w-4 text-pro" aria-hidden="true" />
            Common Ground
          </h4>
          <ul className="space-y-2">
            {synthesis.common_ground.map((item, i) => (
              <li
                key={`cg-${i}-${String(item).slice(0, 48)}`}
                className="text-sm text-foreground flex items-start gap-2"
              >
                <span className="text-pro" aria-hidden="true">
                  ✓
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Decision surface */}
      {synthesis.decision_surface &&
        (synthesis.decision_surface.if_assumption_A_then ||
          synthesis.decision_surface.if_assumption_not_A_then) && (
          <div>
            <h4 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-1.5">
              <GitBranch className="h-4 w-4 text-primary" aria-hidden="true" />
              Decision Surface
            </h4>
            <div className="space-y-2 text-sm text-foreground bg-card p-4 rounded-lg border border-border">
              {synthesis.decision_surface.if_assumption_A_then && (
                <p>
                  <span className="font-medium text-muted-foreground">If A: </span>
                  {synthesis.decision_surface.if_assumption_A_then}
                </p>
              )}
              {synthesis.decision_surface.if_assumption_not_A_then && (
                <p>
                  <span className="font-medium text-muted-foreground">If not A: </span>
                  {synthesis.decision_surface.if_assumption_not_A_then}
                </p>
              )}
            </div>
          </div>
        )}

      {/* Cruxes */}
      {synthesis.cruxes && synthesis.cruxes.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-1.5">
            <Lightbulb className="h-4 w-4 text-warning" aria-hidden="true" />
            Key Cruxes (Points of Disagreement)
          </h4>
          <ul className="space-y-2">
            {synthesis.cruxes.map((crux, i) => {
              const cruxText = getCruxDisplayText(crux);
              const cruxKey = getCruxStableKey(crux, i);

              return (
                <li
                  key={`${cruxKey}-${i}`}
                  className="text-sm text-foreground p-3 bg-warning-muted rounded-lg border border-warning/20"
                >
                  {cruxText}
                  {typeof crux === "object" && crux !== null && crux.why_it_matters && (
                    <div className="mt-2 text-xs text-muted-foreground italic">
                      {crux.why_it_matters}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Follow-up questions (merged) */}
      {followUps.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-1.5">
            <HelpCircle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            {hasRecommendedOnly ? "Recommended Next Questions" : "Questions for Further Inquiry"}
          </h4>
          <ul className="space-y-2">
            {followUps.map((q, i) => (
              <li
                key={`fq-${i}-${q.length}-${q.slice(0, 40)}`}
                className="text-sm text-muted-foreground flex items-start gap-2"
              >
                <span className="font-mono text-xs bg-muted px-1.5 rounded">{i + 1}</span>
                <span>{q}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Summary fallback */}
      {synthesis.summary && !synthesis.minimal_answer && (
        <p className="text-foreground">{synthesis.summary}</p>
      )}
    </div>
  );
}
