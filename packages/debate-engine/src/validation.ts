/**
 * Schema validation for Debate Engine outputs.
 */

import Ajv from "ajv";
import addFormats from "ajv-formats";
import type { DecisionSupportOutput, Position, Stance, Synthesis } from "./types.js";
import {
  coercePositionPayloadForValidation,
  type PositionCoercionIdentity
} from "./position-coerce.js";

const STANCE_VALUES: Stance[] = [
  "PROPONENT",
  "DEVILS_ADVOCATE",
  "ALTERNATIVE_FRAMING",
  "CAUSAL_ANALYST",
  "METHODOLOGIST",
  "RISK_ASSESSOR"
];

// Do not use removeAdditional: it mutates inputs in place and can strip nested fields in
// ways that interact badly with repair/revalidation loops.
const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);

// Position schema
const positionSchema = {
  type: "object",
  required: [
    "stance_id",
    "stance",
    "model_ref",
    "thesis",
    "steelman",
    "vulnerabilities",
    "evidence",
    "confidence",
    "safety"
  ],
  properties: {
    stance_id: { type: "string" },
    stance: {
      type: "string",
      enum: ["PROPONENT", "DEVILS_ADVOCATE", "ALTERNATIVE_FRAMING", "CAUSAL_ANALYST", "METHODOLOGIST", "RISK_ASSESSOR"]
    },
    model_ref: {
      type: "object",
      required: ["provider", "model"],
      properties: {
        provider: { type: "string" },
        model: { type: "string" },
        version: { type: ["string", "null"] }
      }
    },
    thesis: { type: "string" },
    steelman: {
      type: "object",
      required: ["argument_md", "key_claims", "best_supporting_evidence"],
      properties: {
        argument_md: { type: "string" },
        key_claims: {
          type: "array",
          items: {
            type: "object",
            required: ["claim_id", "text", "type", "strength", "supported_by", "attacked_by", "assumptions"],
            properties: {
              claim_id: { type: "string" },
              text: { type: "string" },
              type: { type: "string", enum: ["factual", "causal", "normative", "forecast"] },
              strength: { type: "string", enum: ["high", "medium", "low"] },
              supported_by: { type: "array", items: { type: "string" } },
              attacked_by: { type: "array", items: { type: "string" } },
              assumptions: { type: "array", items: { type: "string" } },
              uncertainty_note: { type: ["string", "null"] }
            }
          }
        },
        best_supporting_evidence: { type: "array", items: { type: "string" } }
      }
    },
    vulnerabilities: {
      type: "object",
      required: ["best_counterarguments", "disconfirming_evidence_needed", "known_failure_modes"],
      properties: {
        best_counterarguments: { type: "array", items: { type: "string" } },
        disconfirming_evidence_needed: { type: "array", items: { type: "string" } },
        known_failure_modes: { type: "array", items: { type: "string" } }
      }
    },
    evidence: {
      type: "array",
      items: {
        type: "object",
        required: ["evidence_id", "uri", "source_type", "reliability", "relevance"],
        properties: {
          evidence_id: { type: "string" },
          uri: { type: "string" },
          title: { type: ["string", "null"] },
          author: { type: ["string", "null"] },
          date: { type: ["string", "null"] },
          source_type: {
            type: "string",
            enum: ["paper", "report", "dataset", "book", "article", "other"]
          },
          excerpt: { type: ["string", "null"] },
          quote_span: {
            type: ["object", "null"],
            properties: {
              start: { type: ["number", "null"] },
              end: { type: ["number", "null"] }
            }
          },
          sha256: { type: ["string", "null"] },
          reliability: {
            type: "object",
            required: ["tier", "rationale"],
            properties: {
              tier: { type: "number", enum: [1, 2, 3, 4] },
              rationale: { type: "string" }
            }
          },
          relevance: { type: "number", enum: [0, 1, 2, 3] }
        }
      }
    },
    confidence: {
      type: "object",
      required: ["overall", "calibration_note"],
      properties: {
        overall: { type: "number", enum: [0, 1, 2, 3, 4, 5] },
        calibration_note: { type: "string" }
      }
    },
    safety: {
      type: "object",
      required: ["policy_flags"],
      properties: {
        policy_flags: { type: "array", items: { type: "string" } }
      }
    }
  }
};

