import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DebateResultsSection } from "@/components/debate/DebateResultsSection";
import type { ScenarioSimulationModel } from "@/lib/types";

export interface ScenarioSimulatorPanelProps {
  simulationModel: ScenarioSimulationModel | undefined;
}

export function ScenarioSimulatorPanel({ simulationModel }: ScenarioSimulatorPanelProps) {
  const [selectedToggleId, setSelectedToggleId] = useState<string | null>(null);
  if (!simulationModel) return null;

  const toggles = useMemo(
    () => [
      ...simulationModel.assumptions.map((a) => ({ id: a.id, label: a.label, type: "assumption" as const })),
      ...simulationModel.cruxes.map((c) => ({ id: c.id, label: c.label, type: "crux" as const })),
    ],
    [simulationModel]
  );
  const activeToggleId = selectedToggleId ?? toggles[0]?.id ?? null;
  const activeDelta =
    simulationModel.delta_projection.find((d) => d.toggle_id === activeToggleId) ??
    simulationModel.delta_projection[0];

  return (
    <DebateResultsSection
      id="results-scenario-simulator"
      title="Scenario simulator"
      description="Toggle assumptions and crux outcomes to inspect sensitivity."
    >
      <div className="space-y-4" data-testid="scenario-simulator-panel">
        <div className="flex flex-wrap gap-2">
          {toggles.map((toggle) => (
            <Button
              key={toggle.id}
              type="button"
              size="sm"
              variant={toggle.id === activeToggleId ? "default" : "outline"}
              onClick={() => setSelectedToggleId(toggle.id)}
              aria-pressed={toggle.id === activeToggleId}
            >
              {toggle.label}
              <span className="sr-only"> {toggle.type}</span>
            </Button>
          ))}
        </div>

        {!activeDelta ? (
          <p className="text-sm text-muted-foreground">No delta projection available.</p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge variant="outline">Applied: {activeDelta.applied_state}</Badge>
              <Badge variant="outline">Impacted claims: {activeDelta.impacted_claim_ids.length}</Badge>
              <Badge variant="outline">Impacted options: {activeDelta.impacted_option_ids.length}</Badge>
            </div>

            <div className="grid lg:grid-cols-2 gap-4">
              <div className="rounded-lg border border-border p-3">
                <p className="font-medium mb-2">Recommendation rank changes</p>
                <ul className="space-y-1 text-sm">
                  {activeDelta.recommendation_rank_changes.map((change) => (
                    <li key={change.option_id}>
                      <span className="font-mono">{change.option_id}</span>: {change.before_rank} {"->"} {change.after_rank} ({change.delta >= 0 ? "+" : ""}{change.delta})
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="font-medium mb-2">Confidence changes</p>
                <ul className="space-y-1 text-sm">
                  {activeDelta.confidence_changes.map((change) => (
                    <li key={change.option_id}>
                      <span className="font-mono">{change.option_id}</span>: {change.before.toFixed(2)} {"->"} {change.after.toFixed(2)} ({change.delta >= 0 ? "+" : ""}{change.delta.toFixed(2)})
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
