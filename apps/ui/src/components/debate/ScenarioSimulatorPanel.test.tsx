import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ScenarioSimulatorPanel } from "./ScenarioSimulatorPanel";
import type { ScenarioSimulationModel } from "@/lib/types";

const model: ScenarioSimulationModel = {
  assumptions: [{ id: "a1", label: "Assumption A", default_state: "on", confidence: 0.6 }],
  cruxes: [{ id: "c1", label: "Crux C", states: ["supports", "uncertain", "opposes"], default_state: "uncertain" }],
  dependency_edges: [],
  base_outcomes: {
    option_ordering: ["opt_1"],
    option_confidence: [{ option_id: "opt_1", confidence: 0.7 }],
  },
  delta_projection: [
    {
      toggle_id: "a1",
      toggle_type: "assumption",
      applied_state: "off",
      recommendation_rank_changes: [{ option_id: "opt_1", before_rank: 1, after_rank: 1, delta: 0 }],
      confidence_changes: [{ option_id: "opt_1", before: 0.7, after: 0.65, delta: -0.05 }],
      impacted_claim_ids: ["claim_1"],
      impacted_option_ids: ["opt_1"],
      top_impact_drivers: [{ source_id: "a1", target_id: "opt_1", contribution: 0.3 }],
    },
  ],
};

describe("ScenarioSimulatorPanel", () => {
  it("renders with toggle controls and deltas", () => {
    render(<ScenarioSimulatorPanel simulationModel={model} />);
    expect(screen.getByText("Scenario simulator")).toBeInTheDocument();
    expect(screen.getByText(/Recommendation rank changes/i)).toBeInTheDocument();
    expect(screen.getByText(/Confidence changes/i)).toBeInTheDocument();
  });

  it("switches active toggle when clicked", () => {
    render(<ScenarioSimulatorPanel simulationModel={model} />);
    expect(screen.getByText("Assumptions")).toBeInTheDocument();
    expect(screen.getByText("Cruxes")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Assumption A/i }));
    expect(screen.getByText(/Scenario:\s*Baseline \(not applied\)/i)).toBeInTheDocument();
  });
});