/**
 * Single-response envelope for default two-stance debates (Prime / reasoning models).
 * `working_notes` is optional scratch space (not rendered in the UI); `positions` must hold
 * PROPONENT then DEVILS_ADVOCATE so both stances share one completion budget.
 */
const dualDebatePositionsSchema = {
  type: "object",
  required: ["positions"],
  properties: {
    working_notes: { type: "string" },
    positions: {
      type: "array",
      minItems: 2,
      maxItems: 2,
      items: positionSchema
    }
  }
};

// Synthesis schema
const synthesisSchema = {
  type: "object",
  required: ["common_ground", "cruxes", "recommended_next_questions", "decision_surface", "minimal_answer"],
  properties: {
    common_ground: { type: "array", items: { type: "string" } },
    cruxes: {
      type: "array",
      items: {
        type: "object",
        required: ["hinge_id", "description", "which_evidence_would_move", "which_assumptions_drive"],
        properties: {
          hinge_id: { type: "string" },
          description: { type: "string" },
          which_evidence_would_move: { type: "array", items: { type: "string" } },
          which_assumptions_drive: { type: "array", items: { type: "string" } }
        }
      }
    },
    recommended_next_questions: { type: "array", items: { type: "string" } },
    decision_surface: {
      type: "object",
      required: ["if_assumption_A_then", "if_assumption_not_A_then"],
      properties: {
        if_assumption_A_then: { type: "string" },
        if_assumption_not_A_then: { type: "string" }
      }
    },
    minimal_answer: { type: "string" }
  }
};

const decisionSupportOptionSchema = {
  type: "object",
  required: [
    "id",
    "title",
    "recommended",
    "expected_upside",
    "expected_downside",
    "time_to_impact",
    "reversibility",
    "cost_level",
    "confidence_band",
    "confidence_interval",
    "preconditions",
    "kill_criteria",
    "links"
  ],
  properties: {
    id: { type: "string", minLength: 1 },
    title: { type: "string", minLength: 1 },
    recommended: { type: "boolean" },
    expected_upside: {
      type: "object",
      required: ["text", "score_0_100"],
      properties: {
        text: { type: "string", minLength: 1 },
        score_0_100: { type: "number" }
      }
    },
    expected_downside: {
      type: "object",
      required: ["text", "score_0_100"],
      properties: {
        text: { type: "string", minLength: 1 },
        score_0_100: { type: "number" }
      }
    },
    time_to_impact: { type: "string", enum: ["short", "medium", "long"] },
    reversibility: { type: "string", enum: ["high", "medium", "low"] },
    cost_level: { type: "string", enum: ["low", "medium", "high"] },
    confidence_band: { type: "string", enum: ["low", "mid", "high"] },
    confidence_interval: {
      type: "object",
      required: ["low", "high"],
      properties: {
        low: { type: "number" },
        high: { type: "number" }
      }
    },
    preconditions: { type: "array", items: { type: "string" } },
    kill_criteria: { type: "array", items: { type: "string" } },
    safe_next_step: { type: "string" },
    earliest_disconfirming_signal: { type: "string" },
    links: {
      type: "object",
      required: ["claim_ids", "crux_ids", "evidence_ids"],
      properties: {
        claim_ids: { type: "array", items: { type: "string" } },
        crux_ids: { type: "array", items: { type: "string" } },
        evidence_ids: { type: "array", items: { type: "string" } }
      }
    }
  }
};

const decisionSupportSchema = {
  type: "object",
  required: ["version", "computed_at", "options"],
  properties: {
    version: { type: "string", enum: ["decision_support.v1"] },
    computed_at: { type: "string", minLength: 1 },
    options: {
      type: "array",
      minItems: 1,
      items: decisionSupportOptionSchema
    }
  }
};

