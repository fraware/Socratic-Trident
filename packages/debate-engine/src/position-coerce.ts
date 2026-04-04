/**
 * Normalize model-produced Position-shaped JSON before Ajv validation.
 * Prime / GPT models often omit nested objects, use wrong stance strings, or skip evidence reliability.
 */

import type { Stance } from "./types.js";

export type PositionCoercionIdentity = {
  stance: Stance;
  provider: string;
  model: string;
};

const SOURCE_TYPES = new Set(["paper", "report", "dataset", "book", "article", "other"]);
const CLAIM_TYPES = new Set(["factual", "causal", "normative", "forecast"]);
const STRENGTHS = new Set(["high", "medium", "low"]);

/** Models sometimes return `{ "0": {...}, "1": {...} }` instead of a JSON array. */
function keyClaimsListFromModel(raw: unknown): unknown[] {
  if (Array.isArray(raw)) {
    return raw;
  }
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const o = raw as Record<string, unknown>;
    const keys = Object.keys(o)
      .filter((k) => /^\d+$/.test(k))
      .sort((a, b) => Number(a) - Number(b));
    if (keys.length > 0) {
      return keys.map((k) => o[k]);
    }
  }
  return [];
}

function normalizeKeyClaimEntry(raw: unknown): unknown {
  if (typeof raw === "string") {
    const t = raw.trim();
    if (t.startsWith("{")) {
      try {
        return JSON.parse(t) as unknown;
      } catch {
        return { text: raw };
      }
    }
    return { text: raw };
  }
  return raw;
}

function coerceKeyClaim(raw: unknown, index: number): Record<string, unknown> {
  const normalized = normalizeKeyClaimEntry(raw);
  if (!normalized || typeof normalized !== "object" || Array.isArray(normalized)) {
    return {
      claim_id: `claim_${index + 1}`,
      text: "",
      type: "factual",
      strength: "medium",
      supported_by: [] as string[],
      attacked_by: [] as string[],
      assumptions: ["unspecified"],
      uncertainty_note: null
    };
  }
  const c = normalized as Record<string, unknown>;
  let text = typeof c.text === "string" ? c.text : "";
  if (!text.trim()) {
    for (const alt of ["statement", "claim", "body", "description", "summary"] as const) {
      const v = c[alt];
      if (typeof v === "string" && v.trim()) {
        text = v;
        break;
      }
    }
  }
  const typeStr = String(c.type ?? "").toLowerCase();
  const strStr = String(c.strength ?? "").toLowerCase();
  const claimIdRaw = c.claim_id;
  const claimId =
    typeof claimIdRaw === "string" && claimIdRaw.trim().length > 0 ? claimIdRaw.trim() : `claim_${index + 1}`;
  return {
    claim_id: claimId,
    text,
    type: CLAIM_TYPES.has(typeStr) ? typeStr : "factual",
    strength: STRENGTHS.has(strStr) ? strStr : "medium",
    supported_by: Array.isArray(c.supported_by)
      ? c.supported_by.filter((x): x is string => typeof x === "string")
      : [],
    attacked_by: Array.isArray(c.attacked_by)
      ? c.attacked_by.filter((x): x is string => typeof x === "string")
      : [],
    assumptions: Array.isArray(c.assumptions)
      ? c.assumptions.filter((x): x is string => typeof x === "string")
      : ["unspecified"],
    uncertainty_note:
      typeof c.uncertainty_note === "string" || c.uncertainty_note === null ? c.uncertainty_note : null
  };
}

