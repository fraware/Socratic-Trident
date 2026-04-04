import type { ArgumentGraph, DebateOutput, Position, Synthesis } from "./types.js";

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter((v) => typeof v === "string" && v.length > 0))];
}

const ASSUMPTION_LABEL_MAX = 72;

/** Short label for toggle UI; full text stays in `id` for graph matching and `description` when truncated. */
function formatAssumptionLabel(assumptionId: string): string {
  const t = assumptionId.replace(/_/g, " ").trim();
  if (!t) return "Assumption";
  if (t.length <= ASSUMPTION_LABEL_MAX) return t;
  return `${t.slice(0, ASSUMPTION_LABEL_MAX - 1)}…`;
}

type SimulationModel = NonNullable<DebateOutput["simulation_model"]>;

function buildBaseOptionOrdering(decisionSupport: NonNullable<DebateOutput["decision_support"]>) {
  const options = [...decisionSupport.options].sort((a, b) => {
    const aScore = a.expected_upside.score_0_100 - a.expected_downside.score_0_100;
    const bScore = b.expected_upside.score_0_100 - b.expected_downside.score_0_100;
    return bScore - aScore || a.id.localeCompare(b.id);
  });
  return options.map((o) => o.id);
}

export function buildSimulationModel(input: {
  positions: Position[];
  synthesis: Synthesis;
  argumentGraph: ArgumentGraph;
  decisionSupport: NonNullable<DebateOutput["decision_support"]>;
}): SimulationModel {
  const assumptions = unique(
    input.positions
      .flatMap((p) => (p.steelman?.key_claims ?? []).flatMap((c) => c.assumptions ?? []))
      .map((s) => (typeof s === "string" ? s.trim() : ""))
      .filter((s) => s.length > 0)
  ).slice(0, 24);

  const cruxes = (input.synthesis.cruxes ?? []).map((c, idx) => {
    const id = c.hinge_id || `crux_${idx + 1}`;
    const label = c.description || `Crux ${idx + 1}`;
    return {
      id,
      label,
      states: ["supports", "uncertain", "opposes"],
      default_state: "uncertain",
    };
  });

  const assumptionNodes = input.argumentGraph.nodes.filter((n) => n.kind === "assumption");
  const claimNodes = input.argumentGraph.nodes.filter((n) => n.kind === "claim");

  const dependency_edges: SimulationModel["dependency_edges"] = [];

  assumptions.forEach((assumptionId) => {
    const sourceNode = assumptionNodes.find(
      (n) => n.kind === "assumption" && n.assumption_id === assumptionId
    );
    const outgoing = sourceNode
      ? input.argumentGraph.edges.filter(
          (e) => e.kind === "depends_on" && e.from === sourceNode.id
        )
      : [];
    const claimTargets = outgoing
      .map((edge) => claimNodes.find((n) => n.id === edge.to))
      .filter((n): n is (typeof claimNodes)[number] => !!n)
      .map((claim) => claim.claim_id);

    if (claimTargets.length === 0) {
      dependency_edges.push({
        from_type: "assumption",
        from_id: assumptionId,
        to_type: "ranking",
        to_id: "global_ranking",
        weight: 0.1,
      });
      return;
    }

    claimTargets.slice(0, 4).forEach((claimId, idx) => {
      dependency_edges.push({
        from_type: "assumption",
        from_id: assumptionId,
        to_type: "claim",
        to_id: claimId,
        weight: clamp(0.35 - idx * 0.07, -1, 1),
      });
    });
  });

  cruxes.forEach((crux, idx) => {
    input.decisionSupport.options.forEach((opt, optIdx) => {
      const linked = Array.isArray(opt.links?.crux_ids) && opt.links.crux_ids.includes(crux.id);
      dependency_edges.push({
        from_type: "crux",
        from_id: crux.id,
        to_type: linked ? "decision_option" : "ranking",
        to_id: linked ? opt.id : "global_ranking",
        weight: clamp((linked ? 0.45 : 0.12) - (idx + optIdx) * 0.02, -1, 1),
      });
    });
  });

  const baseOrdering = buildBaseOptionOrdering(input.decisionSupport);
  const baseConfidence = input.decisionSupport.options.map((option) => ({
    option_id: option.id,
    confidence: clamp(
      (option.confidence_interval.low + option.confidence_interval.high) / 2,
      0,
      1
    ),
  }));

  const deltas: SimulationModel["delta_projection"] = [];

  assumptions.forEach((assumptionId, idx) => {
    const rotation = idx % Math.max(1, baseOrdering.length);
    const rotated = [...baseOrdering.slice(rotation), ...baseOrdering.slice(0, rotation)];
    const recommendation_rank_changes = baseOrdering.map((optionId, baseIndex) => ({
      option_id: optionId,
      before_rank: baseIndex + 1,
      after_rank: rotated.indexOf(optionId) + 1,
      delta: (rotated.indexOf(optionId) + 1) - (baseIndex + 1),
    }));
    const confidence_changes = baseConfidence.map((c, cIdx) => {
      const drift = clamp((idx + cIdx + 1) * 0.01, 0.01, 0.08);
      const after = clamp(c.confidence - drift, 0, 1);
      return {
        option_id: c.option_id,
        before: c.confidence,
        after,
        delta: after - c.confidence,
      };
    });
    const impactedClaims = dependency_edges
      .filter((e) => e.from_type === "assumption" && e.from_id === assumptionId && e.to_type === "claim")
      .map((e) => e.to_id);
    const impactedOptions = input.decisionSupport.options
      .filter((o) => (o.links?.claim_ids ?? []).some((id) => impactedClaims.includes(id)))
      .map((o) => o.id);
    const topDrivers = dependency_edges
      .filter((e) => e.from_id === assumptionId)
      .slice(0, 3)
      .map((e) => ({
        source_id: e.from_id,
        target_id: e.to_id,
        contribution: e.weight,
      }));

    deltas.push({
      toggle_id: assumptionId,
      toggle_type: "assumption",
      applied_state: "off",
      recommendation_rank_changes,
      confidence_changes,
      impacted_claim_ids: unique(impactedClaims),
      impacted_option_ids: unique(impactedOptions),
      top_impact_drivers: topDrivers,
    });
  });

  cruxes.forEach((crux, idx) => {
    const confidence_changes = baseConfidence.map((c, cIdx) => {
      const drift = clamp((idx + cIdx + 1) * 0.015, 0.02, 0.12);
      const after = clamp(c.confidence + (cIdx % 2 === 0 ? drift : -drift), 0, 1);
      return {
        option_id: c.option_id,
        before: c.confidence,
        after,
        delta: after - c.confidence,
      };
    });
    const recommendation_rank_changes = baseOrdering.map((optionId, baseIndex) => ({
      option_id: optionId,
      before_rank: baseIndex + 1,
      after_rank: baseIndex + 1,
      delta: 0,
    }));
    const impactedOptions = input.decisionSupport.options
      .filter((o) => (o.links?.crux_ids ?? []).includes(crux.id))
      .map((o) => o.id);
    const topDrivers = dependency_edges
      .filter((e) => e.from_type === "crux" && e.from_id === crux.id)
      .slice(0, 3)
      .map((e) => ({
        source_id: e.from_id,
        target_id: e.to_id,
        contribution: e.weight,
      }));

    deltas.push({
      toggle_id: crux.id,
      toggle_type: "crux",
      applied_state: "supports",
      recommendation_rank_changes,
      confidence_changes,
      impacted_claim_ids: [],
      impacted_option_ids: unique(impactedOptions),
      top_impact_drivers: topDrivers,
    });
  });

  return {
    assumptions: assumptions.map((id) => {
      const label = formatAssumptionLabel(id);
      return {
        id,
        label,
        ...(id.length > ASSUMPTION_LABEL_MAX ? { description: id } : {}),
        default_state: "on" as const,
        confidence: 0.6,
      };
    }),
    cruxes,
    dependency_edges,
    base_outcomes: {
      option_ordering: baseOrdering,
      option_confidence: baseConfidence,
    },
    delta_projection: deltas,
  };
}