// Critique schema
const critiqueSchema = {
  type: "object",
  required: [
    "critique_id",
    "critic_stance_id",
    "target_stance_id",
    "summary",
    "key_criticisms",
    "suggested_improvements",
    "model_ref"
  ],
  properties: {
    critique_id: { type: "string" },
    critic_stance_id: { type: "string" },
    target_stance_id: { type: "string" },
    summary: { type: "string" },
    key_criticisms: {
      type: "array",
      items: {
        type: "object",
        required: ["criticism_id", "text", "type", "severity", "evidence_cited"],
        properties: {
          criticism_id: { type: "string" },
          claim_id: { type: ["string", "null"] },
          text: { type: "string" },
          type: {
            type: "string",
            enum: ["missing_evidence", "logical_gap", "unstated_assumption", "counterexample", "weak_reasoning"]
          },
          severity: { type: "string", enum: ["high", "medium", "low"] },
          evidence_cited: { type: "array", items: { type: "string" } },
          uncertainty_note: { type: ["string", "null"] }
        }
      }
    },
    suggested_improvements: { type: "array", items: { type: "string" } },
    model_ref: {
      type: "object",
      required: ["provider", "model"],
      properties: {
        provider: { type: "string" },
        model: { type: "string" },
        version: { type: ["string", "null"] }
      }
    }
  }
};

const validatePosition = ajv.compile(positionSchema);
const validateSynthesis = ajv.compile(synthesisSchema);
const validateDecisionSupport = ajv.compile(decisionSupportSchema);
const validateCritique = ajv.compile(critiqueSchema);

/** True when the payload looks like a model attempted synthesis (not an empty stub). */
function hasSynthesisLikeContent(o: Record<string, unknown>): boolean {
  const ma = o.minimal_answer;
  if (typeof ma === "string" && ma.trim().length > 0) return true;
  if (Array.isArray(o.cruxes) && o.cruxes.length > 0) return true;
  const ds = o.decision_surface;
  if (ds && typeof ds === "object" && !Array.isArray(ds)) {
    const d = ds as Record<string, unknown>;
    if (typeof d.if_assumption_A_then === "string" && d.if_assumption_A_then.trim().length > 0) {
      return true;
    }
    if (typeof d.if_assumption_not_A_then === "string" && d.if_assumption_not_A_then.trim().length > 0) {
      return true;
    }
  }
  if (Array.isArray(o.recommended_next_questions) && o.recommended_next_questions.length > 0) {
    return true;
  }
  if (Array.isArray(o.next_questions) && o.next_questions.length > 0) return true;
  return false;
}

function asStringArray(v: unknown): string[] {
  if (Array.isArray(v)) {
    return v.map((x) => String(x).trim()).filter((s) => s.length > 0);
  }
  if (typeof v === "string" && v.trim().length > 0) {
    return [v.trim()];
  }
  return [];
}

/**
 * Normalize common structured-output drift (missing nested arrays, string vs array, aliases)
 * so near-valid model JSON passes Ajv without calling the repair LLM.
 */