function coerceEvidenceItem(raw: unknown, index: number): Record<string, unknown> {
  if (!raw || typeof raw !== "object") {
    return {
      evidence_id: `evidence_coerced_${index}`,
      uri: "about:blank",
      title: null,
      author: null,
      date: null,
      source_type: "other",
      excerpt: null,
      quote_span: null,
      sha256: null,
      reliability: { tier: 3, rationale: "Coerced default: model omitted evidence structure." },
      relevance: 1
    };
  }
  const e = raw as Record<string, unknown>;
  const stRaw =
    typeof e.source_type === "string" ? e.source_type.trim().toLowerCase() : "";
  const st = SOURCE_TYPES.has(stRaw) ? stRaw : "other";
  const relRaw = e.reliability;
  const rel = relRaw && typeof relRaw === "object" ? (relRaw as Record<string, unknown>) : {};
  const tierN = Number(rel.tier);
  const tier = tierN === 1 || tierN === 2 || tierN === 3 || tierN === 4 ? tierN : 3;
  const relN = Number(e.relevance);
  const relevance = relN === 0 || relN === 1 || relN === 2 || relN === 3 ? relN : 1;
  return {
    evidence_id: typeof e.evidence_id === "string" ? e.evidence_id : `evidence_${index}`,
    uri: typeof e.uri === "string" ? e.uri : "about:blank",
    title: typeof e.title === "string" || e.title === null ? e.title : null,
    author: typeof e.author === "string" || e.author === null ? e.author : null,
    date: typeof e.date === "string" || e.date === null ? e.date : null,
    source_type: st,
    excerpt: typeof e.excerpt === "string" || e.excerpt === null ? e.excerpt : null,
    quote_span:
      e.quote_span === null || (typeof e.quote_span === "object" && !Array.isArray(e.quote_span))
        ? e.quote_span
        : null,
    sha256: typeof e.sha256 === "string" || e.sha256 === null ? e.sha256 : null,
    reliability: {
      tier,
      rationale:
        typeof rel.rationale === "string" && rel.rationale.trim().length > 0
          ? rel.rationale
          : "Coerced: model omitted or invalid reliability.rationale."
    },
    relevance
  };
}

/**
 * Models / gateways sometimes return `[{ ...position }]`, `{ "position": {...} }`, or `{ "data": {...} }`.
 */
export function unwrapPositionModelJson(raw: unknown): unknown {
  if (raw === null || raw === undefined) {
    return raw;
  }
  if (Array.isArray(raw)) {
    if (raw.length === 1 && raw[0] && typeof raw[0] === "object" && !Array.isArray(raw[0])) {
      return unwrapPositionModelJson(raw[0]);
    }
    return raw;
  }
  if (typeof raw !== "object") {
    return raw;
  }
  const o = raw as Record<string, unknown>;
  for (const key of ["position", "data", "result", "output", "response"] as const) {
    const inner = o[key];
    if (inner && typeof inner === "object" && !Array.isArray(inner)) {
      const rec = inner as Record<string, unknown>;
      if (typeof rec.thesis === "string" || (rec.steelman && typeof rec.steelman === "object")) {
        return unwrapPositionModelJson(inner);
      }
    }
  }
  return raw;
}

/**
 * Deep-merge structural defaults so Ajv can validate.
 * When `identity` is set, canonical stance/model_ref are enforced (caller’s stance wins).
 */
