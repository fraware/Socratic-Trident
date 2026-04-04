import type {
  ResponseBundle,
  Position,
  Synthesis,
  EvidenceItem,
  DisplayWarning,
  ArgumentGraph,
  ClaimNode,
  TournamentResult,
  DebateRound,
  DecisionSupport,
  ClaimEvidenceDiagnostic,
  ScenarioSimulationModel,
  Claim,
} from "@/lib/types";

function pickTrimmed(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t.length > 0 ? t : undefined;
}

function stringArrayUnique(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of items) {
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

/**
 * Map heterogeneous claim objects (debate-engine AtomicClaim, legacy shapes) to UI `Claim` with `text`.
 */
function normalizeClaimForUi(raw: unknown): Claim {
  if (typeof raw === "string") {
    const t = raw.trim();
    return { text: t };
  }
  if (!raw || typeof raw !== "object") {
    return { text: "" };
  }
  const o = raw as Record<string, unknown>;
  const text =
    pickTrimmed(o.text) ||
    pickTrimmed(o.statement) ||
    pickTrimmed(o.claim) ||
    pickTrimmed(o.description) ||
    "";
  let supported_by: string[] | undefined;
  if (Array.isArray(o.supported_by) && o.supported_by.every((x) => typeof x === "string")) {
    supported_by = o.supported_by as string[];
  } else if (Array.isArray(o.evidence_refs)) {
    supported_by = o.evidence_refs.filter((x): x is string => typeof x === "string");
  } else if (Array.isArray(o.citations)) {
    supported_by = o.citations.filter((x): x is string => typeof x === "string");
  }
  const uncertainty_note = pickTrimmed(o.uncertainty_note);
  return {
    ...(o as Claim),
    text,
    ...(supported_by && supported_by.length > 0 ? { supported_by } : {}),
    ...(uncertainty_note ? { uncertainty_note } : {}),
  };
}

/**
 * Coalesce alternate synthesis field names from models / older bundles into canonical UI fields.
 */
export function normalizeSynthesisForDebateUi(input: Synthesis | null): Synthesis | null {
  if (!input) return null;
  const raw = input as Synthesis & Record<string, unknown>;

  let minimal_answer = pickTrimmed(input.minimal_answer);
  if (!minimal_answer) {
    for (const k of ["summary", "executive_summary", "answer", "overview", "headline"] as const) {
      const v = raw[k];
      if (typeof v === "string" && v.trim()) {
        minimal_answer = v.trim();
        break;
      }
    }
  }

  let common_ground: string[] = Array.isArray(input.common_ground)
    ? input.common_ground
        .filter((x): x is string => typeof x === "string" && x.trim())
        .map((s) => s.trim())
    : [];
  if (common_ground.length === 0) {
    for (const k of ["areas_of_agreement", "shared_premises", "agreement_points"] as const) {
      const arr = raw[k];
      if (Array.isArray(arr)) {
        const parsed = arr
          .filter((x): x is string => typeof x === "string")
          .map((s) => s.trim())
          .filter(Boolean);
        if (parsed.length) {
          common_ground = stringArrayUnique(parsed);
          break;
        }
      }
    }
  }

  const extraNext: string[] = [];
  for (const k of ["open_questions", "follow_up_questions", "further_inquiry", "questions"] as const) {
    const arr = raw[k];
    if (!Array.isArray(arr)) continue;
    for (const x of arr) {
      if (typeof x === "string" && x.trim()) extraNext.push(x.trim());
    }
  }
  const baseNext = Array.isArray(input.next_questions)
    ? input.next_questions
        .filter((x): x is string => typeof x === "string")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const mergedNext =
    baseNext.length > 0
      ? stringArrayUnique([...baseNext, ...extraNext])
      : extraNext.length > 0
        ? stringArrayUnique(extraNext)
        : undefined;

  const out: Synthesis = { ...input };
  if (minimal_answer) out.minimal_answer = minimal_answer;
  if (common_ground.length > 0) out.common_ground = common_ground;
  if (mergedNext && mergedNext.length > 0) out.next_questions = mergedNext;

  return out;
}

/**
 * API / debate-engine positions often nest claims under `steelman`; `PositionCard` expects
 * flat `argument` + `key_claims` for display.
 */
export function normalizePositionForDebateUi(pos: Position): Position {
  const ext = pos as Position & {
    thesis?: string;
    steelman?: { argument_md?: string; key_claims?: Claim[] };
  };
  const sm = ext.steelman;
  const hasFlatThesis = typeof pos.thesis === "string" && pos.thesis.trim().length > 0;
  const nextThesis = hasFlatThesis
    ? pos.thesis!.trim()
    : typeof ext.thesis === "string" && ext.thesis.trim().length > 0
      ? ext.thesis.trim()
      : undefined;
  const hasFlatArgument = typeof pos.argument === "string" && pos.argument.trim().length > 0;
  const hasFlatClaims = Array.isArray(pos.key_claims) && pos.key_claims.length > 0;
  const nextArgument = hasFlatArgument
    ? pos.argument
    : typeof sm?.argument_md === "string" && sm.argument_md.trim().length > 0
      ? sm.argument_md
      : pos.argument;
  const rawClaims = hasFlatClaims
    ? pos.key_claims
    : Array.isArray(pos.claims) && pos.claims.length > 0
      ? pos.claims
      : Array.isArray(sm?.key_claims) && sm.key_claims.length > 0
        ? sm.key_claims
        : pos.key_claims;

  const normalizedClaims =
    Array.isArray(rawClaims) && rawClaims.length > 0 ? rawClaims.map(normalizeClaimForUi) : undefined;

  return {
    ...pos,
    ...(nextThesis !== undefined ? { thesis: nextThesis } : {}),
    ...(typeof nextArgument === "string" && nextArgument.trim().length > 0
      ? { argument: nextArgument }
      : {}),
    ...(normalizedClaims && normalizedClaims.length > 0 ? { key_claims: normalizedClaims } : {}),
  };
}

function normalizePositionsForDebateUi(positions: Position[]): Position[] {
  return positions.map(normalizePositionForDebateUi);
}

function enrichClaimEvidenceDiagnostics(
  diagnostics: ClaimEvidenceDiagnostic[] | undefined,
  graph: ArgumentGraph | undefined,
  positions: Position[]
): ClaimEvidenceDiagnostic[] | undefined {
  if (!diagnostics?.length) {
    return diagnostics;
  }
  const claimToPositionId = new Map<string, string>();
  for (const n of graph?.nodes ?? []) {
    if (n.kind === "claim") {
      const cn = n as ClaimNode;
      claimToPositionId.set(cn.claim_id, cn.position_id);
    }
  }
  const positionIdToStanceLabel = new Map<string, string>();
  for (const p of positions) {
    const sid = (p as { stance_id?: string }).stance_id;
    if (sid) {
      positionIdToStanceLabel.set(sid, String(p.stance ?? "").replace(/_/g, " "));
    }
  }
  const claimIdToText = new Map<string, string>();
  for (const n of graph?.nodes ?? []) {
    if (n.kind === "claim") {
      const cn = n as ClaimNode;
      if (cn.claim_id && typeof cn.claim_text === "string" && cn.claim_text.trim()) {
        claimIdToText.set(cn.claim_id, cn.claim_text.trim());
      }
    }
  }
  return diagnostics.map((d) => {
    const pid = claimToPositionId.get(d.claim_id);
    const stanceLabel = pid ? positionIdToStanceLabel.get(pid) : undefined;
    const claimText = claimIdToText.get(d.claim_id);
    return {
      ...d,
      ...(pid ? { position_id: pid } : {}),
      ...(stanceLabel ? { stance_label: stanceLabel } : {}),
      ...(claimText ? { claim_text: claimText } : {}),
    };
  });
}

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
  const rawPositions = debateOutput?.positions || bundle.positions || [];
  const positions = normalizePositionsForDebateUi(rawPositions);
  const synthesisRaw = debateOutput?.synthesis || (bundle.synthesis as Synthesis) || null;
  const synthesis = normalizeSynthesisForDebateUi(synthesisRaw);
  const argumentGraph = debateOutput?.argument_graph;
  const tournament = debateOutput?.tournament;
  const decisionSupport = debateOutput?.decision_support as DecisionSupport | undefined;
  const rawClaimEvidenceDiagnostics = debateOutput?.claim_evidence_diagnostics as
    | ClaimEvidenceDiagnostic[]
    | undefined;
  const claimEvidenceDiagnostics = enrichClaimEvidenceDiagnostics(
    rawClaimEvidenceDiagnostics,
    argumentGraph,
    positions
  );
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
  const raw = debateOutput?.positions || bundle.positions || [];
  return normalizePositionsForDebateUi(raw);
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