export function coerceSynthesisPayload(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return raw;
  }
  const src = raw as Record<string, unknown>;
  const o: Record<string, unknown> = { ...src };

  let cg = asStringArray(o.common_ground);
  if (cg.length === 0) {
    cg = ["Competing positions frame the question under different assumptions about evidence and scope."];
  }
  o.common_ground = cg;

  const cruxesRaw: unknown[] = Array.isArray(o.cruxes) ? o.cruxes : [];
  const cruxesOut: unknown[] = [];
  for (let i = 0; i < cruxesRaw.length; i++) {
    const c = cruxesRaw[i];
    if (typeof c === "string" && c.trim()) {
      cruxesOut.push({
        hinge_id: `hinge_${i + 1}`,
        description: c.trim(),
        which_evidence_would_move: ["Evidence that distinguishes which framing fits the facts"],
        which_assumptions_drive: ["Burden of proof", "scope"]
      });
      continue;
    }
    if (!c || typeof c !== "object" || Array.isArray(c)) {
      continue;
    }
    const cx = { ...(c as Record<string, unknown>) };
    const hid =
      typeof cx.hinge_id === "string" && cx.hinge_id.trim().length > 0
        ? cx.hinge_id.trim()
        : `hinge_${i + 1}`;
    cx.hinge_id = hid;
    let desc = cx.description;
    if (typeof desc !== "string" || !desc.trim()) {
      if (typeof cx.text === "string" && cx.text.trim()) {
        desc = cx.text.trim();
      } else {
        desc = "Unresolved disagreement between the stated positions";
      }
    }
    cx.description = desc;
    let wem = cx.which_evidence_would_move;
    if (!Array.isArray(wem)) {
      wem = typeof wem === "string" && wem.trim() ? [wem.trim()] : [];
    }
    cx.which_evidence_would_move = (wem as unknown[]).map((x) => String(x));
    if ((cx.which_evidence_would_move as string[]).length === 0) {
      cx.which_evidence_would_move = ["Discriminating evidence that resolves or narrows the disagreement"];
    }
    let wad = cx.which_assumptions_drive;
    if (!Array.isArray(wad)) {
      wad = typeof wad === "string" && wad.trim() ? [wad.trim()] : [];
    }
    cx.which_assumptions_drive = (wad as unknown[]).map((x) => String(x));
    if ((cx.which_assumptions_drive as string[]).length === 0) {
      cx.which_assumptions_drive = ["Evidence quality", "scope", "stated assumptions"];
    }
    cruxesOut.push(cx);
  }
  if (cruxesOut.length === 0) {
    cruxesOut.push({
      hinge_id: "hinge_1",
      description: "Which framing of the question is better supported by the available evidence?",
      which_evidence_would_move: ["Direct comparative evidence between the leading positions"],
      which_assumptions_drive: ["What counts as sufficient evidence", "problem scope"]
    });
  }
  o.cruxes = cruxesOut;

  let rq = asStringArray(o.recommended_next_questions);
  if (rq.length === 0) {
    rq = asStringArray(o.next_questions);
  }
  if (rq.length === 0) {
    rq = ["What single measurement or observation would most reduce uncertainty?"];
  }
  o.recommended_next_questions = rq;

  let ds = o.decision_surface;
  if (!ds || typeof ds !== "object" || Array.isArray(ds)) {
    ds = {};
  }
  const d = { ...(ds as Record<string, unknown>) };
  const a = d.if_assumption_A_then;
  const na = d.if_assumption_not_A_then;
  if (typeof a !== "string" || !String(a).trim()) {
    d.if_assumption_A_then =
      "If the leading position’s core assumptions hold, proceed with that path and explicit monitoring triggers.";
  } else {
    d.if_assumption_A_then = String(a).trim();
  }
  if (typeof na !== "string" || !String(na).trim()) {
    d.if_assumption_not_A_then =
      "If those assumptions fail, shift toward the alternative framing or a more conservative option.";
  } else {
    d.if_assumption_not_A_then = String(na).trim();
  }
  o.decision_surface = d;

  let minAns = o.minimal_answer;
  if (typeof minAns !== "string" || !minAns.trim()) {
    if (typeof o.summary === "string" && o.summary.trim()) {
      minAns = o.summary.trim();
    } else {
      minAns =
        "See common ground and cruxes: positions disagree on assumptions and what evidence would resolve the fork.";
    }
  }
  o.minimal_answer = String(minAns).trim();

  return o;
}