export function coercePositionPayloadForValidation(
  raw: unknown,
  identity?: PositionCoercionIdentity
): unknown {
  const unwrapped = unwrapPositionModelJson(raw);
  if (!unwrapped || typeof unwrapped !== "object") {
    return unwrapped;
  }
  const o = unwrapped as Record<string, unknown>;
  const out: Record<string, unknown> = { ...o };

  if (identity) {
    out.stance = identity.stance;
    const sid =
      typeof out.stance_id === "string" && out.stance_id.trim().length > 0
        ? out.stance_id.trim()
        : `${identity.stance.toLowerCase()}_position`;
    out.stance_id = sid;

    if (!out.model_ref || typeof out.model_ref !== "object") {
      out.model_ref = { provider: identity.provider, model: identity.model, version: null };
    } else {
      const m = { ...(out.model_ref as Record<string, unknown>) };
      if (typeof m.provider !== "string" || !m.provider.trim()) {
        m.provider = identity.provider;
      }
      if (typeof m.model !== "string" || !m.model.trim()) {
        m.model = identity.model;
      }
      if (m.version === undefined) {
        m.version = null;
      }
      out.model_ref = m;
    }
  }

  if (typeof out.thesis !== "string") {
    out.thesis = "";
  }

  if (!out.steelman || typeof out.steelman !== "object") {
    const thesis = typeof out.thesis === "string" ? out.thesis : "";
    out.steelman = {
      argument_md: thesis,
      key_claims: [] as unknown[],
      best_supporting_evidence: [] as string[]
    };
  }
  const sm = { ...(out.steelman as Record<string, unknown>) };
  if (typeof sm.argument_md !== "string") {
    sm.argument_md = typeof out.thesis === "string" ? out.thesis : "";
  }
  const kc = keyClaimsListFromModel(sm.key_claims);
  sm.key_claims = kc.map((k, i) => coerceKeyClaim(k, i));
  if (!Array.isArray(sm.best_supporting_evidence)) {
    sm.best_supporting_evidence = [];
  } else {
    sm.best_supporting_evidence = (sm.best_supporting_evidence as unknown[])
      .map((x) => {
        if (typeof x === "string") {
          return x;
        }
        if (x && typeof x === "object" && !Array.isArray(x)) {
          const id = (x as Record<string, unknown>).evidence_id;
          if (typeof id === "string" && id.trim()) {
            return id.trim();
          }
        }
        return null;
      })
      .filter((x): x is string => typeof x === "string" && x.length > 0);
  }
  out.steelman = sm;

  if (!out.vulnerabilities || typeof out.vulnerabilities !== "object") {
    out.vulnerabilities = {
      best_counterarguments: [],
      disconfirming_evidence_needed: [],
      known_failure_modes: []
    };
  }
  const v = { ...(out.vulnerabilities as Record<string, unknown>) };
  for (const key of ["best_counterarguments", "disconfirming_evidence_needed", "known_failure_modes"] as const) {
    if (!Array.isArray(v[key])) {
      v[key] = [];
    } else {
      v[key] = (v[key] as unknown[]).filter((x): x is string => typeof x === "string");
    }
  }
  if (identity?.stance === "DEVILS_ADVOCATE") {
    const minClaimChars = 16;
    const claimTexts = (sm.key_claims as Array<Record<string, unknown>>)
      .map((c) => (typeof c.text === "string" ? c.text.trim() : ""))
      .filter((t) => t.length >= minClaimChars);
    const bcArr = v.best_counterarguments as string[];
    const bcWeak =
      bcArr.length === 0 || bcArr.every((s) => s.trim().length < minClaimChars);
    if (claimTexts.length >= 2 && bcWeak) {
      v.best_counterarguments = claimTexts.slice(0, 2);
    }
  }
  out.vulnerabilities = v;

  if (!Array.isArray(out.evidence)) {
    out.evidence = [];
  } else {
    out.evidence = (out.evidence as unknown[]).map((e, i) => coerceEvidenceItem(e, i));
  }

  if (!out.confidence || typeof out.confidence !== "object") {
    out.confidence = { overall: 2, calibration_note: "" };
  }
  const cf = { ...(out.confidence as Record<string, unknown>) };
  const ovRaw = cf.overall;
  const n = typeof ovRaw === "string" ? Number(ovRaw) : Number(ovRaw);
  const rounded = Number.isFinite(n) ? Math.round(n) : NaN;
  cf.overall =
    rounded === 0 || rounded === 1 || rounded === 2 || rounded === 3 || rounded === 4 || rounded === 5
      ? rounded
      : 2;
  if (typeof cf.calibration_note !== "string") {
    cf.calibration_note = "";
  }
  out.confidence = cf;

  if (!out.safety || typeof out.safety !== "object") {
    out.safety = { policy_flags: [] as string[] };
  }
  const s = { ...(out.safety as Record<string, unknown>) };
  if (!Array.isArray(s.policy_flags)) {
    s.policy_flags = [];
  } else {
    s.policy_flags = (s.policy_flags as unknown[]).filter((x): x is string => typeof x === "string");
  }
  out.safety = s;

  return out;
}
