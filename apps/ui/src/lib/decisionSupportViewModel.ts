import type { DecisionSupport, DecisionSupportOption } from "@/lib/types";

export interface DecisionSupportCardVm {
  id: string;
  title: string;
  recommended: boolean;
  utilityScore: number;
  confidenceLabel: "Low confidence" | "Medium confidence" | "High confidence";
  confidenceIntervalText: string;
  riskText: string;
  safeNextStep: string;
  links: {
    claimCount: number;
    cruxCount: number;
    evidenceCount: number;
  };
  source: DecisionSupportOption;
}

export interface DecisionSupportViewModel {
  topOptions: DecisionSupportCardVm[];
  totalOptions: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function confidenceLabelFromBand(
  band: DecisionSupportOption["confidence_band"]
): DecisionSupportCardVm["confidenceLabel"] {
  if (band === "high") return "High confidence";
  if (band === "mid") return "Medium confidence";
  return "Low confidence";
}

function utility(option: DecisionSupportOption): number {
  const upside = clamp(option.expected_upside.score_0_100, 0, 100);
  const downside = clamp(option.expected_downside.score_0_100, 0, 100);
  return Math.round(clamp(upside - 0.6 * downside, 0, 100));
}

export function buildDecisionSupportViewModel(
  decisionSupport: DecisionSupport | undefined
): DecisionSupportViewModel {
  if (!decisionSupport || !Array.isArray(decisionSupport.options)) {
    return { topOptions: [], totalOptions: 0 };
  }

  const cards = decisionSupport.options
    .map((option) => {
      const low = clamp(option.confidence_interval.low, 0, 1);
      const high = clamp(option.confidence_interval.high, low, 1);
      return {
        id: option.id,
        title: option.title,
        recommended: option.recommended,
        utilityScore: utility(option),
        confidenceLabel: confidenceLabelFromBand(option.confidence_band),
        confidenceIntervalText: `${Math.round(low * 100)}-${Math.round(high * 100)}%`,
        riskText: option.expected_downside.text,
        safeNextStep:
          option.safe_next_step ||
          "Run a reversible, low-cost probe before commitment.",
        links: {
          claimCount: option.links.claim_ids.length,
          cruxCount: option.links.crux_ids.length,
          evidenceCount: option.links.evidence_ids.length,
        },
        source: option,
      } satisfies DecisionSupportCardVm;
    })
    .sort((a, b) => {
      if (a.recommended !== b.recommended) return a.recommended ? -1 : 1;
      return b.utilityScore - a.utilityScore;
    });

  return {
    topOptions: cards.slice(0, 3),
    totalOptions: cards.length,
  };
}