export interface DecisionSupportCoercionContext {
  positions: Position[];
  synthesis: Synthesis;
  computedAt: string;
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function clamp0100(n: number): number {
  return Math.round(Math.max(0, Math.min(100, n)));
}

function synthesisCruxIdList(synthesis: Synthesis): string[] {
  const out: string[] = [];
  for (const c of synthesis.cruxes ?? []) {
    if (typeof c === "object" && c !== null) {
      const o = c as { crux_id?: string; hinge_id?: string };
      if (typeof o.crux_id === "string" && o.crux_id.trim()) out.push(o.crux_id.trim());
      else if (typeof o.hinge_id === "string" && o.hinge_id.trim()) out.push(o.hinge_id.trim());
    }
  }
  return [...new Set(out)];
}

/**
 * Align model-produced decision_support with debate artifacts: stable option ids, clamped scores,
 * and trace links merged with stance/synthesis (model links kept when they reference real ids).
 */
export function coerceDecisionSupportPayload(
  raw: unknown,
  ctx: DecisionSupportCoercionContext
): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return raw;
  }
  const src = raw as Record<string, unknown>;
  const o: Record<string, unknown> = { ...src };
  o.version = "decision_support.v1";
  o.computed_at =
    typeof src.computed_at === "string" && src.computed_at.trim()
      ? src.computed_at.trim()
      : ctx.computedAt;

  const globalCrux = synthesisCruxIdList(ctx.synthesis);
  const optionsIn = Array.isArray(src.options) ? [...src.options] : [];
  const built: unknown[] = [];

  for (let i = 0; i < ctx.positions.length; i++) {
    const p = ctx.positions[i]!;
    const wantId = `opt_${p.stance_id}`;
    let opt = optionsIn.find(
      (x) => x && typeof x === "object" && !Array.isArray(x) && (x as Record<string, unknown>).id === wantId
    ) as Record<string, unknown> | undefined;
    if (!opt && optionsIn[i] && typeof optionsIn[i] === "object" && !Array.isArray(optionsIn[i])) {
      opt = { ...(optionsIn[i] as Record<string, unknown>) };
    }
    opt = opt ? { ...opt } : {};

    opt.id = wantId;
    const stanceTitle =
      typeof p.stance === "string" && p.stance.trim()
        ? p.stance
            .toLowerCase()
            .split("_")
            .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
            .join(" ")
        : `Option ${i + 1}`;
    if (typeof opt.title !== "string" || !opt.title.trim()) {
      opt.title = stanceTitle;
    }

    const claimIds = (p.steelman?.key_claims ?? []).map((c) => c.claim_id).filter(Boolean);
    const evIds = [...new Set((p.steelman?.key_claims ?? []).flatMap((c) => c.supported_by ?? []))];

    const eu =
      opt.expected_upside && typeof opt.expected_upside === "object" && !Array.isArray(opt.expected_upside)
        ? { ...(opt.expected_upside as Record<string, unknown>) }
        : {};
    if (typeof eu.text !== "string" || !String(eu.text).trim()) {
      eu.text = `Upside case for ${stanceTitle}, grounded in this debate’s generated stance and claims.`;
    } else {
      eu.text = String(eu.text).trim();
    }
    eu.score_0_100 = clamp0100(typeof eu.score_0_100 === "number" ? eu.score_0_100 : 55);
    opt.expected_upside = eu;

    const ed =
      opt.expected_downside &&
      typeof opt.expected_downside === "object" &&
      !Array.isArray(opt.expected_downside)
        ? { ...(opt.expected_downside as Record<string, unknown>) }
        : {};
    if (typeof ed.text !== "string" || !String(ed.text).trim()) {
      ed.text = `Downside for ${stanceTitle} if core assumptions, evidence, or counterarguments in this debate materialize.`;
    } else {
      ed.text = String(ed.text).trim();
    }
    ed.score_0_100 = clamp0100(typeof ed.score_0_100 === "number" ? ed.score_0_100 : 45);
    opt.expected_downside = ed;

    const ti = opt.time_to_impact;
    opt.time_to_impact = ti === "short" || ti === "medium" || ti === "long" ? ti : "medium";
    const rev = opt.reversibility;
    opt.reversibility = rev === "high" || rev === "medium" || rev === "low" ? rev : "medium";
    const cl = opt.cost_level;
    opt.cost_level = cl === "low" || cl === "medium" || cl === "high" ? cl : "medium";
    const cb = opt.confidence_band;
    opt.confidence_band = cb === "low" || cb === "mid" || cb === "high" ? cb : "mid";

    let ci = opt.confidence_interval;
    if (!ci || typeof ci !== "object" || Array.isArray(ci)) ci = {};
    const cir = { ...(ci as Record<string, unknown>) };
    let low = typeof cir.low === "number" ? cir.low : 0.5;
    let high = typeof cir.high === "number" ? cir.high : 0.75;
    low = clamp01(low);
    high = clamp01(high);
    if (high < low) {
      const t = low;
      low = high;
      high = t;
    }
    opt.confidence_interval = { low, high };

    const pre = Array.isArray(opt.preconditions)
      ? (opt.preconditions as unknown[]).map((x) => String(x).trim()).filter(Boolean)
      : [];
    opt.preconditions =
      pre.length > 0
        ? pre
        : (p.steelman?.key_claims ?? []).flatMap((c) => c.assumptions ?? []).slice(0, 4);

    const kill = Array.isArray(opt.kill_criteria)
      ? (opt.kill_criteria as unknown[]).map((x) => String(x).trim()).filter(Boolean)
      : [];
    opt.kill_criteria =
      kill.length > 0
        ? kill.slice(0, 8)
        : [
            ...(p.vulnerabilities?.disconfirming_evidence_needed ?? []).slice(0, 3),
            ...(p.vulnerabilities?.best_counterarguments ?? []).slice(0, 3)
          ].filter(Boolean);

    if (typeof opt.safe_next_step !== "string" || !opt.safe_next_step.trim()) {
      opt.safe_next_step =
        "Run a small, reversible probe tied to the top cruxes; measure disconfirming signals before scaling commitment.";
    } else {
      opt.safe_next_step = opt.safe_next_step.trim();
    }

    const linksRaw =
      opt.links && typeof opt.links === "object" && !Array.isArray(opt.links)
        ? (opt.links as Record<string, unknown>)
        : {};
    const claimSet = new Set(claimIds);
    const modelClaims = Array.isArray(linksRaw.claim_ids)
      ? (linksRaw.claim_ids as unknown[]).filter((x): x is string => typeof x === "string" && claimSet.has(x))
      : [];
    const modelEv = Array.isArray(linksRaw.evidence_ids)
      ? (linksRaw.evidence_ids as unknown[]).filter((x): x is string => typeof x === "string")
      : [];
    const cruxSet = new Set(globalCrux);
    const modelCrux = Array.isArray(linksRaw.crux_ids)
      ? (linksRaw.crux_ids as unknown[]).filter((x): x is string => typeof x === "string" && cruxSet.has(x))
      : [];

    opt.links = {
      claim_ids: modelClaims.length > 0 ? modelClaims : claimIds,
      crux_ids: modelCrux.length > 0 ? modelCrux : globalCrux,
      evidence_ids: modelEv.length > 0 ? [...new Set(modelEv)] : evIds
    };

    opt.recommended = opt.recommended === true;
    built.push(opt);
  }

  let bestI = 0;
  let bestU = -1;
  for (let j = 0; j < built.length; j++) {
    const op = built[j] as Record<string, unknown>;
    const u = (op.expected_upside as Record<string, unknown>)?.score_0_100;
    const n = typeof u === "number" ? u : 0;
    if (n > bestU) {
      bestU = n;
      bestI = j;
    }
  }

  let recCount = 0;
  for (let j = 0; j < built.length; j++) {
    if ((built[j] as Record<string, unknown>).recommended === true) recCount++;
  }
  if (recCount !== 1) {
    for (const b of built) (b as Record<string, unknown>).recommended = false;
    if (built[bestI]) (built[bestI] as Record<string, unknown>).recommended = true;
  }

  o.options = built;
  return o;
}

