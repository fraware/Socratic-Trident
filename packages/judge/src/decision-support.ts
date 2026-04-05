type PositionLike = {
  stance_id?: string;
  stance?: string;
  thesis?: string;
  confidence?: { overall?: number };
  steelman?: {
    key_claims?: Array<{
      claim_id?: string;
      supported_by?: string[];
      assumptions?: string[];
    }>;
  };
  vulnerabilities?: {
    best_counterarguments?: string[];
    disconfirming_evidence_needed?: string[];
  };
};

type TournamentLike = {
  rankings?: Array<{
    stance_id?: string;
    win_rate?: number;
    confidence_interval?: { low?: number; high?: number };
  }>;
};

type ScorecardLike = {
  position_scores?: Array<{
    stance_id?: string;
    overall?: number;
  }>;
};

type SynthesisLike = {
  cruxes?: Array<{ crux_id?: string; hinge_id?: string }>;
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function asArray<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

function uniqueStrings(values: Array<unknown>): string[] {
  const out = new Set<string>();
  for (const value of values) {
    if (typeof value === "string" && value.trim().length > 0) out.add(value);
  }
  return [...out];
}

function normalizeStanceLabel(position: PositionLike, index: number): string {
  if (typeof position.stance === "string" && position.stance.trim()) {
    return position.stance
      .toLowerCase()
      .split("_")
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
      .join(" ");
  }
  return `Option ${index + 1}`;
}

function inferTimeToImpact(score: number): "short" | "medium" | "long" {
  if (score >= 70) return "short";
  if (score >= 45) return "medium";
  return "long";
}

function inferConfidenceBand(low: number, high: number): "low" | "mid" | "high" {
  const width = high - low;
  if (width <= 0.2 && low >= 0.55) return "high";
  if (width <= 0.35) return "mid";
  return "low";
}

function deriveConfidenceInterval(
  rankingCi: { low?: number; high?: number } | undefined,
  confidenceOverall: number
): { low: number; high: number } {
  if (
    rankingCi &&
    typeof rankingCi.low === "number" &&
    typeof rankingCi.high === "number" &&
    rankingCi.low >= 0 &&
    rankingCi.high <= 1 &&
    rankingCi.high >= rankingCi.low
  ) {
    return { low: rankingCi.low, high: rankingCi.high };
  }
  const center = clamp(confidenceOverall / 5, 0, 1);
  return {
    low: clamp(center - 0.2, 0, 1),
    high: clamp(center + 0.2, 0, 1)
  };
}

export interface DecisionSupportPayload {
  version: "decision_support.v1";
  computed_at: string;
  options: Array<{
    id: string;
    title: string;
    recommended: boolean;
    expected_upside: { text: string; score_0_100: number };
    expected_downside: { text: string; score_0_100: number };
    time_to_impact: "short" | "medium" | "long";
    reversibility: "high" | "medium" | "low";
    cost_level: "low" | "medium" | "high";
    confidence_band: "low" | "mid" | "high";
    confidence_interval: { low: number; high: number };
    preconditions: string[];
    kill_criteria: string[];
    safe_next_step?: string;
    earliest_disconfirming_signal?: string;
    links: {
      claim_ids: string[];
      crux_ids: string[];
      evidence_ids: string[];
    };
  }>;
}

export function buildDeterministicDecisionSupport(input: {
  positions: unknown[];
  synthesis?: unknown;
  scorecard?: unknown;
  tournament?: unknown;
  computedAt?: string;
}): DecisionSupportPayload {
  try {
    const positions = asArray<PositionLike>(input.positions);
    const synthesis = (input.synthesis ?? {}) as SynthesisLike;
    const scorecard = (input.scorecard ?? {}) as ScorecardLike;
    const tournament = (input.tournament ?? {}) as TournamentLike;

    const rankingByStance = new Map(
      asArray<(NonNullable<TournamentLike["rankings"]>[number])>(tournament.rankings).map((r) => [r?.stance_id ?? "", r])
    );
    const scoreByStance = new Map(
      asArray<(NonNullable<ScorecardLike["position_scores"]>[number])>(scorecard.position_scores).map((s) => [s?.stance_id ?? "", s?.overall ?? 50])
    );
    const cruxIds = uniqueStrings(
      asArray<{ crux_id?: string; hinge_id?: string }>(synthesis.cruxes).flatMap((c) => [c?.crux_id, c?.hinge_id])
    );

    const scored = positions.map((position, index) => {
    const stanceId = typeof position.stance_id === "string" && position.stance_id.trim()
      ? position.stance_id
      : `stance_${index + 1}`;
    const ranking = rankingByStance.get(stanceId);
    const winRate = typeof ranking?.win_rate === "number" ? clamp(ranking.win_rate, 0, 1) : 0.5;
    const scoreOverall = clamp(
      typeof scoreByStance.get(stanceId) === "number" ? (scoreByStance.get(stanceId) as number) : 50,
      0,
      100
    );
    const confidenceOverall = clamp(position.confidence?.overall ?? 2.5, 0, 5);

    const utility = 0.45 * (winRate * 100) + 0.35 * scoreOverall + 0.2 * (confidenceOverall * 20);
    const upsideScore = Math.round(clamp(utility, 0, 100));
    const downsideScore = Math.round(clamp(100 - utility, 0, 100));
    const ci = deriveConfidenceInterval(ranking?.confidence_interval, confidenceOverall);

    const claims = asArray<{ claim_id?: string; supported_by?: string[]; assumptions?: string[] }>(
      position.steelman?.key_claims
    );
    const claimIds = uniqueStrings(claims.map((c) => c.claim_id));
    const evidenceIds = uniqueStrings(claims.flatMap((c) => c.supported_by ?? []));
    const assumptions = uniqueStrings(claims.flatMap((c) => c.assumptions ?? []));
    const counterarguments = uniqueStrings(position.vulnerabilities?.best_counterarguments ?? []);
    const disconfirming = uniqueStrings(position.vulnerabilities?.disconfirming_evidence_needed ?? []);

    const preconditions = assumptions.slice(0, 3);
    const killCriteria = [...disconfirming, ...counterarguments].slice(0, 3);
    const title = normalizeStanceLabel(position, index);
    const timeToImpact = inferTimeToImpact(upsideScore);
    const reversibility = killCriteria.length === 0 ? "high" : killCriteria.length === 1 ? "medium" : "low";
    const costLevel = claims.length >= 4 ? "high" : claims.length >= 2 ? "medium" : "low";

    const option: DecisionSupportPayload["options"][number] = {
      id: `opt_${stanceId}`,
      title,
      recommended: false,
      expected_upside: {
        text: `Upside if ${title} assumptions hold under current evidence profile.`,
        score_0_100: upsideScore
      },
      expected_downside: {
        text: `Downside exposure if key assumptions fail or counterarguments materialize.`,
        score_0_100: downsideScore
      },
      time_to_impact: timeToImpact,
      reversibility: reversibility as "high" | "medium" | "low",
      cost_level: costLevel as "low" | "medium" | "high",
      confidence_band: inferConfidenceBand(ci.low, ci.high),
      confidence_interval: ci,
      preconditions,
      kill_criteria: killCriteria,
      safe_next_step:
        preconditions.length > 0
          ? `Validate precondition: ${preconditions[0]}.`
          : "Run a small reversible trial to gather direct evidence.",
      links: {
        claim_ids: claimIds,
        crux_ids: cruxIds,
        evidence_ids: evidenceIds
      },
      ...(killCriteria[0] ? { earliest_disconfirming_signal: killCriteria[0] } : {})
    };
    return {
      stanceId,
      utility,
      option
    };
    });

    scored.sort((a, b) => b.utility - a.utility || a.stanceId.localeCompare(b.stanceId));
    if (scored[0]) scored[0].option.recommended = true;

    return {
      version: "decision_support.v1",
      computed_at: input.computedAt ?? new Date().toISOString(),
      options: scored.map((s) => s.option)
    };
  } catch {
    const fallbackOptions = asArray<PositionLike>(input.positions).map((p, i) => ({
      id: `opt_${p.stance_id ?? i + 1}`,
      title: normalizeStanceLabel(p, i),
      recommended: i === 0,
      expected_upside: { text: "Deterministic fallback upside estimate.", score_0_100: 50 },
      expected_downside: { text: "Deterministic fallback downside estimate.", score_0_100: 50 },
      time_to_impact: "medium" as const,
      reversibility: "medium" as const,
      cost_level: "medium" as const,
      confidence_band: "low" as const,
      confidence_interval: { low: 0.3, high: 0.7 },
      preconditions: [],
      kill_criteria: [],
      safe_next_step: "Collect additional evidence before committing.",
      links: { claim_ids: [], crux_ids: [], evidence_ids: [] }
    }));
    return {
      version: "decision_support.v1",
      computed_at: input.computedAt ?? new Date().toISOString(),
      options: fallbackOptions.length > 0 ? fallbackOptions : [{
        id: "opt_default",
        title: "Default Option",
        recommended: true,
        expected_upside: { text: "Insufficient data for deterministic scoring.", score_0_100: 50 },
        expected_downside: { text: "Insufficient data for deterministic scoring.", score_0_100: 50 },
        time_to_impact: "medium",
        reversibility: "medium",
        cost_level: "medium",
        confidence_band: "low",
        confidence_interval: { low: 0.3, high: 0.7 },
        preconditions: [],
        kill_criteria: [],
        safe_next_step: "Collect additional evidence before committing.",
        links: { claim_ids: [], crux_ids: [], evidence_ids: [] }
      }]
    };
  }
}
