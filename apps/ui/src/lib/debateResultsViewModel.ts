import type {
  ResponseBundle,
  Position,
  Synthesis,
  EvidenceItem,
  DisplayWarning,
  ArgumentGraph,
  TournamentResult,
  DebateRound,
  DecisionSupport,
  ClaimEvidenceDiagnostic,
  ScenarioSimulationModel,
} from "@/lib/types";

/**
 * Normalized view of debate results for display and export.
 * Single source of truth for nested vs flat bundle shapes.
 */
export interface DebateResultsViewModel {
  positions: Position[];
  synthesis: Synthesis | null;
  argumentGraph: ArgumentGraph | undefined;
  tournament: TournamentResult | undefined;
  decisionSupport: DecisionSupport | undefined;
  claimEvidenceDiagnostics: ClaimEvidenceDiagnostic[] | undefined;
  scenarioSimulator: ScenarioSimulationModel | undefined;
  rounds: DebateRound[] | undefined;
  evidencePack: Record<string, EvidenceItem>;
  warnings: DisplayWarning[];
  /** When true, UI may show an explicit empty state if tournament data is absent. */
  expectedTournament: boolean;
  /** When true, UI should fail-closed if decision support data is absent. */
  expectedDecisionSupport: boolean;
  /** When true, UI should fail-closed if claim evidence diagnostics data is absent. */
  expectedClaimEvidenceDiagnostics: boolean;
  /** When true, UI should fail-closed if scenario simulator data is absent. */
  expectedScenarioSimulator: boolean;
  /** When true, UI may show an explicit empty state if rounds data is absent. */
  expectedMultiRound: boolean;
}

function flattenEvidencePack(
  packRaw: Record<string, unknown> | undefined
): Record<string, EvidenceItem> {
  if (!packRaw || typeof packRaw !== "object") {
    return {};
  }

  if (
    Array.isArray(packRaw.provided) ||
    Array.isArray(packRaw.retrieved) ||
    Array.isArray(packRaw.decoy) ||
    Array.isArray(packRaw.decoys) ||
    Array.isArray(packRaw.withheld)
  ) {
    const allEvidence: Array<{ evidence_id?: string; id?: string; [key: string]: unknown }> = [
      ...(Array.isArray(packRaw.provided) ? packRaw.provided : []),
      ...(Array.isArray(packRaw.retrieved) ? packRaw.retrieved : []),
      ...(Array.isArray(packRaw.decoy) ? packRaw.decoy : []),
      ...(Array.isArray(packRaw.decoys) ? packRaw.decoys : []),
      ...(Array.isArray(packRaw.withheld) ? packRaw.withheld : []),
    ];

    return allEvidence.reduce((acc, item) => {
      const evidenceId = item.evidence_id || item.id;
      if (evidenceId) {
        acc[evidenceId] = {
          id: evidenceId,
          evidence_id: evidenceId,
          ...item,
        } as EvidenceItem;
      }
      return acc;
    }, {} as Record<string, EvidenceItem>);
  }

  return packRaw as Record<string, EvidenceItem>;
}

/**
 * Build the debate results view model from a bundle (or empty state when null).
 */
export function buildDebateResultsViewModel(
  bundle: ResponseBundle | null
): DebateResultsViewModel {
  if (!bundle) {
    return {
      positions: [],
      synthesis: null,
      argumentGraph: undefined,
      tournament: undefined,
      decisionSupport: undefined,
      claimEvidenceDiagnostics: undefined,
      scenarioSimulator: undefined,
      rounds: undefined,
      evidencePack: {},
      warnings: [],
      expectedTournament: false,
      expectedDecisionSupport: false,
      expectedClaimEvidenceDiagnostics: false,
      expectedScenarioSimulator: false,
      expectedMultiRound: false,
    };
  }

  const debateOutput = bundle.debate?.debate_output;
  const positions = debateOutput?.positions || bundle.positions || [];
  const synthesis =
    debateOutput?.synthesis || (bundle.synthesis as Synthesis) || null;
  const argumentGraph = debateOutput?.argument_graph;
  const tournament = debateOutput?.tournament;
  const decisionSupport = debateOutput?.decision_support as DecisionSupport | undefined;
  const claimEvidenceDiagnostics = debateOutput?.claim_evidence_diagnostics as
    | ClaimEvidenceDiagnostic[]
    | undefined;
  const scenarioSimulator = debateOutput?.simulation_model as
    | ScenarioSimulationModel
    | undefined;
  const rounds = debateOutput?.rounds;

  const packRaw = bundle.evidence_context?.pack || {};
  const evidencePack = flattenEvidencePack(packRaw as Record<string, unknown>);

  const warnings = bundle.display?.warnings || [];
  const expectedTournament = bundle.display?.expected_tournament === true;
  const expectedDecisionSupport = bundle.display?.expected_decision_support === true;
  const expectedClaimEvidenceDiagnostics =
    bundle.display?.expected_claim_evidence_diagnostics === true;
  const expectedScenarioSimulator =
    bundle.display?.expected_scenario_simulator === true;
  const expectedMultiRound = bundle.display?.expected_multi_round === true;

  return {
    positions,
    synthesis,
    argumentGraph,
    tournament,
    decisionSupport,
    claimEvidenceDiagnostics,
    scenarioSimulator,
    rounds,
    evidencePack,
    warnings,
    expectedTournament,
    expectedDecisionSupport,
    expectedClaimEvidenceDiagnostics,
    expectedScenarioSimulator,
    expectedMultiRound,
  };
}

/**
 * Positions list for contract checks (same extraction as the view model).
 */
export function getPositionsFromBundle(bundle: ResponseBundle): Position[] {
  const debateOutput = bundle.debate?.debate_output;
  return debateOutput?.positions || bundle.positions || [];
}

/**
 * Stable React key for a position card.
 */
export function getPositionStableKey(position: Position, index: number): string {
  const stanceId = (position as { stance_id?: string }).stance_id;
  if (stanceId && String(stanceId).length > 0) {
    return `stance_id:${stanceId}`;
  }
  if (position.title && position.title.trim().length > 0) {
    return `title:${position.title}`;
  }
  const stance = String(position.stance ?? "unknown");
  return `fallback:${index}:${stance}`;
}