export function validateDecisionSupportSchema(
  ds: unknown,
  ctx: DecisionSupportCoercionContext
): ValidationResult {
  const coerced = coerceDecisionSupportPayload(ds, ctx);
  const ok = validateDecisionSupport(coerced);
  if (ok) {
    return { valid: true, errors: [], decision_support: coerced as DecisionSupportOutput };
  }
  const errors = validateDecisionSupport.errors
    ? getValidationErrorMessages(validateDecisionSupport.errors)
    : ["Invalid decision_support"];
  return { valid: false, errors };
}

// Export validateCritiqueSchema function
export function validateCritiqueSchema(critique: unknown): ValidationResult {
  const valid = validateCritique(critique);
  if (!valid) {
    const errors = validateCritique.errors ? getValidationErrorMessages(validateCritique.errors) : [];
    return { valid: false, errors };
  }
  return { valid: true, errors: [] };
}

// Export schemas for use with Structured Outputs
export { positionSchema, synthesisSchema, decisionSupportSchema, critiqueSchema, dualDebatePositionsSchema };

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  /** Populated by validatePositionSchemaAndSubstance when valid — always use for downstream, not raw model JSON. */
  normalized?: Position;
  /** Populated by validateSynthesisSchema when valid (raw or after structural coercion). */
  synthesis?: Synthesis;
  /** Populated by validateDecisionSupportSchema when valid (after coercion). */
  decision_support?: DecisionSupportOutput;
}

/**
 * Validate a Position object against the schema.
 */
export function validatePositionSchema(position: unknown): ValidationResult {
  const valid = validatePosition(position);
  if (!valid) {
    const errors = validatePosition.errors ? getValidationErrorMessages(validatePosition.errors) : [];
    return { valid: false, errors };
  }
  return { valid: true, errors: [] };
}

const MIN_THESIS_LEN = 12;
const MIN_ARGUMENT_MD_LEN = 32;
const MIN_CLAIM_TEXT_LEN = 16;

