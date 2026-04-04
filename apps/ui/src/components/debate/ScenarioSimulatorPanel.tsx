import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DebateResultsSection } from "@/components/debate/DebateResultsSection";
import type { ScenarioSimulationModel } from "@/lib/types";

export interface ScenarioSimulatorPanelProps {
  simulationModel: ScenarioSimulationModel | undefined;
}

function formatAppliedState(applied: string, toggleType: "assumption" | "crux"): string {
  if (toggleType === "assumption") {
    if (applied === "off") return "Baseline (not applied)";
    if (applied === "on") return "Assumption on";
    return applied;
  }
  if (applied === "supports") return "Crux: supports";
  if (applied === "uncertain") return "Crux: uncertain";
  if (applied === "opposes") return "Crux: opposes";
  return applied;
}

export function ScenarioSimulatorPanel({ simulationModel }: ScenarioSimulatorPanelProps) {
  const [selectedToggleId, setSelectedToggleId] = useState<string | null>(null);
  if (!simulationModel) return null;

  const toggles = useMemo(
    () => [
      ...simulationModel.assumptions.map((a) => ({
        id: a.id,
        label: a.label,
        description: a.description,
        type: "assumption" as const,
      })),
      ...simulationModel.cruxes.map((c) => ({
        id: c.id,
        label: c.label,
        description: undefined as string | undefined,
        type: "crux" as const,
      })),
    ],
    [simulationModel]
  );
  const activeToggleId = selectedToggleId ?? toggles[0]?.id ?? null;
  const activeDelta =
    simulationModel.delta_projection.find((d) => d.toggle_id === activeToggleId) ??
    simulationModel.delta_projection[0];

  const assumptionToggles = toggles.filter((t) => t.type === "assumption");
  const cruxToggles = toggles.filter((t) => t.type === "crux");

  return (
    <DebateResultsSection
      id="results-scenario-simulator"
      title="Scenario simulator"
      description="Toggle assumptions and crux outcomes to inspect sensitivity."
    >
      <div className="space-y-4" data-testid="scenario-simulator-panel">
        <p className="text-sm text-muted-foreground leading-relaxed">
          Projections below are deterministic sensitivity outputs from the bundled model (not new LLM
          runs). Use them to see how rankings and confidence shift when an assumption or crux moves.
        </p>

        <div className="space-y-4">
          {assumptionToggles.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Assumptions
              </p>
              <div className="flex flex-wrap gap-2">
                {assumptionToggles.map((toggle) => (
                  <Button
                    key={toggle.id}
                    type="button"
                    size="sm"
                    variant={toggle.id === activeToggleId ? "default" : "outline"}
                    onClick={() => setSelectedToggleId(toggle.id)}
                    aria-pressed={toggle.id === activeToggleId}
                    title={toggle.description ?? toggle.label}
                    className="max-w-[min(100%,22rem)] text-left whitespace-normal h-auto min-h-9 py-2"
                  >
                    {toggle.label}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {cruxToggles.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Cruxes
              </p>
              <div className="flex flex-wrap gap-2">
                {cruxToggles.map((toggle) => (
                  <Button
                    key={toggle.id}
                    type="button"
                    size="sm"
                    variant={toggle.id === activeToggleId ? "default" : "outline"}
                    onClick={() => setSelectedToggleId(toggle.id)}
                    aria-pressed={toggle.id === activeToggleId}
                    title={toggle.label}
                    className="max-w-[min(100%,22rem)] text-left whitespace-normal h-auto min-h-9 py-2"
                  >
                    {toggle.label}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </div>

        {!activeDelta ? (
          <p className="text-sm text-muted-foreground">No delta projection available.</p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge variant="outline">
                Scenario:{" "}
                {formatAppliedState(activeDelta.applied_state, activeDelta.toggle_type)}
              </Badge>
              <Badge variant="outline">Impacted claims: {activeDelta.impacted_claim_ids.length}</Badge>
              <Badge variant="outline">Impacted options: {activeDelta.impacted_option_ids.length}</Badge>
            </div>

            <div className="grid lg:grid-cols-2 gap-4">
              <div className="rounded-lg border border-border p-3">
                <p className="font-medium mb-2">Recommendation rank changes</p>
                <ul className="space-y-1 text-sm">
                  {activeDelta.recommendation_rank_changes.map((change) => (
                    <li key={change.option_id}>
                      <span className="font-mono">{change.option_id}</span>: {change.before_rank}{" "}
                      {"->"} {change.after_rank} ({change.delta >= 0 ? "+" : ""}
                      {change.delta})
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="font-medium mb-2">Confidence changes</p>
                <ul className="space-y-1 text-sm">
                  {activeDelta.confidence_changes.map((change) => (
                    <li key={change.option_id}>
                      <span className="font-mono">{change.option_id}</span>: {change.before.toFixed(2)}{" "}
                      {"->"} {change.after.toFixed(2)} ({change.delta >= 0 ? "+" : ""}
                      {change.delta.toFixed(2)})
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="rounded-lg border border-border p-3">
              <p className="font-medium mb-2">Top impact drivers</p>
              <ul className="space-y-1 text-sm">
                {activeDelta.top_impact_drivers.map((driver, idx) => (
                  <li key={`${driver.source_id}_${driver.target_id}_${idx}`}>
                    {driver.source_id} {"->"} {driver.target_id} (w={driver.contribution.toFixed(2)})
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </DebateResultsSection>
  );
}