function thesisIsStancePlaceholder(thesis: string): boolean {
  const normalized = thesis.trim().replace(/\s+/g, "_").toUpperCase();
  return STANCE_VALUES.includes(normalized as Stance);
}

/**
 * Echoes of system/model metadata instead of arguing the user's question.
 * Exported for degraded synthesis and other callers.
 */
export function textLooksLikeModelMetadataEcho(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (t.length < 14) return false;
  const needles = [
    "summarizes the original model metadata",
    "original model metadata",
    "this position summarizes the",
    "the provider is openai",
    "the provider is anthropic",
    "the model is socratic-trident",
    "the model is socratic",
    "model_ref",
    "as an ai language model",
    "as a language model"
  ];
  return needles.some((n) => t.includes(n));
}

/** Model outputs that are schema-shaped but refuse to take a real argumentative stance. */
function thesisLooksLikeRefusalOrMissingContent(thesis: string): boolean {
  const t = thesis.trim().toLowerCase();
  if (t.includes("{{") && t.includes("}}")) return true;
  const needles = [
    "lacks a stated thesis",
    "no thesis was provided",
    "does not provide a thesis",
    "submission lacks",
    "unable to determine",
    "without a clear thesis",
    "not enough information",
    "insufficient information",
    "cannot identify a thesis",
    "does not contain a thesis",
    "no clear thesis"
  ];
  return needles.some((n) => t.includes(n));
}

/** Align with key_claims bar; 24+ chars rejected many valid short bullets from structured outputs. */
const MIN_DA_COUNTERARG_LEN = 16;
/** Either this many short bullets, or one longer paragraph below. */
const MIN_DA_COUNTERARGS = 2;
const MIN_DA_SINGLE_COUNTERARG_LEN = 48;
/** If there is only one key_claim, a long steelman still counts as substantive opposition. */
const MIN_DA_ARGUMENT_WHEN_ONE_CLAIM = 80;

/**
 * Reject schema-valid positions with empty or placeholder-only content so we do not
 * assemble bundles with hollow stances and degraded synthesis inputs.
 */
export function getPositionSubstanceErrors(position: Position): string[] {
  const errors: string[] = [];
  const thesis = typeof position.thesis === "string" ? position.thesis.trim() : "";
  if (thesis.length < MIN_THESIS_LEN) {
    errors.push(
      `Substance: thesis must be at least ${MIN_THESIS_LEN} non-whitespace characters (empty or too short)`
    );
  } else if (thesisIsStancePlaceholder(thesis)) {
    errors.push(
      "Substance: thesis must be a substantive sentence, not the stance label (e.g. not DEVILS_ADVOCATE or PROPONENT)"
    );
  } else if (thesisLooksLikeRefusalOrMissingContent(thesis)) {
    errors.push(
      "Substance: thesis must state a real argumentative position, not a meta-refusal about missing input"
    );
  } else if (textLooksLikeModelMetadataEcho(thesis)) {
    errors.push(
      "Substance: thesis must address the user's question, not describe the model, provider, or system metadata"
    );
  }
  const sm = position.steelman;
  const arg = typeof sm?.argument_md === "string" ? sm.argument_md.trim() : "";
  const claims = Array.isArray(sm?.key_claims) ? sm.key_claims : [];
  if (claims.length < 1) {
    errors.push("Substance: steelman.key_claims must contain at least one claim");
  }
  const shortClaims = claims.filter(
    (c) => typeof c?.text !== "string" || c.text.trim().length < MIN_CLAIM_TEXT_LEN
  );
  if (shortClaims.length > 0) {
    errors.push(
      `Substance: each key_claim.text must be at least ${MIN_CLAIM_TEXT_LEN} characters (${shortClaims.length} claim(s) too short)`
    );
  }
  const metaEchoClaims = claims.filter(
    (c) => typeof c?.text === "string" && c.text.trim().length >= MIN_CLAIM_TEXT_LEN && textLooksLikeModelMetadataEcho(c.text)
  );
  if (metaEchoClaims.length > 0) {
    errors.push(
      "Substance: key_claims must argue the topic; remove claims that only restate provider/model/system metadata"
    );
  }
  const hasSubstantiveClaim = claims.some(
    (c) => typeof c?.text === "string" && c.text.trim().length >= MIN_CLAIM_TEXT_LEN
  );
  if (arg.length < MIN_ARGUMENT_MD_LEN && !hasSubstantiveClaim) {
    errors.push(
      `Substance: steelman.argument_md must be at least ${MIN_ARGUMENT_MD_LEN} characters, or include a key_claim with text>=${MIN_CLAIM_TEXT_LEN} characters`
    );
  }
  if (position.stance === "DEVILS_ADVOCATE") {
    const substantiveClaimCount = claims.filter(
      (c) => typeof c?.text === "string" && c.text.trim().length >= MIN_CLAIM_TEXT_LEN
    ).length;
    // Prime/GPT-5 often returns rich key_claims but thin or empty best_counterarguments (token/schema pressure).
    if (substantiveClaimCount >= 2) {
      // Opposition is already evidenced by multiple claims; do not fail on counterargument bullets alone.
    } else if (substantiveClaimCount >= 1 && arg.length >= MIN_DA_ARGUMENT_WHEN_ONE_CLAIM) {
      // Single-claim DA with a developed argument_md (common when best_counterarguments is omitted).
    } else {
      const bc = Array.isArray(position.vulnerabilities?.best_counterarguments)
        ? position.vulnerabilities!.best_counterarguments
        : [];
      const trimmed = bc
        .filter((s): s is string => typeof s === "string")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      const shortBar = trimmed.filter((s) => s.length >= MIN_DA_COUNTERARG_LEN);
      const longest = trimmed.reduce((a, b) => (b.length > a.length ? b : a), "");
      const ok =
        shortBar.length >= MIN_DA_COUNTERARGS || longest.length >= MIN_DA_SINGLE_COUNTERARG_LEN;
      if (!ok) {
        errors.push(
          `Substance: DEVILS_ADVOCATE needs either at least 2 substantive key_claims, or ${MIN_DA_COUNTERARGS}+ counterarguments with text>=${MIN_DA_COUNTERARG_LEN} chars, or one counterargument>=${MIN_DA_SINGLE_COUNTERARG_LEN} chars, in vulnerabilities.best_counterarguments`
        );
      }
    }
  }
  return errors;
}

/** Schema validation plus minimum content checks for real debate positions. */
export function validatePositionSchemaAndSubstance(
  position: unknown,
  identity?: PositionCoercionIdentity
): ValidationResult {
  const coerced = coercePositionPayloadForValidation(position, identity);
  const schema = validatePositionSchema(coerced);
  if (!schema.valid) {
    return schema;
  }
  const substance = getPositionSubstanceErrors(coerced as Position);
  if (substance.length === 0) {
    return { valid: true, errors: [], normalized: coerced as Position };
  }
  return { valid: false, errors: substance };
}

/**
 * Validate a Synthesis object against the schema.
 * On failure, applies structural coercion when the payload looks like a partial model result,
 * then re-validates (avoids unnecessary repair LLM round-trips).
 */
export function validateSynthesisSchema(synthesis: unknown): ValidationResult {
  const okFirst = validateSynthesis(synthesis);
  if (okFirst) {
    return { valid: true, errors: [], synthesis: synthesis as unknown as Synthesis };
  }
  const errorsFirst = validateSynthesis.errors ? getValidationErrorMessages(validateSynthesis.errors) : [];

  if (typeof synthesis === "object" && synthesis !== null && !Array.isArray(synthesis)) {
    const record = synthesis as Record<string, unknown>;
    if (hasSynthesisLikeContent(record)) {
      const coerced = coerceSynthesisPayload(synthesis);
      const okSecond = validateSynthesis(coerced);
      if (okSecond) {
        return { valid: true, errors: [], synthesis: coerced as unknown as Synthesis };
      }
      const errorsSecond = validateSynthesis.errors
        ? getValidationErrorMessages(validateSynthesis.errors)
        : errorsFirst;
      return { valid: false, errors: errorsSecond.length > 0 ? errorsSecond : errorsFirst };
    }
  }

  return { valid: false, errors: errorsFirst.length > 0 ? errorsFirst : ["Invalid synthesis"] };
}

/**
 * Get validation errors as a formatted string.
 */
export function formatValidationErrors(errors: string[]): string {
  return errors.join("\n");
}

export function getValidationErrorMessages(errors: Array<{ instancePath: string; message?: string }>): string[] {
  return errors.map((e) => `${e.instancePath} ${e.message || ""}`.trim());
}
