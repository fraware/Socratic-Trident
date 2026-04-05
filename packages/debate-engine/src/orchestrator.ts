/**
 * Main orchestrator for the Debate Engine pipeline.
 */

import { getPrompt, PROMPTS } from "@trident/prompts";
import {
  createProviderInstance,
  DEFAULT_MODEL_PROVIDER,
  getPrimeChoiceFinishReason,
  parsePrimeIntellectModelJson,
  resolveDefaultModelName,
  type ModelProvider,
  type ModelRunLock
} from "@trident/model-providers";
import { flattenEvidencePack, type EvidenceRef } from "@trident/evidence-pack";
import type { PositionCoercionIdentity } from "./position-coerce.js";
import {
  describeUnknown,
  debateEngineVerboseLogging,
  oneLinePreview,
  summarizeProviderRaw,
  truncateJson
} from "./debate-debug.js";
import {
  classifyProviderErrorMessage,
  extractFinishReasonFromMessage,
  extractHttpStatusFromMessage,
  messageKeyFromError,
  recordPositionFailure,
  summarizePositionFailures
} from "./position-telemetry.js";
import {
  validateAndRepairPosition,
  validateAndRepairSynthesis,
  validateAndRepairDecisionSupport
} from "./repair.js";
import {
  checkEvidenceDisciplineForPositions,
  checkEvidenceDisciplineForArgumentGraph,
  type EvidenceViolation,
  type EvidenceDisciplineResult,
  type EvidenceDisciplineError
} from "./evidence-discipline.js";
import {
  positionSchema,
  dualDebatePositionsSchema,
  synthesisSchema,
  decisionSupportSchema,
  critiqueSchema,
  validateCritiqueSchema,
  textLooksLikeModelMetadataEcho,
  validateDecisionSupportSchema,
  type DecisionSupportCoercionContext
} from "./validation.js";
import { createRequire } from "node:module";
import {
  tournamentSelect,
  type TournamentMethod
} from "@trident/judge";
import { jsonrepair } from "jsonrepair";
import { buildSimulationModel } from "./simulation-model.js";

const require = createRequire(import.meta.url);
const fastJsonPatch = require("fast-json-patch") as {
  compare: (_tree1: object | unknown[], _tree2: object | unknown[], _invertible?: boolean) => JsonPatchOperation[];
};
type JsonPatchOperation = { op: string; path?: string; from?: string; value?: unknown };
import type {
  DebateInput,
  DebateOutput,
  Position,
  Synthesis,
  Stance,
  DebateError,
  ArgumentGraph,
  DebateScorecard,
  DebateTrace,
  PositionFailureClass,
  EvidenceItem,
  Critique,
  DebateRound,
  ClaimNode,
  EvidenceNode,
  CounterclaimNode,
  AssumptionNode,
  PositionFailureEvent
} from "./types.js";

export interface OrchestratorResult {
  success: boolean;
  output?: DebateOutput;
  error?: DebateError;
}

const DEFAULT_REPAIR_ATTEMPTS_CAP = 2;

/** `exactOptionalPropertyTypes`-safe ctx for Prime JSON parse helpers. */
function primeParseFinishCtx(fr: string | undefined): { finish_reason?: string } | undefined {
  return typeof fr === "string" && fr.length > 0 ? { finish_reason: fr } : undefined;
}

function effectiveMaxRepairAttempts(remainingMs: number): number {
  if (remainingMs < 4000) {
    return 0;
  }
  if (remainingMs < 14000) {
    return 1;
  }
  return DEFAULT_REPAIR_ATTEMPTS_CAP;
}

/**
 * Timeout for schema-repair LLM during position validation.
 * Prime was capped at 60s while the main structured call may use PRIME_INTELLECT_POSITION_TIMEOUT_MS (e.g. 180s+),
 * so repair often hit AbortError "timeout" and surfaced as INSUFFICIENT_POSITIONS for the second stance.
 */
function positionValidationRepairTimeoutMs(providerName: string, positionCallTimeoutMs: number): number {
  const base = Math.max(8000, positionCallTimeoutMs);
  if (providerName !== "prime_intellect") {
    return Math.min(60_000, base);
  }
  const env = Number(process.env.PRIME_INTELLECT_POSITION_REPAIR_TIMEOUT_MS ?? "");
  if (Number.isFinite(env) && env >= 5000) {
    return Math.min(Math.floor(env), 600_000);
  }
  return Math.min(300_000, Math.max(90_000, base));
}

function recordEnginePositionFailure(
  trace: DebateTrace,
  input: {
    stance?: Stance;
    stage: string;
    error: unknown;
    redacted_preview_len?: number;
    overrideClass?: PositionFailureClass;
  }
): void {
  const msg = input.error instanceof Error ? input.error.message : String(input.error);
  const cls = input.overrideClass ?? classifyProviderErrorMessage(msg);
  const row: Omit<PositionFailureEvent, "at"> = {
    stage: input.stage,
    class: cls,
    message_key: messageKeyFromError(msg)
  };
  if (input.stance !== undefined) {
    row.stance = input.stance;
  }
  const frMsg = extractFinishReasonFromMessage(msg);
  if (frMsg !== undefined) {
    row.finish_reason = frMsg;
  }
  const http = extractHttpStatusFromMessage(msg);
  if (http !== undefined) {
    row.http_status = http;
  }
  if (input.redacted_preview_len !== undefined) {
    row.redacted_preview_len = input.redacted_preview_len;
  }
  recordPositionFailure(trace, row);
}

function compactForPrompt(input: DebateInput): { clarifications: unknown; evidence: unknown } {
  const fromArray = Array.isArray(input.clarifications)
    ? input.clarifications.slice(0, 8).map((c) => {
        const q = typeof c?.question === "string" ? c.question.slice(0, 220) : "";
        const a = typeof c?.answer === "string" ? c.answer.slice(0, 280) : "";
        return { question: q, answer: a };
      })
    : [];

  const fromInquiry =
    input.inquiry_qa && input.inquiry_qa.length > 0
      ? input.inquiry_qa.slice(0, 8).map((c) => ({
          question: typeof c.question === "string" ? c.question.slice(0, 220) : "",
          answer: typeof c.answer === "string" ? c.answer.slice(0, 280) : ""
        }))
      : [];

  const compactClarifications = fromArray.length > 0 ? fromArray : fromInquiry;

  const compactEvidence = Array.isArray(input.evidence_pack)
    ? input.evidence_pack.slice(0, 10).map((e) => ({
        evidence_id: e?.evidence_id,
        title: typeof e?.title === "string" ? e.title.slice(0, 180) : null,
        excerpt: typeof e?.excerpt === "string" ? e.excerpt.slice(0, 320) : null,
        source_type: e?.source_type,
        uri: e?.uri
      }))
    : [];

  return {
    clarifications: compactClarifications,
    evidence: compactEvidence
  };
}

function parseJsonFromTextResponse(text: string): unknown {
  const raw = text.trim();
  if (!raw) {
    throw new Error("Empty model response");
  }
  try {
    return JSON.parse(raw);
  } catch {
    // continue
  }
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced?.[1]) {
    try {
      return JSON.parse(fenced[1]);
    } catch {
      // continue
    }
  }
  const first = raw.indexOf("{");
  const last = raw.lastIndexOf("}");
  if (first >= 0 && last > first) {
    const candidate = raw.slice(first, last + 1);
    try {
      return JSON.parse(candidate);
    } catch {
      try {
        return JSON.parse(jsonrepair(candidate));
      } catch (e) {
        throw new Error(
          `Could not parse JSON from model response: ${e instanceof Error ? e.message : String(e)}`
        );
      }
    }
  }
  try {
    return JSON.parse(jsonrepair(raw));
  } catch (e) {
    throw new Error(
      `Could not parse JSON from model response (length ${raw.length}): ${e instanceof Error ? e.message : String(e)}`
    );
  }
}

/**
 * Prime-only: `generateText` with json_object (and validation/repair). Used when generateJSON
 * fails or when json_schema output fails Zod validation but the model may still return valid JSON
 * via plain json_object mode.
 */
async function runPrimePositionTextFallback(opts: {
  stance: Stance;
  provider: ModelProvider;
  modelName: string;
  systemPrompt: string;
  userPrompt: string;
  textBudget: number;
  trace: DebateTrace;
  repairTimeoutMs: number;
  maxRepairAttempts?: number;
  /** When generateText fails, rethrow this (e.g. original generateJSON error) instead of returning null */
  rethrowOnTextFailure?: unknown;
}): Promise<Position | null> {
  const {
    stance,
    provider,
    modelName,
    systemPrompt,
    userPrompt,
    textBudget,
    trace,
    repairTimeoutMs,
    maxRepairAttempts,
    rethrowOnTextFailure
  } = opts;
  if (provider.name !== "prime_intellect" || textBudget <= 500) {
    console.warn(
      `[DEBATE_ENGINE] Prime text fallback skipped for ${stance}: provider=${provider.name}, textBudget=${textBudget}`
    );
    if (textBudget <= 500) {
      recordPositionFailure(trace, {
        stance,
        stage: "position:primeTextFallback",
        class: "BUDGET_EXHAUSTED",
        message_key: `textBudget=${textBudget}`
      });
    }
    return null;
  }

  console.log(
    `[DEBATE_ENGINE] Prime text fallback start for ${stance}: model=${modelName}, textBudget_ms=${textBudget}, repairTimeoutMs=${repairTimeoutMs}`
  );

  const baseTextMax = Number(process.env.PRIME_INTELLECT_POSITION_TEXT_MAX_TOKENS || "8192");
  const textTruncExtra = Number(process.env.PRIME_INTELLECT_POSITION_TEXT_TRUNCATION_EXTRA_TOKENS || "8192");
  const textTruncCap = Number(process.env.PRIME_INTELLECT_POSITION_TEXT_TRUNCATION_MAX_TOKENS || "65536");
  const textLengthRetries = Number(process.env.PRIME_INTELLECT_POSITION_TEXT_LENGTH_RETRIES || "3");

  const textOptsBase = {
    system: `${systemPrompt} Respond with exactly one JSON object matching the user message; no markdown fences or commentary outside the JSON.`,
    user: userPrompt,
    model: modelName,
    temperature: 0.2,
    timeout_ms: textBudget,
    max_tokens: Math.min(textTruncCap, Math.max(1024, baseTextMax))
  };

  let response: Awaited<ReturnType<ModelProvider["generateText"]>>;
  let currentMaxTokens = textOptsBase.max_tokens;
  try {
    const callWithJsonMode = async (maxTok: number) => {
      const opts = { ...textOptsBase, max_tokens: maxTok };
      try {
        return await provider.generateText({ ...opts, json_mode: true });
      } catch (jsonModeErr) {
        const jm = jsonModeErr instanceof Error ? jsonModeErr.message : String(jsonModeErr);
        if (/Prime Intellect HTTP 400|response_format|json_object|invalid_request/i.test(jm)) {
          trace.errors.push(
            `Prime generateText json_mode rejected for ${stance} (${jm}); retrying without json_mode`
          );
          console.warn(`[DEBATE_ENGINE] Prime text fallback: json_mode failed, retrying plain: ${jm}`);
          return await provider.generateText(opts);
        }
        throw jsonModeErr;
      }
    };
    response = await callWithJsonMode(currentMaxTokens);
    let rawTextProbe = (response.text || "").trim();
    let frProbe = getPrimeChoiceFinishReason(response.raw);
    let attempt = 0;
    while (
      !rawTextProbe &&
      frProbe === "length" &&
      attempt < textLengthRetries &&
      Number.isFinite(textTruncExtra) &&
      textTruncExtra > 0
    ) {
      const bumped = Math.min(textTruncCap, currentMaxTokens + textTruncExtra);
      if (bumped <= currentMaxTokens) {
        break;
      }
      attempt += 1;
      currentMaxTokens = bumped;
      trace.errors.push(
        `Prime text fallback empty (finish_reason=length) for ${stance}; retry ${attempt}/${textLengthRetries} with max_tokens=${bumped}`
      );
      console.warn(
        `[DEBATE_ENGINE] Prime text fallback length retry for ${stance}: max_tokens=${bumped} (was truncated)`
      );
      response = await callWithJsonMode(bumped);
      rawTextProbe = (response.text || "").trim();
      frProbe = getPrimeChoiceFinishReason(response.raw);
    }
  } catch (textErr) {
    const tm = textErr instanceof Error ? textErr.message : String(textErr);
    console.error(`[DEBATE_ENGINE] Prime generateText fallback failed for ${stance}:`, tm);
    trace.errors.push(`Prime generateText fallback failed for ${stance}: ${tm}`);
    if (rethrowOnTextFailure !== undefined) {
      throw rethrowOnTextFailure;
    }
    return null;
  }

  const rawText = response.text || "";
  const rawHint = summarizeProviderRaw(response.raw, debateEngineVerboseLogging() ? 1200 : 500);
  console.log(
    `[DEBATE_ENGINE] Prime text fallback response for ${stance}: latency_ms=${response.latency_ms}, text_len=${rawText.length}, raw_hint=${rawHint}`
  );
  if (!rawText.trim()) {
    trace.errors.push(`Prime Intellect text fallback returned empty content for ${stance}`);
    console.warn(`[DEBATE_ENGINE] Empty text from Prime fallback for ${stance}; cannot parse position`);
    const emptyFr = getPrimeChoiceFinishReason(response.raw);
    recordPositionFailure(trace, {
      stance,
      stage: "position:primeTextFallback",
      class: "EMPTY_CONTENT",
      message_key: "empty text after generateText",
      ...(emptyFr !== undefined ? { finish_reason: emptyFr } : {})
    });
    return null;
  }

  console.log(
    `[DEBATE_ENGINE] Prime text fallback body preview for ${stance}: ${oneLinePreview(rawText, debateEngineVerboseLogging() ? 400 : 220)}`
  );

  const textFinish = getPrimeChoiceFinishReason(response.raw);
  let parsed: unknown;
  try {
    parsed = parsePrimeIntellectModelJson(rawText, primeParseFinishCtx(textFinish));
  } catch (primeParseErr) {
    try {
      parsed = parseJsonFromTextResponse(rawText);
    } catch (parse2) {
      const p2 = parse2 instanceof Error ? parse2.message : String(parse2);
      const p1 = primeParseErr instanceof Error ? primeParseErr.message : String(primeParseErr);
      trace.errors.push(`Prime text fallback JSON parse failed for ${stance}: ${p1} (fallback parse: ${p2})`);
      console.error(
        `[DEBATE_ENGINE] Prime fallback parse failed for ${stance}: primary=${p1}; secondary=${p2}; preview=${oneLinePreview(rawText, 360)}`
      );
      recordEnginePositionFailure(trace, {
        stance,
        stage: "position:primeTextFallback:parse",
        error: primeParseErr,
        redacted_preview_len: Math.min(400, rawText.length),
        overrideClass: "PARSE_NON_JSON"
      });
      throw primeParseErr instanceof Error ? primeParseErr : new Error(String(primeParseErr));
    }
  }

  console.log(`[DEBATE_ENGINE] Prime text fallback parsed for ${stance}: ${describeUnknown(parsed)}`);

  let repairs = response.repairs ?? 0;
  const validation = await validateAndRepairPosition(
    parsed,
    {
      provider: provider.name,
      model: modelName,
      systemPrompt,
      userPrompt,
      modelProvider: provider,
      repairTimeoutMs: positionValidationRepairTimeoutMs(provider.name, repairTimeoutMs),
      debugLabel: `${stance}/primeTextFallback`
    },
    undefined,
    { stance, provider: provider.name, model: modelName }
  );
  repairs += validation.repairAttempts;

  if (validation.success && validation.result) {
    validation.result.stance = stance;
    validation.result.stance_id = `${stance.toLowerCase()}_position`;
    trace.persona_calls.push({
      stance,
      provider: provider.name,
      model: modelName,
      latency_ms: response.latency_ms,
      repairs
    });
    return validation.result;
  }

  trace.errors.push(`Position validation failed for ${stance}: ${validation.errors.join(", ")}`);
  const repairCap = maxRepairAttempts ?? DEFAULT_REPAIR_ATTEMPTS_CAP;
  const exhausted = validation.repairAttempts >= repairCap && repairCap > 0;
  recordPositionFailure(trace, {
    stance,
    stage: "position:primeTextFallback:validate",
    class: exhausted ? "REPAIR_EXHAUSTED" : "VALIDATION_FAIL",
    message_key: messageKeyFromError(validation.errors.join(" | "))
  });
  return null;
}

/**
 * Inject schema-valid placeholder **positions** when stance generation fails.
 *
 * Synthesis uses deterministic assembly from real stance outputs when the synthesis LLM fails (no flag).
 *
 * - Default (unset / false / 0): no stance placeholders — insufficient/failed positions fail the run.
 * - ALLOW_MODEL_FALLBACK=true (or 1 / yes): allow degraded stance placeholders (evaluation / resilience only).
 */
function shouldUseLocalFallback(): boolean {
  const flag = process.env.ALLOW_MODEL_FALLBACK?.trim().toLowerCase();
  return flag === "true" || flag === "1" || flag === "yes";
}

function makeFallbackPosition(stance: Stance, provider: string, model: string): Position {
  return {
    stance_id: `fallback_${stance.toLowerCase()}`,
    stance,
    model_ref: { provider, model, version: null },
    thesis: `Fallback thesis for ${stance}`,
    steelman: {
      argument_md: "Fallback argument generated due to model call failure.",
      key_claims: [
        {
          claim_id: `fallback_claim_${stance.toLowerCase()}_1`,
          text: `Fallback claim for ${stance}`,
          type: "factual",
          strength: "medium",
          supported_by: [],
          attacked_by: [],
          assumptions: ["Fallback assumption"],
          uncertainty_note: "Generated via fallback path"
        }
      ],
      best_supporting_evidence: []
    },
    vulnerabilities: {
      best_counterarguments:
        stance === "DEVILS_ADVOCATE"
          ? [
              "Fallback counterargument one for devils advocate stance.",
              "Fallback counterargument two for devils advocate stance."
            ]
          : ["Fallback counterargument"],
      disconfirming_evidence_needed: [],
      known_failure_modes: []
    },
    evidence: [],
    confidence: {
      overall: 2,
      calibration_note: "Lower confidence due to fallback generation path."
    },
    safety: {
      policy_flags: ["MODEL_FALLBACK_USED"]
    }
  };
}

/**
 * Run the debate engine pipeline.
 */
export async function runDebate(input: DebateInput): Promise<OrchestratorResult> {
  const trace: DebateTrace = {
    errors: [],
    position_failures: [],
    persona_calls: [],
    timings_ms: { total: 0 },
    truncation: [] // Will be populated if truncation occurs
  };

  const startTime = Date.now();
  const totalBudgetMs = input.debate_config.time_budget_ms || 60000;
  const getRemainingBudgetMs = (): number => {
    return Math.max(0, totalBudgetMs - (Date.now() - startTime));
  };
  // Reserve wall time for synthesis so position generation cannot consume the entire budget.
  // (A fixed 20s cap previously starved synthesis when DEBATE_TIME_BUDGET_MS was large.)
  const synthesisReserveMs = input.debate_config.fast_mode
    ? clamp(3000, 2000, 6000)
    : clamp(
        Math.floor(totalBudgetMs * 0.26),
        24_000,
        Math.min(1_800_000, Math.floor(totalBudgetMs * 0.42))
      );
  const getRemainingGenerationBudgetMs = (): number =>
    Math.max(0, getRemainingBudgetMs() - synthesisReserveMs);

  // Helper to get provider/model for a stance
  const getProviderForStance = (stance: Stance): { provider: ModelProvider; model: string } => {
    // Check if there's a stance-specific provider mapping
    const stanceMap = input.debate_config.stance_provider_map;
    const config = stanceMap?.[stance];
    if (config) {
      return {
        provider: createProviderInstance(config.provider),
        model: config.model
      };
    }

    // Fall back to model_pool[0] or default
    const modelConfig = input.debate_config.model_pool[0] || {
      provider: "stub",
      model: "stub-model",
      mode: "chat"
    };
    return {
      provider: createProviderInstance(modelConfig.provider),
      model: modelConfig.model
    };
  };

  // Get default provider/model for MODEL_RUN_LOCK (use first stance's provider or default)
  const defaultProviderConfig = getProviderForStance(input.debate_config.personas[0] || "PROPONENT");
  const modelRunLock: ModelRunLock = {
    provider: defaultProviderConfig.provider.name,
    model: defaultProviderConfig.model,
    temperature: 0.7,
    schema_mode: defaultProviderConfig.provider.supportsStructuredOutputs ? "structured_outputs" : "repair_loop",
    timestamp: new Date().toISOString()
  };

  // Store MODEL_RUN_LOCK in debate_config for bundle assembly
  input.debate_config.model_run_lock = modelRunLock;

  // Determine evidence strictness mode (default: "warn" for non-test, "log_only" for stub/fixture)
  const isStubMode = input.debate_config.model_pool[0]?.provider === "stub" ||
    process.env.USE_REAL_MODELS === "false";
  const evidenceStrictness = input.debate_config.evidence_strictness ||
    (isStubMode ? "log_only" : "warn");

  // Check if multi-round mode is enabled
  const fastModeEnabled = input.debate_config.fast_mode === true;
  const multiRoundEnabled = !fastModeEnabled && process.env.DEBATE_MULTIROUND === "true";
  // Parallel stance calls with Prime + slow models often hit rate limits, non-JSON fallbacks, and split budgets;
  // keep sequential when any persona routes to prime_intellect (fast_mode still skips multi-round).
  const anyPersonaUsesPrimeIntellect = input.debate_config.personas.some(
    (stance) => getProviderForStance(stance).provider.name === "prime_intellect"
  );
  const concurrencyLimit = fastModeEnabled && !anyPersonaUsesPrimeIntellect ? 2 : 1;
  const rounds: DebateRound[] = [];
  
  // Get rounds configuration (prefer debate_config.rounds; fall back to legacy fields)
  const roundsConfig = input.debate_config.rounds;
  const maxRounds =
    roundsConfig?.max_rounds ??
    input.debate_config.max_rounds ??
    (multiRoundEnabled ? 2 : 1);
  const stopCondition =
    roundsConfig?.stop_condition ??
    input.debate_config.stop_condition;

  try {
    // 1. Generate positions for each persona (Round 1)
    const positions: Position[] = [];
    const failedStances: string[] = [];
    const round1Outputs: DebateRound["outputs"] = [];

    const dualPrefillMap: Map<Stance, Position> | null = shouldAttemptPrimeDualPositionBatch(
      input,
      getProviderForStance,
      anyPersonaUsesPrimeIntellect
    )
      ? await tryPrimeDualPositionBatch(input, trace, getProviderForStance, getRemainingGenerationBudgetMs)
      : null;

    if (dualPrefillMap && dualPrefillMap.size > 0) {
      console.log(
        `[DEBATE_ENGINE] Prime dual-position prefill: ${dualPrefillMap.size}/2 stances (missing slots use per-stance generation)`
      );
    }

    const stanceTasks = input.debate_config.personas.map((stance, stanceIndex) => async () => {
      const prefilled = dualPrefillMap?.get(stance as Stance);
      if (prefilled) {
        console.log(
          `[DEBATE_ENGINE] Using dual-batch position for ${stance}; skipping separate generatePosition call`
        );
        positions.push(prefilled);
        if (multiRoundEnabled) {
          round1Outputs.push({
            stance_id: prefilled.stance_id,
            output_type: "position",
            output: prefilled
          });
        }
        return;
      }

      console.log(`[DEBATE_ENGINE] Attempting to generate position for stance: ${stance}`);
      try {
        const getFairStanceGenerationBudgetMs = (): number => {
          const pool = getRemainingGenerationBudgetMs();
          const total = input.debate_config.personas.length;
          if (concurrencyLimit >= 2) {
            return Math.max(0, Math.floor(pool / Math.max(1, total)));
          }
          const slotsLeft = total - stanceIndex;
          return Math.max(0, Math.floor(pool / Math.max(1, slotsLeft)));
        };
        const proponentThesis =
          stance === "DEVILS_ADVOCATE"
            ? positions.find((p) => p.stance === "PROPONENT")?.thesis?.trim() ?? ""
            : undefined;
        const position = await generatePosition(
          input,
          stance,
          trace,
          getProviderForStance,
          getFairStanceGenerationBudgetMs,
          proponentThesis !== undefined ? { proponentThesis } : undefined
        );
        if (position) {
           
          console.log(`[DEBATE_ENGINE] Successfully generated position for ${stance}`);
          positions.push(position);
          if (multiRoundEnabled) {
            round1Outputs.push({
              stance_id: position.stance_id,
              output_type: "position",
              output: position
            });
          }
        } else {
          trace.errors.push(
            `No valid position returned for ${stance} (null). Check DEBATE_ENGINE logs above for validation or provider errors.`
          );
          console.warn(`[DEBATE_ENGINE] generatePosition returned null for ${stance}`);
          recordPositionFailure(trace, {
            stance,
            stage: "position:nullResult",
            class: "UNKNOWN",
            message_key: "generatePosition returned null (no exception)"
          });
          failedStances.push(stance);
        }
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        const errorStack = error instanceof Error ? error.stack : undefined;
        trace.errors.push(`Failed to generate position for ${stance}: ${errorMsg}`);
        recordEnginePositionFailure(trace, { stance, stage: "position:stanceTask", error });
         
        console.error(`[DEBATE_ENGINE] Position generation threw exception for ${stance}:`, errorMsg);
        if (errorStack) {
           
          console.error(`[DEBATE_ENGINE] Stack trace:`, errorStack);
        }
        failedStances.push(stance);
      }
    });
    console.log(
      `[DEBATE_ENGINE] Round1 positions: stances=${input.debate_config.personas.join(",")}, concurrency=${concurrencyLimit}, ` +
        `time_budget_ms=${totalBudgetMs}, fast_mode=${Boolean(input.debate_config.fast_mode)}, ` +
        `prime_timeout_ms=${process.env.PRIME_INTELLECT_POSITION_TIMEOUT_MS ?? "(default)"}`
    );
    await runWithConcurrency(stanceTasks, concurrencyLimit);

    // Record Round 1 if multi-round enabled
    if (multiRoundEnabled && round1Outputs.length > 0) {
      rounds.push({
        round_number: 1,
        round_type: "position_generation",
        timestamp: new Date().toISOString(),
        model_run_lock: modelRunLock,
        prompt_version: "stance-proponent.v1",
        outputs: round1Outputs
      });
    }

    // When ALLOW_MODEL_FALLBACK=true, inject valid placeholder positions for missing personas.
    if (positions.length < input.debate_config.min_positions && shouldUseLocalFallback()) {
      const have = new Set(positions.map((p) => p.stance));
      const toFill = input.debate_config.personas.filter((s) => !have.has(s));
      for (const stance of toFill) {
        const cfg = getProviderForStance(stance as Stance);
        positions.push(makeFallbackPosition(stance as Stance, cfg.provider.name, cfg.model));
      }
      if (toFill.length > 0) {
        trace.errors.push("One or more stance generations failed; fallback positions injected.");
        console.warn(
          `[DEBATE_ENGINE] MODEL_FALLBACK placeholder positions injected for stances: ${toFill.join(", ")}. ` +
            `Search logs: "generatePosition returned null", "Model call failed", "timeout". ` +
            `Unset ALLOW_MODEL_FALLBACK or leave it false to fail instead of placeholders; raise DEBATE_TIME_BUDGET_MS / PRIME_INTELLECT_POSITION_TIMEOUT_MS to wait longer.`
        );
      }
    }

    // Check if we have minimum positions
    if (positions.length < input.debate_config.min_positions) {
      const errTail = trace.errors.slice(-8);
      const diag =
        errTail.length > 0
          ? errTail.join(" | ")
          : trace.errors.length > 0
            ? trace.errors.join(" | ")
            : "none";
      console.warn(`[DEBATE_ENGINE] Insufficient positions (last trace lines): ${diag}`);
      try {
        console.error(
          `[DEBATE_ENGINE] Insufficient positions: trace.errors (${trace.errors.length})=`,
          JSON.stringify(trace.errors)
        );
      } catch {
        console.error("[DEBATE_ENGINE] Insufficient positions: could not stringify trace.errors");
      }
      recordPositionFailure(trace, {
        stage: "debate:positions",
        class: "POSITIONS_INCOMPLETE",
        message_key: `required=${input.debate_config.min_positions} got=${positions.length}`
      });
      return {
        success: false,
        error: {
          error: "Insufficient valid positions",
          details: [
            `Required: ${input.debate_config.min_positions}, Got: ${positions.length}`,
            `Failed stances: ${failedStances.join(", ")}`,
            `Recent engine messages: ${diag}`
          ],
          failed_positions: failedStances,
          trace,
          trace_summary: summarizePositionFailures(trace)
        }
      };
    }

    // 2. Check evidence discipline
    // Use full EvidencePack structure if available (has provenance for decoy detection)
    // Otherwise fall back to evidence_pack_refs or legacy evidence_pack
    let evidencePackForCheck: EvidenceItem[] | EvidenceRef[];
    if (input.evidence_pack_full) {
      // Use full EvidencePack structure (preferred - has provenance.source for decoy detection)
      const flattened = flattenEvidencePack(input.evidence_pack_full);
      evidencePackForCheck = flattened;
    } else if (input.evidence_pack_refs && input.evidence_pack_refs.length > 0) {
      // Convert evidence_pack_refs to format expected by checker
      // Note: evidence_pack_refs doesn't include provenance, so we can't detect decoy citations
      // This is a limitation - ideally we'd pass the full EvidencePack structure
      evidencePackForCheck = input.evidence_pack_refs.map((ref) => ({
        evidence_id: ref.evidence_id,
        uri: ref.uri,
        title: ref.title ?? null,
        snippet: ref.snippet ?? null,
        retrieved_at: null,
        hash_of_content_or_snippet: ref.hash_of_content_or_snippet,
        provenance: {
          source: "manual" as const, // Default to manual for evidence_pack_refs (limitation)
          retrieved_by: null,
          retrieval_timestamp: null,
          confidence: null,
          provider: null,
          request_id: null
        }
      }));
    } else {
      // Use legacy evidence_pack format - pass EvidenceItem[] directly
      evidencePackForCheck = input.evidence_pack;
    }

    const evidenceCheck = checkEvidenceDisciplineForPositions(positions, evidencePackForCheck);

    // Handle violations based on strictness mode
    if (!evidenceCheck.valid) {
      trace.errors.push(`Evidence discipline violations: ${evidenceCheck.violations.length}`);

      // For hard_fail mode, attempt one repair pass, then fail if violations remain
      if (evidenceStrictness === "hard_fail") {
        // TODO: Implement repair pass (could regenerate positions with stricter prompts)
        // For now, fail immediately if violations exist
        return {
          success: false,
          error: {
            error: "Evidence discipline violations (hard_fail mode)",
            details: evidenceCheck.violations.map((v) => v.message),
            violations: evidenceCheck.violations,
            trace,
            trace_summary: summarizePositionFailures(trace)
          }
        };
      }
      // For log_only and warn modes, continue but attach violations to output
    }

    // 1.5. Cross-critique round (if multi-round enabled)
    let critiques: Critique[] = [];
    if (multiRoundEnabled && positions.length >= 2 && getRemainingGenerationBudgetMs() > 1200) {
      const round15Outputs: DebateRound["outputs"] = [];
      
      for (const criticPosition of positions) {
        // Each position critiques all other positions
        for (const targetPosition of positions) {
          if (criticPosition.stance_id === targetPosition.stance_id) {
            continue; // Skip self-critique
          }

          try {
            const critique = await generateCritique(
              input,
              criticPosition,
              targetPosition,
              trace,
              getProviderForStance,
              getRemainingGenerationBudgetMs
            );
            
            if (critique) {
              critiques.push(critique);
              round15Outputs.push({
                stance_id: critique.critic_stance_id,
                output_type: "critique",
                output: critique
              });

              // Check evidence discipline for critiques
              const critiqueEvidenceCheck = checkEvidenceDisciplineForCritique(
                critique,
                evidencePackForCheck
              );
              if (!critiqueEvidenceCheck.valid) {
                trace.errors.push(
                  `Critique evidence violations: ${critiqueEvidenceCheck.violations.length}`
                );
                if (evidenceStrictness === "hard_fail") {
                  return {
                    success: false,
                    error: {
                      error: "Critique evidence discipline violations (hard_fail mode)",
                      details: critiqueEvidenceCheck.violations.map((v) => v.message),
                      violations: critiqueEvidenceCheck.violations,
                      trace,
                      trace_summary: summarizePositionFailures(trace)
                    }
                  };
                }
              }
            }
          } catch (error) {
            trace.errors.push(
              `Failed to generate critique from ${criticPosition.stance_id} to ${targetPosition.stance_id}: ${error instanceof Error ? error.message : String(error)}`
            );
          }
        }
      }

      if (round15Outputs.length > 0) {
        rounds.push({
          round_number: 1.5,
          round_type: "critique",
          timestamp: new Date().toISOString(),
          model_run_lock: modelRunLock,
          prompt_version: "critique.v1",
          outputs: round15Outputs
        });
      }
    }

    // 2+. Revision rounds (if multi-round enabled) - iterate until stop condition
    let currentRound = 2;
    let previousPositions: Position[] = positions;
    let revisedPositions: Position[] = positions;
    let totalTokens = 0; // Track token usage for max_tokens stop condition
    
    while (multiRoundEnabled && critiques.length > 0 && currentRound <= maxRounds && getRemainingGenerationBudgetMs() > 1200) {
      const roundOutputs: DebateRound["outputs"] = [];
      revisedPositions = [];

      for (const position of previousPositions) {
        // Get critiques targeting this position
        const positionCritiques = critiques.filter(
          (c) => c.target_stance_id === position.stance_id
        );

        if (positionCritiques.length > 0) {
          try {
            const revised = await generateRevision(
              input,
              position,
              positionCritiques,
              trace,
              getProviderForStance,
              getRemainingGenerationBudgetMs
            );

            if (revised) {
              revisedPositions.push(revised);
              roundOutputs.push({
                stance_id: revised.stance_id,
                output_type: "revision",
                output: revised
              });

              // Check evidence discipline for revised positions
              const revisedEvidenceCheck = checkEvidenceDisciplineForPositions(
                [revised],
                evidencePackForCheck
              );
              if (!revisedEvidenceCheck.valid) {
                trace.errors.push(
                  `Revised position evidence violations: ${revisedEvidenceCheck.violations.length}`
                );
                if (evidenceStrictness === "hard_fail") {
                  return {
                    success: false,
                    error: {
                      error: "Revised position evidence discipline violations (hard_fail mode)",
                      details: revisedEvidenceCheck.violations.map((v) => v.message),
                      violations: revisedEvidenceCheck.violations,
                      trace,
                      trace_summary: summarizePositionFailures(trace)
                    }
                  };
                }
              }
            } else {
              // Fallback to original position if revision fails
              revisedPositions.push(position);
            }
          } catch (error) {
            trace.errors.push(
              `Failed to revise position ${position.stance_id}: ${error instanceof Error ? error.message : String(error)}`
            );
            // Fallback to original position
            revisedPositions.push(position);
          }
        } else {
          // No critiques, keep original position
          revisedPositions.push(position);
        }
      }

      if (roundOutputs.length > 0) {
        // Check stop conditions
        let stopReason: DebateRound["stop_reason"] | undefined;
        
        if (currentRound >= maxRounds) {
          stopReason = "max_rounds";
        } else if (stopCondition) {
          if (stopCondition.type === "no_material_changes") {
            // Check if positions have materially changed
            const hasMaterialChanges = checkMaterialChanges(previousPositions, revisedPositions, isStubMode);
            if (!hasMaterialChanges) {
              stopReason = "no_material_changes";
            }
          } else if (stopCondition.type === "convergence_threshold") {
            // Check convergence using similarity metric
            const similarity = computeSimilarity(
              previousPositions,
              revisedPositions,
              stopCondition.similarity_metric || "jaccard",
              isStubMode
            );
            const threshold = stopCondition.threshold ?? 0.95;
            if (similarity >= threshold) {
              stopReason = "convergence_threshold";
            }
          } else if (stopCondition.type === "max_tokens") {
            // Estimate token usage (simplified: count characters / 4)
            const roundTokens = estimateTokens(roundOutputs);
            totalTokens += roundTokens;
            const maxTokens = stopCondition.threshold ?? 100000;
            if (totalTokens >= maxTokens) {
              stopReason = "max_tokens";
            }
          }
        }

        // Record RFC6902 patch between rounds over a well-defined document.
        // Document shape: { positions: { [stance_id]: Position } }
        const prevDoc = buildPositionsDocument(previousPositions);
        const currDoc = buildPositionsDocument(revisedPositions);
        const roundPatches: JsonPatchOperation[] = fastJsonPatch.compare(prevDoc, currDoc) as JsonPatchOperation[];

        rounds.push({
          round_number: currentRound,
          round_type: "revision",
          timestamp: new Date().toISOString(),
          model_run_lock: modelRunLock,
          prompt_version: "revision.v1",
          outputs: roundOutputs,
          // Always include patches for revision rounds (may be empty if no changes).
          patches: roundPatches,
          ...(stopReason !== undefined ? { stop_reason: stopReason } : {})
        });

        // Stop if condition met
        if (stopReason) {
          break;
        }

        // Generate new critiques for next round
        const newCritiques: Critique[] = [];
        const critiqueOutputs: DebateRound["outputs"] = [];
        
        for (const criticPosition of revisedPositions) {
          for (const targetPosition of revisedPositions) {
            if (criticPosition.stance_id === targetPosition.stance_id) {
              continue;
            }

            try {
              const critique = await generateCritique(
                input,
                criticPosition,
                targetPosition,
                trace,
                getProviderForStance,
                getRemainingGenerationBudgetMs
              );
              
              if (critique) {
                newCritiques.push(critique);
                critiqueOutputs.push({
                  stance_id: critique.critic_stance_id,
                  output_type: "critique",
                  output: critique
                });
              }
            } catch (error) {
              trace.errors.push(
                `Failed to generate critique in round ${currentRound}: ${error instanceof Error ? error.message : String(error)}`
              );
            }
          }
        }

        critiques = newCritiques;
        previousPositions = revisedPositions;
        currentRound++;
      } else {
        // No revisions, stop
        break;
      }
    }

    // Use final revised positions for subsequent steps (copy first so we don't clear
    // the same array when revisedPositions === positions, e.g. when multi-round is skipped)
    const finalPositions = [...revisedPositions];
    positions.length = 0;
    positions.push(...finalPositions);

    // 3. Generate synthesis
    let synthesis: Synthesis;
    let synthesisOverrunAllowanceLogged = false;
    const getRemainingBudgetForSynthesis = (): number => {
      const r = getRemainingBudgetMs();
      if (positions.length === 0 || r >= 800) return r;
      const rawAllow = Number(process.env.SYNTHESIS_OVERRUN_ALLOWANCE_MS ?? "");
      const allowance =
        Number.isFinite(rawAllow) && rawAllow >= 10_000 ? Math.min(rawAllow, 1_800_000) : 240_000;
      if (!synthesisOverrunAllowanceLogged) {
        synthesisOverrunAllowanceLogged = true;
        trace.errors.push(
          `Wall budget exhausted (${r}ms) after positions; using ${allowance}ms synthesis allowance (SYNTHESIS_OVERRUN_ALLOWANCE_MS).`
        );
        console.warn(
          `[DEBATE_ENGINE] Synthesis overrun allowance: ${allowance}ms (wall remaining was ${r}ms)`
        );
      }
      return allowance;
    };
    try {
      const synthesisResult = await generateSynthesis(
        input,
        positions,
        trace,
        getProviderForStance,
        getRemainingBudgetForSynthesis
      );
      if (!synthesisResult) {
        trace.errors.push(
          "Synthesis: model did not return valid output after retries; using deterministic assembly from stance theses."
        );
        console.warn(
          "[DEBATE_ENGINE] Synthesis LLM unavailable or invalid JSON; continuing with deterministic synthesis from generated positions."
        );
        synthesis = buildDegradedSynthesis(input.user_query, positions);
      } else {
        synthesis = { ...synthesisResult, synthesis_provenance: "model" };
      }
    } catch (error) {
      trace.errors.push(
        `Synthesis generation error: ${error instanceof Error ? error.message : String(error)}; using deterministic assembly from stance theses.`
      );
      console.warn(
        "[DEBATE_ENGINE] Synthesis threw; continuing with deterministic synthesis from generated positions:",
        error instanceof Error ? error.message : error
      );
      synthesis = buildDegradedSynthesis(input.user_query, positions);
    }

    // 4. Build argument graph (simplified for now)
    const argumentGraph = buildArgumentGraph(positions);
    const graphEvidenceCheck = checkEvidenceDisciplineForArgumentGraph(argumentGraph, evidencePackForCheck);

    // 5. Build scorecard (simplified for now)
    const scorecard = buildScorecard(positions);

    // 6. Run tournament selection if we have 2+ positions
    let tournamentResult: DebateOutput["tournament"] | undefined;
    if (positions.length >= 2) {
      const tournamentMethod: TournamentMethod = (input.debate_config as { tournament_method?: TournamentMethod })?.tournament_method || "round_robin_small_n";
      const tournamentK = (input.debate_config as { tournament_k?: number })?.tournament_k;
      
      const tournamentContext: Parameters<typeof tournamentSelect>[3] = {
        query: input.user_query,
        ...(input.evidence_pack_full
          ? {
              evidence_pack: {
                provided: input.evidence_pack_full.provided.map((e) => ({ evidence_id: e.evidence_id, provenance: { source: e.provenance.source } })),
                retrieved: input.evidence_pack_full.retrieved.map((e) => ({ evidence_id: e.evidence_id, provenance: { source: e.provenance.source } })),
                decoy: input.evidence_pack_full.decoy.map((e) => ({ evidence_id: e.evidence_id, provenance: { source: e.provenance.source } }))
              }
            }
          : {}),
        ...(input.clarifications ? { inquiry: { questions: [], answers: [] } } : {})
      };

      try {
        const tournament = await tournamentSelect(
          positions,
          tournamentK,
          tournamentMethod,
          tournamentContext,
          {
            useLLM: process.env.USE_REAL_MODELS !== "false",
            modelProvider: process.env.MODEL_PROVIDER || DEFAULT_MODEL_PROVIDER,
            model: resolveDefaultModelName(process.env.MODEL_PROVIDER || DEFAULT_MODEL_PROVIDER)
          }
        );

        // Convert tournament result to DebateOutput format
        tournamentResult = {
          version: "tournament.v1",
          method: tournament.method,
          rankings: tournament.rankings,
          matches: tournament.matches.map((match) => ({
            position_a_id: match.position_a_id,
            position_b_id: match.position_b_id,
            winner: match.winner,
            // Backward-compatible hardening: if an upstream judge result omits round,
            // emit round 1 so UI contract remains strict and stable.
            round: typeof match.round === "number" && Number.isFinite(match.round) ? match.round : 1,
            rationale: match.result.rationale,
            confidence: match.result.confidence,
            judge_metadata: match.result.judge_metadata
          })),
          metadata: tournament.metadata
        };
      } catch (error) {
        trace.errors.push(`Tournament selection failed: ${error instanceof Error ? error.message : String(error)}`);
        // Continue without tournament result
      }
    }

    trace.timings_ms.total = Date.now() - startTime;

    // Log repair loop rate
    const totalRepairs = trace.persona_calls.reduce((sum, call) => sum + call.repairs, 0);
    const totalCalls = trace.persona_calls.length + 1; // +1 for synthesis
    const repairRate = totalCalls > 0 ? totalRepairs / totalCalls : 0;
    trace.repair_rate = repairRate;

    if (repairRate > 0) {
      console.log(`[Debate Engine] Repair loop rate: ${repairRate.toFixed(2)} repairs per call (total: ${totalRepairs} repairs, ${totalCalls} calls)`);
    } else {
      console.log(`[Debate Engine] No repair loops needed (Structured Outputs mode)`);
    }

    // Attach rounds to trace
    if (multiRoundEnabled && rounds.length > 0) {
      trace.rounds = rounds;
    }

    // Soft quality gate: quantify genericness of clarification/debate questions
    // and auto-sharpen debate follow-up questions when needed. Never hard-fails.
    const genericness = assessGenericnessAndApplySoftGate(input, synthesis);
    trace.genericness = genericness.trace;
    synthesis = genericness.synthesis;

    const output: DebateOutput = {
      debate_id: input.question_id || `deb_${Date.now()}`,
      positions: [...positions],
      scorecard,
      synthesis,
      argument_graph: argumentGraph,
      trace
    };

    // Attach rounds to output (for bundle serialization)
    if (multiRoundEnabled && rounds.length > 0) {
      output.rounds = rounds;
    }

    // Attach evidence violations if any (for log_only and warn modes)
    // Combine position-level and graph-level violations
    const allViolations: EvidenceViolation[] = [];
    if (!evidenceCheck.valid && evidenceStrictness !== "hard_fail") {
      allViolations.push(...evidenceCheck.violations);
    }
    if (!graphEvidenceCheck.valid && evidenceStrictness !== "hard_fail") {
      allViolations.push(...graphEvidenceCheck.violations);
    }
    if (allViolations.length > 0) {
      output.evidence_violations = allViolations;
    }

    // Attach tournament result if available
    if (tournamentResult) {
      output.tournament = tournamentResult;
    }

    const decisionSupportComputedAt = new Date().toISOString();
    let decisionSupportPayload: NonNullable<DebateOutput["decision_support"]>;
    try {
      const dsModel = await generateDecisionSupport(
        input,
        positions,
        synthesis,
        scorecard,
        tournamentResult,
        trace,
        getProviderForStance,
        getRemainingBudgetMs,
        decisionSupportComputedAt
      );
      if (dsModel) {
        decisionSupportPayload = dsModel;
      } else {
        trace.errors.push("Decision support: model output unavailable; using deterministic fallback.");
        decisionSupportPayload = buildDeterministicDecisionSupport({
          positions,
          synthesis,
          scorecard,
          tournament: tournamentResult,
          computedAt: decisionSupportComputedAt
        });
      }
    } catch (dsErr) {
      trace.errors.push(
        `Decision support generation threw: ${dsErr instanceof Error ? dsErr.message : String(dsErr)}; using deterministic fallback.`
      );
      decisionSupportPayload = buildDeterministicDecisionSupport({
        positions,
        synthesis,
        scorecard,
        tournament: tournamentResult,
        computedAt: decisionSupportComputedAt
      });
    }
    output.decision_support = decisionSupportPayload;

    output.simulation_model = buildSimulationModel({
      positions,
      synthesis,
      argumentGraph,
      decisionSupport: output.decision_support,
    });

    return {
      success: true,
      output
    };
  } catch (error) {
    trace.errors.push(`Orchestrator error: ${error instanceof Error ? error.message : String(error)}`);
    trace.timings_ms.total = Date.now() - startTime;

    return {
      success: false,
      error: {
        error: "Debate engine failure",
        details: [error instanceof Error ? error.message : String(error)],
        trace,
        trace_summary: summarizePositionFailures(trace)
      }
    };
  }
}

function buildDeterministicDecisionSupport(input: {
  positions: Position[];
  synthesis: Synthesis;
  scorecard: DebateScorecard;
  tournament?: DebateOutput["tournament"];
  computedAt: string;
}): NonNullable<DebateOutput["decision_support"]> {
  const cruxIds = (input.synthesis.cruxes ?? [])
    .map((c) => (typeof c === "object" && c !== null ? ((c as { crux_id?: string; hinge_id?: string }).crux_id ?? (c as { hinge_id?: string }).hinge_id) : undefined))
    .filter((v): v is string => typeof v === "string" && v.length > 0);

  const rankingByStance = new Map(
    (input.tournament?.rankings ?? []).map((r) => [r.stance_id, r])
  );

  const options = input.positions.map((p, idx) => {
    const stanceId = p.stance_id || `stance_${idx + 1}`;
    const stanceTitle = (p.stance || `Option ${idx + 1}`).toString().toLowerCase().split("_").map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join(" ");
    const ranking = rankingByStance.get(stanceId);
    const winRate = Math.max(0, Math.min(1, ranking?.win_rate ?? 0.5));
    const scorecardEntry = (input.scorecard.position_scores ?? []).find((s) => s.stance_id === stanceId);
    const overall = typeof scorecardEntry?.overall === "number" ? scorecardEntry.overall : 50;
    const upside = Math.round(Math.max(0, Math.min(100, 0.6 * overall + 40 * winRate)));
    const downside = Math.round(Math.max(0, Math.min(100, 100 - upside)));
    const claimIds = (p.steelman.key_claims ?? []).map((c) => c.claim_id).filter(Boolean);
    const evidenceIds = (p.steelman.key_claims ?? []).flatMap((c) => c.supported_by ?? []);

    const thesisRaw = typeof p.thesis === "string" ? p.thesis.trim() : "";
    const thesisSnippet =
      thesisRaw.length > 0
        ? thesisRaw.length > 200
          ? `${thesisRaw.slice(0, 200)}…`
          : thesisRaw
        : "";

    const avgConfidence = typeof ranking?.average_confidence === "number"
      ? Math.max(0, Math.min(1, ranking.average_confidence))
      : 0.6;
    const ciLow = Math.max(0, Math.min(1, avgConfidence - 0.15));
    const ciHigh = Math.max(ciLow, Math.min(1, avgConfidence + 0.15));

    return {
      id: `opt_${stanceId}`,
      title: stanceTitle,
      recommended: false,
      expected_upside: {
        text: thesisSnippet
          ? `Upside case for ${stanceTitle} hinges on: ${thesisSnippet}`
          : `Upside for ${stanceTitle} from the current scorecard and tournament mix (see numeric scores).`,
        score_0_100: upside
      },
      expected_downside: {
        text: thesisSnippet
          ? `Downside for ${stanceTitle} if that thesis or its key assumptions fail — see counterpoints and disconfirming evidence in the stance.`
          : `Downside for ${stanceTitle} if core assumptions fail (see stance vulnerabilities).`,
        score_0_100: downside
      },
      time_to_impact: (upside >= 70 ? "short" : upside >= 45 ? "medium" : "long") as
        | "short"
        | "medium"
        | "long",
      reversibility: "medium" as const,
      cost_level: "medium" as const,
      confidence_band: "mid" as const,
      confidence_interval: {
        low: ciLow,
        high: ciHigh
      },
      preconditions: (p.steelman.key_claims ?? []).flatMap((c) => c.assumptions ?? []).slice(0, 3),
      kill_criteria: [
        ...(p.vulnerabilities?.disconfirming_evidence_needed ?? []),
        ...(p.vulnerabilities?.best_counterarguments ?? [])
      ].slice(0, 3),
      safe_next_step: "Run a small reversible trial and measure disconfirming signals.",
      links: {
        claim_ids: claimIds,
        crux_ids: cruxIds,
        evidence_ids: evidenceIds
      }
    };
  }).sort((a, b) => b.expected_upside.score_0_100 - a.expected_upside.score_0_100);

  if (options[0]) options[0].recommended = true;

  return {
    version: "decision_support.v1",
    computed_at: input.computedAt,
    options
  };
}

function shouldAttemptPrimeDualPositionBatch(
  input: DebateInput,
  getProviderForStance: (stance: Stance) => { provider: ModelProvider; model: string },
  anyPersonaUsesPrimeIntellect: boolean
): boolean {
  const raw = process.env.PRIME_INTELLECT_DUAL_POSITIONS_BATCH?.trim().toLowerCase();
  if (raw === "false" || raw === "0" || raw === "no") {
    return false;
  }
  if (!anyPersonaUsesPrimeIntellect) {
    return false;
  }
  const personas = input.debate_config.personas;
  if (personas.length !== 2) {
    return false;
  }
  const set = new Set(personas);
  if (!(set.has("PROPONENT") && set.has("DEVILS_ADVOCATE")) || set.size !== 2) {
    return false;
  }
  const pPro = getProviderForStance("PROPONENT");
  const pDa = getProviderForStance("DEVILS_ADVOCATE");
  if (pPro.provider.name !== "prime_intellect" || pDa.provider.name !== "prime_intellect") {
    return false;
  }
  if (pPro.model !== pDa.model) {
    return false;
  }
  return true;
}

/**
 * One Prime `generateJSON` call returning both default debate positions.
 * Optional `working_notes` gives the model a non-UI field for planning; `positions` is UI-facing.
 */
async function tryPrimeDualPositionBatch(
  input: DebateInput,
  trace: DebateTrace,
  getProviderForStance: (stance: Stance) => { provider: ModelProvider; model: string },
  getRemainingGenerationBudgetMs: () => number
): Promise<Map<Stance, Position> | null> {
  const { provider, model: modelName } = getProviderForStance("PROPONENT");
  if (provider.name !== "prime_intellect") {
    return null;
  }

  const maxPerCallMs = input.debate_config.fast_mode
    ? 16_000
    : Number(process.env.PRIME_INTELLECT_POSITION_TIMEOUT_MS || "240000");
  const dualTimeoutCap = Number(process.env.PRIME_INTELLECT_DUAL_POSITION_TIMEOUT_MS ?? "");
  const timeoutMs = Math.max(
    2500,
    Math.min(
      getRemainingGenerationBudgetMs() - 120,
      Number.isFinite(dualTimeoutCap) && dualTimeoutCap >= 5000
        ? dualTimeoutCap
        : Math.min(Math.floor(maxPerCallMs * 2.1), getRemainingGenerationBudgetMs() - 120)
    )
  );
  if (timeoutMs <= 800) {
    trace.errors.push("Prime dual-position batch skipped: insufficient generation budget");
    return null;
  }

  const compact = compactForPrompt(input);
  /** Single-position default was 4096 — too small for rich Position JSON; dual batch must be >> 2× single for two stances. */
  const singleJsonMax = Number(process.env.PRIME_INTELLECT_POSITION_JSON_MAX_TOKENS || "12288");
  const dualEnv = process.env.PRIME_INTELLECT_DUAL_POSITION_JSON_MAX_TOKENS?.trim();
  const dualMaxTokens = Number(
    dualEnv && dualEnv.length > 0
      ? dualEnv
      : String(Math.min(65_536, Math.max(24_576, singleJsonMax * 3)))
  );

  const userPrompt = [
    "Task: In ONE JSON object, produce BOTH debate positions for the query below (Proponent and Devil's advocate).",
    `Query: ${input.user_query}`,
    `Clarifications: ${JSON.stringify(compact.clarifications)}`,
    `Evidence pool: ${JSON.stringify(compact.evidence)}`,
    "",
    "Output shape:",
    '{ "working_notes"?: string, "positions": [ Position, Position ] }',
    "",
    "- working_notes (optional): planning, outlines, or chain-of-thought. The app does NOT show this to users.",
    "- positions: EXACTLY two objects in this order:",
    '  [0] stance MUST be "PROPONENT" — full Position JSON (thesis, steelman.argument_md, key_claims[], evidence[], …).',
    '  [1] stance MUST be "DEVILS_ADVOCATE" — attack the strongest case in positions[0]; cite positions[0].thesis explicitly in your thesis or argument_md.',
    "",
    "Each Position must include: stance_id, stance, model_ref:{provider,model,version}, thesis, steelman:{argument_md,key_claims[],best_supporting_evidence[]}, vulnerabilities:{best_counterarguments[],disconfirming_evidence_needed[],known_failure_modes[]}, evidence[], confidence:{overall,calibration_note}, safety:{policy_flags[]}.",
    "Put long prose in working_notes and/or steelman.argument_md — keep key_claims[].text substantive but avoid duplicating the whole essay in every field.",
    "Return JSON only (no markdown fences)."
  ].join("\n");

  const systemPrompt =
    "You are Socratic Trident. Output one valid JSON object only. The UI reads `positions` only; optional `working_notes` is for your private planning.";

  const positionJsonTemperature = Number(
    process.env.PRIME_INTELLECT_POSITION_TEMPERATURE ??
      process.env.PRIME_INTELLECT_TEMPERATURE ??
      "0.2"
  );

  const buildDualJsonOpts = (model: string) => {
    const base = {
      system: systemPrompt,
      user: userPrompt,
      schema: dualDebatePositionsSchema as Record<string, unknown>,
      model,
      temperature: positionJsonTemperature,
      timeout_ms: timeoutMs,
      max_tokens: dualMaxTokens
    };
    return process.env.PRIME_INTELLECT_POSITION_USE_JSON_SCHEMA === "true"
      ? base
      : { ...base, json_object_only: true as const };
  };

  const maxRepairAttempts = effectiveMaxRepairAttempts(getRemainingGenerationBudgetMs());

  let response: Awaited<ReturnType<ModelProvider["generateJSON"]>>;
  try {
    response = await provider.generateJSON(buildDualJsonOpts(modelName));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    trace.errors.push(`Prime dual-position generateJSON failed: ${msg}`);
    recordEnginePositionFailure(trace, { stage: "position:primeDualBatch:generateJSON", error: err });
    if (classifyProviderErrorMessage(msg) === "REFUSAL") {
      return null;
    }
    const fb = process.env.PRIME_INTELLECT_POSITION_FALLBACK_MODEL?.trim();
    if (fb && fb !== modelName) {
      try {
        trace.errors.push(`Prime dual-position batch retrying with PRIME_INTELLECT_POSITION_FALLBACK_MODEL=${fb}`);
        response = await provider.generateJSON(buildDualJsonOpts(fb));
      } catch (fbErr) {
        recordEnginePositionFailure(trace, {
          stage: "position:primeDualBatch:generateJSON:fallback",
          error: fbErr
        });
        return null;
      }
    } else {
      return null;
    }
  }

  const parsedRoot = response.json as Record<string, unknown> | null | undefined;
  const positionsRaw = parsedRoot && Array.isArray(parsedRoot.positions) ? parsedRoot.positions : null;

  let dualSlots: ReadonlyArray<{ slotIndex: number; stance: Stance }>;

  if (!positionsRaw || positionsRaw.length === 0) {
    trace.errors.push(
      `Prime dual-position batch: expected positions[2], got ${positionsRaw ? positionsRaw.length : "missing"}`
    );
    recordPositionFailure(trace, {
      stage: "position:primeDualBatch:parse",
      class: "PARSE_NON_JSON",
      message_key: "positions array missing or empty"
    });
    return null;
  }

  if (positionsRaw.length === 1) {
    trace.errors.push(
      "Prime dual-position batch: only one position returned (often max_tokens truncation); validating as PROPONENT and generating DEVILS_ADVOCATE separately"
    );
    recordPositionFailure(trace, {
      stage: "position:primeDualBatch:parse",
      class: "PARSE_NON_JSON",
      message_key: "positions array length === 1 (partial batch)"
    });
    dualSlots = [{ slotIndex: 0, stance: "PROPONENT" }];
  } else if (positionsRaw.length === 2) {
    dualSlots = [
      { slotIndex: 0, stance: "PROPONENT" },
      { slotIndex: 1, stance: "DEVILS_ADVOCATE" }
    ];
  } else {
    trace.errors.push(
      `Prime dual-position batch: expected positions[2], got length ${positionsRaw.length} (unexpected)`
    );
    recordPositionFailure(trace, {
      stage: "position:primeDualBatch:parse",
      class: "PARSE_NON_JSON",
      message_key: "positions array length not 1 or 2"
    });
    return null;
  }
  const out = new Map<Stance, Position>();
  const repairsByStance: Partial<Record<Stance, number>> = {};

  for (const { slotIndex, stance } of dualSlots) {
    const positionIdentity: PositionCoercionIdentity = {
      stance,
      provider: provider.name,
      model: modelName
    };
    const validation = await validateAndRepairPosition(
      positionsRaw[slotIndex],
      {
        provider: provider.name,
        model: modelName,
        systemPrompt,
        userPrompt,
        modelProvider: provider,
        repairTimeoutMs: positionValidationRepairTimeoutMs(provider.name, timeoutMs),
        debugLabel: `${stance}/primeDualBatch`
      },
      maxRepairAttempts,
      positionIdentity
    );
    repairsByStance[stance] = validation.repairAttempts;
    if (validation.success && validation.result) {
      validation.result.stance = stance;
      validation.result.stance_id = `${stance.toLowerCase()}_position`;
      out.set(stance, validation.result);
    } else {
      trace.errors.push(
        `Prime dual-position batch: slot ${stance} failed validation: ${validation.errors.join(", ")}`
      );
      recordPositionFailure(trace, {
        stance,
        stage: "position:primeDualBatch:validate",
        class:
          validation.repairAttempts >= maxRepairAttempts && maxRepairAttempts > 0
            ? "REPAIR_EXHAUSTED"
            : "VALIDATION_FAIL",
        message_key: messageKeyFromError(validation.errors.join(" | "))
      });
    }
  }

  const lat = response.latency_ms;
  const lat0 = Math.max(1, Math.floor(lat / 2));
  const lat1 = Math.max(1, lat - lat0);
  for (const { stance } of dualSlots) {
    if (!out.has(stance)) {
      continue;
    }
    trace.persona_calls.push({
      stance,
      provider: provider.name,
      model: modelName,
      latency_ms: stance === "PROPONENT" ? lat0 : lat1,
      repairs: repairsByStance[stance] ?? 0
    });
  }

  if (out.size === 0) {
    return null;
  }
  const totalRepairs = (repairsByStance.PROPONENT ?? 0) + (repairsByStance.DEVILS_ADVOCATE ?? 0);
  console.log(
    `[DEBATE_ENGINE] Prime dual-position batch finished: ok_stances=${Array.from(out.keys()).join(",")}, latency_ms=${lat}, repairs=${totalRepairs}`
  );
  return out;
}

/**
 * Generate a position for a given stance.
 */
async function generatePosition(
  input: DebateInput,
  stance: Stance,
  trace: DebateTrace,
  getProviderForStance: (_stance: Stance) => { provider: ModelProvider; model: string },
  getRemainingBudgetMs: () => number,
  context?: { proponentThesis: string }
): Promise<Position | null> {
  let provider: ModelProvider;
  let modelName: string;
  try {
    const providerConfig = getProviderForStance(stance);
    provider = providerConfig.provider;
    modelName = providerConfig.model;
    console.log(
      `[DEBATE_ENGINE] Provider initialized: ${provider.name}, model: ${modelName}, supportsStructuredOutputs: ${provider.supportsStructuredOutputs}`
    );
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    console.error(`[DEBATE_ENGINE] Failed to get provider for ${stance}:`, errorMsg);
    trace.errors.push(`Failed to get provider for ${stance}: ${errorMsg}`);
    recordEnginePositionFailure(trace, { stance, stage: "position:providerInit", error });
    return null;
  }

    const envNonPrime = Number(process.env.DEBATE_POSITION_TIMEOUT_MS ?? "");
    const nonPrimeCap =
      Number.isFinite(envNonPrime) && envNonPrime >= 5000 ? envNonPrime : 120_000;
    const maxPerCallMs = input.debate_config.fast_mode
    ? 8000
    : provider.name === "prime_intellect"
      ? Number(process.env.PRIME_INTELLECT_POSITION_TIMEOUT_MS || "240000")
      : nonPrimeCap;
  const timeoutMs = Math.max(1200, Math.min(getRemainingBudgetMs() - 50, maxPerCallMs));
  if (timeoutMs <= 150) {
    trace.errors.push(`Budget exhausted before generating position for ${stance}`);
    recordPositionFailure(trace, {
      stance,
      stage: "position:budget",
      class: "BUDGET_EXHAUSTED",
      message_key: `timeoutMs=${timeoutMs}`
    });
    return null;
  }

  console.log(`[DEBATE_ENGINE] Starting position generation for ${stance}`);

  // Fill prompt template
  let userPrompt: string;
  try {
    const compact = compactForPrompt(input);
    if (provider.name === "prime_intellect") {
      userPrompt = [
        `Task: Generate one high-quality ${stance} position for the query below.`,
        `Query: ${input.user_query}`,
        `Clarifications: ${JSON.stringify(compact.clarifications)}`,
        `Evidence pool: ${JSON.stringify(compact.evidence)}`,
        "Return JSON only with this shape:",
        "{ stance_id, stance, model_ref:{provider,model,version}, thesis, steelman:{argument_md,key_claims[],best_supporting_evidence[]}, vulnerabilities:{best_counterarguments[],disconfirming_evidence_needed[],known_failure_modes[]}, evidence[], confidence:{overall,calibration_note}, safety:{policy_flags[]} }",
        "For key_claims[] include: claim_id,text,type (factual|causal|normative|forecast),strength (high|medium|low),supported_by,attacked_by,assumptions,uncertainty_note.",
        "For evidence[] each object MUST include: evidence_id, uri, source_type (paper|report|dataset|book|article|other), reliability:{tier 1-4 integer, rationale string}, relevance (0|1|2|3). Cite pool ids when possible; if none, uri may be \"about:blank\" and source_type \"other\"."
      ].join("\n");
    } else {
      // Get appropriate prompt template for non-Prime providers
      const promptTemplate =
        stance === "PROPONENT"
          ? getPrompt("STANCE_PROPONENT")
          : stance === "DEVILS_ADVOCATE"
            ? getPrompt("STANCE_DEVILS_ADVOCATE")
            : getPrompt("STANCE_PROPONENT");
      const proponentBlock =
        context?.proponentThesis && context.proponentThesis.length > 0
          ? context.proponentThesis
          : "The proponent stance is not available yet—steel-man the strongest affirmative answer implied by the user query and the evidence pool, then argue against that line.";
      userPrompt = promptTemplate
        .replace("{{USER_QUERY}}", input.user_query)
        .replace("{{CLARIFICATIONS_JSON}}", JSON.stringify(compact.clarifications))
        .replace("{{EVIDENCE_POOL_JSON}}", JSON.stringify(compact.evidence))
        .replace("{{PROPONENT_THESIS}}", proponentBlock);
    }
     
    console.log(`[DEBATE_ENGINE] Prompt filled for ${stance}, user prompt length: ${userPrompt.length}`);
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
     
    console.error(`[DEBATE_ENGINE] Failed to fill prompt template for ${stance}:`, errorMsg);
    trace.errors.push(`Failed to fill prompt template for ${stance}: ${errorMsg}`);
    return null;
  }

  const systemPrompt = "You are Socratic Trident. Output valid JSON only.";

  if (provider.name === "stub") {
    return makeFallbackPosition(stance, "stub", modelName);
  }

  const positionIdentity: PositionCoercionIdentity = {
    stance,
    provider: provider.name,
    model: modelName
  };

  const maxRepairAttempts = effectiveMaxRepairAttempts(getRemainingBudgetMs());

  let repairs = 0;

  try {
    let parsed: unknown;

    // Use Structured Outputs if supported, otherwise fall back to repair loop
    if (provider.supportsStructuredOutputs || provider.name === "stub") {
       
      console.log(`[DEBATE_ENGINE] Calling ${provider.name} generateJSON for ${stance} with model ${modelName}`);
      const positionJsonTemperature =
        provider.name === "prime_intellect"
          ? Number(
              process.env.PRIME_INTELLECT_POSITION_TEMPERATURE ??
                process.env.PRIME_INTELLECT_TEMPERATURE ??
                "0.2"
            )
          : (input.debate_config.model_run_lock?.temperature ?? 0.7);

      const buildPositionGenerateJsonOpts = (model: string) =>
        ({
          system: systemPrompt,
          user: userPrompt,
          schema: positionSchema as Record<string, unknown>,
          model,
          temperature: positionJsonTemperature,
          timeout_ms: timeoutMs,
          ...(provider.name === "prime_intellect"
            ? {
                max_tokens: Number(
                  process.env.PRIME_INTELLECT_POSITION_JSON_MAX_TOKENS || "12288"
                ),
                ...(process.env.PRIME_INTELLECT_POSITION_USE_JSON_SCHEMA === "true"
                  ? {}
                  : { json_object_only: true as const })
              }
            : {})
        });

      let response: Awaited<ReturnType<ModelProvider["generateJSON"]>> | undefined;
      let primaryJsonError: unknown;
      try {
        response = await provider.generateJSON(buildPositionGenerateJsonOpts(modelName));
      } catch (providerError) {
        primaryJsonError = providerError;
        const errorMsg = providerError instanceof Error ? providerError.message : String(providerError);
        const errorStack = providerError instanceof Error ? providerError.stack : undefined;

        console.error(`[DEBATE_ENGINE] Provider generateJSON failed for ${stance}:`, errorMsg);
        if (errorStack) {
          console.error(`[DEBATE_ENGINE] Provider error stack:`, errorStack);
        }

        if (provider.name !== "prime_intellect") {
          throw providerError;
        }

        recordEnginePositionFailure(trace, { stance, stage: "position:generateJSON", error: providerError });
        if (classifyProviderErrorMessage(errorMsg) === "REFUSAL") {
          return null;
        }

        const fb = process.env.PRIME_INTELLECT_POSITION_FALLBACK_MODEL?.trim();
        if (fb && fb !== modelName) {
          try {
            console.warn(
              `[DEBATE_ENGINE] Prime generateJSON failed for ${stance}; retrying with PRIME_INTELLECT_POSITION_FALLBACK_MODEL=${fb}`
            );
            response = await provider.generateJSON(buildPositionGenerateJsonOpts(fb));
          } catch (fbErr) {
            recordEnginePositionFailure(trace, {
              stance,
              stage: "position:generateJSON:fallback",
              error: fbErr
            });
          }
        }
      }

      if (!response) {
        const remainingCap = Math.max(0, getRemainingBudgetMs() - 50);
        const textBudget = Math.max(
          2000,
          Math.min(remainingCap, Math.max(timeoutMs + 20000, 45_000))
        );
        if (textBudget <= 500) {
          if (primaryJsonError !== undefined) {
            throw primaryJsonError;
          }
          return null;
        }

        trace.errors.push(
          `Prime Intellect generateJSON failed for ${stance}; retrying with generateText (textBudget=${textBudget})`
        );
        console.warn(
          `[DEBATE_ENGINE] Prime generateJSON exhausted for ${stance}, using text fallback (${textBudget}ms budget)`
        );

        const textRecovered = await runPrimePositionTextFallback({
          stance,
          provider,
          modelName,
          systemPrompt,
          userPrompt,
          textBudget,
          trace,
          repairTimeoutMs: timeoutMs,
          maxRepairAttempts,
          rethrowOnTextFailure: primaryJsonError
        });
        if (textRecovered) {
          return textRecovered;
        }
        return null;
      }

      parsed = response.json;
      repairs = response.repairs ?? 0;

      const rawHint = summarizeProviderRaw(response.raw, debateEngineVerboseLogging() ? 1600 : 600);
      console.log(
        `[DEBATE_ENGINE] generateJSON done for ${stance}: latency_ms=${response.latency_ms}, repairs=${repairs}, parsed=${describeUnknown(parsed)}, raw_hint=${rawHint}`
      );
      if (parsed === undefined) {
        const msg = `Provider returned undefined json for ${stance} (${provider.name})`;
        trace.errors.push(msg);
        console.error(`[DEBATE_ENGINE] ${msg}`);
        recordPositionFailure(trace, {
          stance,
          stage: "position:generateJSON",
          class: "EMPTY_CONTENT",
          message_key: msg
        });
      }

      // Still validate (should pass with Structured Outputs)
      const validation = await validateAndRepairPosition(
        parsed,
        {
          provider: provider.name,
          model: modelName,
          systemPrompt,
          userPrompt,
          modelProvider: provider,
          repairTimeoutMs: positionValidationRepairTimeoutMs(provider.name, timeoutMs),
          debugLabel: `${stance}/generateJSON`
        },
        maxRepairAttempts,
        positionIdentity
      );

      repairs += validation.repairAttempts;

      if (validation.success && validation.result) {
        // Enforce canonical stance identity for default-dissent guarantees.
        validation.result.stance = stance;
        validation.result.stance_id = `${stance.toLowerCase()}_position`;
        trace.persona_calls.push({
          stance,
          provider: provider.name,
          model: modelName,
          latency_ms: response.latency_ms,
          repairs
        });

        return validation.result;
      } else {
        const vErr = validation.errors.join(", ");
        trace.errors.push(`Position validation failed for ${stance}: ${vErr}`);
        console.error(
          `[DEBATE_ENGINE] Position validation failed for ${stance} after generateJSON: ${vErr}; coerced_preview=${truncateJson(parsed, 1400)}`
        );
        const repairCap = maxRepairAttempts;
        recordPositionFailure(trace, {
          stance,
          stage: "position:generateJSON:validate",
          class:
            validation.repairAttempts >= repairCap && repairCap > 0
              ? "REPAIR_EXHAUSTED"
              : "VALIDATION_FAIL",
          message_key: messageKeyFromError(vErr)
        });
        if (provider.name === "prime_intellect") {
          const remainingCap = Math.max(0, getRemainingBudgetMs() - 50);
          const textBudget = Math.max(
            2000,
            Math.min(remainingCap, Math.max(timeoutMs + 20000, 45_000))
          );
          if (textBudget > 500) {
            console.warn(
              `[DEBATE_ENGINE] Prime generateJSON output failed validation for ${stance}; trying text/json_object fallback (${textBudget}ms)`
            );
            const recovered = await runPrimePositionTextFallback({
              stance,
              provider,
              modelName,
              systemPrompt,
              userPrompt,
              textBudget,
              trace,
              repairTimeoutMs: timeoutMs,
              maxRepairAttempts
            });
            if (recovered) {
              return recovered;
            }
            trace.errors.push(
              `Prime text fallback after failed generateJSON validation did not yield a valid position for ${stance}`
            );
          } else {
            trace.errors.push(
              `Skipped Prime text fallback for ${stance} after validation failure (textBudget=${textBudget} <= 500)`
            );
            console.warn(`[DEBATE_ENGINE] Skipped Prime text fallback for ${stance}: textBudget=${textBudget}`);
            recordPositionFailure(trace, {
              stance,
              stage: "position:primeTextFallback",
              class: "BUDGET_EXHAUSTED",
              message_key: `textBudget=${textBudget}`
            });
          }
        }
        return null;
      }
    } else {
      // Fallback: use text generation + repair loop
       
      console.log(`[DEBATE_ENGINE] Calling ${provider.name} generateText for ${stance} with model ${modelName}`);
      let response;
      try {
        const textOptions: {
          system: string;
          user: string;
          model: string;
          temperature: number;
          timeout_ms: number;
          max_tokens?: number;
        } = {
          system: systemPrompt,
          user: userPrompt,
          model: modelName,
          temperature:
            provider.name === "prime_intellect"
              ? 0.2
              : (input.debate_config.model_run_lock?.temperature ?? 0.7),
          timeout_ms: timeoutMs + (provider.name === "prime_intellect" ? 12000 : 0)
        };
        if (provider.name === "prime_intellect") {
          textOptions.max_tokens = Number(
            process.env.PRIME_INTELLECT_POSITION_TEXT_MAX_TOKENS || "4096"
          );
        }
        response = await provider.generateText(textOptions);
      } catch (providerError) {
        const errorMsg = providerError instanceof Error ? providerError.message : String(providerError);
        const errorStack = providerError instanceof Error ? providerError.stack : undefined;
         
        console.error(`[DEBATE_ENGINE] Provider generateText failed for ${stance}:`, errorMsg);
        if (errorStack) {
           
          console.error(`[DEBATE_ENGINE] Provider error stack:`, errorStack);
        }
        throw providerError; // Re-throw to be caught by outer catch
      }

      // Parse JSON from text response
      const textBody = response.text || "";
      console.log(
        `[DEBATE_ENGINE] generateText done for ${stance}: latency_ms=${response.latency_ms}, text_len=${textBody.length}, preview=${oneLinePreview(textBody, 240)}`
      );
      if (provider.name === "prime_intellect") {
        try {
          parsed = parsePrimeIntellectModelJson(
            textBody,
            primeParseFinishCtx(getPrimeChoiceFinishReason(response.raw))
          );
        } catch (primeErr) {
          recordEnginePositionFailure(trace, {
            stance,
            stage: "position:generateText:parse",
            error: primeErr,
            overrideClass: "PARSE_NON_JSON"
          });
          throw primeErr;
        }
      } else {
        parsed = parseJsonFromTextResponse(textBody);
      }
      console.log(`[DEBATE_ENGINE] Parsed generateText output for ${stance}: ${describeUnknown(parsed)}`);

      const repairResult = await validateAndRepairPosition(
        parsed,
        {
          provider: provider.name,
          model: modelName,
          systemPrompt,
          userPrompt,
          modelProvider: provider,
          repairTimeoutMs: positionValidationRepairTimeoutMs(provider.name, timeoutMs + 5000),
          debugLabel: `${stance}/generateText`
        },
        maxRepairAttempts,
        positionIdentity
      );

      repairs = repairResult.repairAttempts;

      if (repairResult.success && repairResult.result) {
        // Enforce canonical stance identity for default-dissent guarantees.
        repairResult.result.stance = stance;
        repairResult.result.stance_id = `${stance.toLowerCase()}_position`;
        trace.persona_calls.push({
          stance,
          provider: provider.name,
          model: modelName,
          latency_ms: response.latency_ms,
          repairs
        });

        return repairResult.result;
      } else {
        const repairErrors = repairResult.errors.join(", ");
        trace.errors.push(`Position generation failed for ${stance}: ${repairErrors}`);
         
        console.error(`[DEBATE_ENGINE] Position generation failed for ${stance} after repair attempts:`, repairErrors);
        recordPositionFailure(trace, {
          stance,
          stage: "position:generateText:validate",
          class:
            repairResult.repairAttempts >= maxRepairAttempts && maxRepairAttempts > 0
              ? "REPAIR_EXHAUSTED"
              : "VALIDATION_FAIL",
          message_key: messageKeyFromError(repairErrors)
        });
        return null;
      }
    }
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    const errorStack = error instanceof Error ? error.stack : undefined;
    trace.errors.push(`Model call failed for ${stance}: ${errorMsg}`);
    recordEnginePositionFailure(trace, { stance, stage: "position:model", error });
     
    console.error(`[DEBATE_ENGINE] Model call failed for ${stance}:`, errorMsg);
    if (errorStack) {
       
      console.error(`[DEBATE_ENGINE] Stack trace:`, errorStack);
    }
    if (shouldUseLocalFallback()) {
      console.warn(
        `[DEBATE_ENGINE] MODEL_FALLBACK placeholder position for ${stance} after model error (${errorMsg}). ` +
          `Default is no placeholders; set ALLOW_MODEL_FALLBACK=true only if you accept degraded stances.`
      );
      return makeFallbackPosition(stance, provider.name, modelName);
    }
    return null;
  }
}

/**
 * Generate synthesis from positions.
 */
async function generateSynthesis(
  input: DebateInput,
  positions: Position[],
  trace: DebateTrace,
  getProviderForStance: (_stance: Stance) => { provider: ModelProvider; model: string },
  getRemainingBudgetMs: () => number
): Promise<Synthesis | null> {
  const remainingMs = getRemainingBudgetMs();
  const totalBudgetMs = input.debate_config.time_budget_ms || 60000;
  // Allow long synthesis when wall budget is large; still bounded to avoid runaway calls.
  const synthesisMaxCap = Math.min(
    10_800_000,
    Math.max(120_000, Math.floor(totalBudgetMs * 0.38))
  );
  const envCap = Number(process.env.SYNTHESIS_TIMEOUT_MS ?? "");
  const defaultCapMs = input.debate_config.fast_mode ? 8000 : Math.min(180_000, synthesisMaxCap);
  const synthesisCapMs = Number.isFinite(envCap) && envCap >= 3000
    ? Math.min(envCap, synthesisMaxCap)
    : Math.min(defaultCapMs, synthesisMaxCap);
  const timeoutMs = Math.max(2000, Math.min(remainingMs - 150, synthesisCapMs));
  if (remainingMs < 800 || timeoutMs < 1800) {
    trace.errors.push(
      `Budget exhausted before synthesis stage (${remainingMs}ms remaining, synthesis timeout budget ${timeoutMs}ms)`
    );
    return null;
  }
  // Use first stance's provider for synthesis, or default
  const { provider, model: modelName } = getProviderForStance(input.debate_config.personas[0] || "PROPONENT");

  // Select prompt template based on synthesis_style
  const synthesisStyle = input.debate_config.synthesis_style || "crux_focused";
  let promptName: keyof typeof PROMPTS;
  switch (synthesisStyle) {
    case "minimal":
      promptName = "SYNTHESIS_MINIMAL";
      break;
    case "detailed":
      promptName = "SYNTHESIS_DETAILED";
      break;
    case "crux_focused":
    default:
      promptName = "SYNTHESIS_CRUX_FOCUSED";
      break;
  }
  const promptTemplate = getPrompt(promptName);

  // Build simplified scorecard for synthesis prompt
  const scorecard: DebateScorecard = {
    weights: {
      EVIDENCE_DENSITY: 1,
      STEELMAN_QUALITY: 1,
      ASSUMPTION_CLARITY: 1,
      CAUSAL_VALIDITY: 1,
      UNCERTAINTY_CALIBRATION: 1,
      DISSENT_VALUE: 1,
      FAITHFULNESS_TO_SOURCES: 1
    },
    position_scores: positions.map((p) => ({
      stance_id: p.stance_id,
      axes: {
        EVIDENCE_DENSITY: 50,
        STEELMAN_QUALITY: 50,
        ASSUMPTION_CLARITY: 50,
        CAUSAL_VALIDITY: 50,
        UNCERTAINTY_CALIBRATION: 50,
        DISSENT_VALUE: 50,
        FAITHFULNESS_TO_SOURCES: 50
      },
      notes: {
        EVIDENCE_DENSITY: "",
        STEELMAN_QUALITY: "",
        ASSUMPTION_CLARITY: "",
        CAUSAL_VALIDITY: "",
        UNCERTAINTY_CALIBRATION: "",
        DISSENT_VALUE: "",
        FAITHFULNESS_TO_SOURCES: ""
      },
      overall: 50
    })),
    selected_for_display: positions.map((p) => p.stance_id)
  };

  const synthesisPositions = positions.map((p) => ({
    stance_id: p.stance_id,
    stance: p.stance,
    thesis: p.thesis,
    key_claims: p.steelman.key_claims.slice(0, 4).map((c) => ({
      claim_id: c.claim_id,
      text: c.text,
      type: c.type,
      strength: c.strength
    })),
    vulnerabilities: {
      best_counterarguments: p.vulnerabilities.best_counterarguments.slice(0, 3)
    },
    confidence: p.confidence
  }));
  const compact = compactForPrompt(input);

  const userPrompt =
    provider.name === "prime_intellect"
      ? [
          `User question (answer THIS, not a different topic): ${input.user_query}`,
          `Clarifications: ${JSON.stringify(compact.clarifications).slice(0, 900)}`,
          `Positions: ${JSON.stringify(synthesisPositions)}`,
          "minimal_answer must explicitly reference the user's topic and the strongest disagreement between positions—no generic filler.",
          "cruxes[].description must name what is at stake for this specific question (not abstract philosophy).",
          "Return JSON only with: common_ground[], cruxes[{hinge_id,description,which_evidence_would_move[],which_assumptions_drive[]}], recommended_next_questions[], decision_surface{if_assumption_A_then,if_assumption_not_A_then}, minimal_answer."
        ].join("\n")
      : promptTemplate
          .replace("{{USER_QUERY}}", input.user_query)
          .replace("{{CLARIFICATIONS_JSON}}", JSON.stringify(input.clarifications))
          .replace("{{POSITIONS_JSON}}", JSON.stringify(positions))
          .replace("{{SCORECARD_JSON}}", JSON.stringify(scorecard));

  const systemPrompt = "You are Socratic Trident's synthesis system. Output valid JSON only.";

  if (provider.name === "stub") {
    return {
      common_ground: ["Stub common ground"],
      cruxes: [
        {
          hinge_id: "hinge_stub_1",
          description: "Stub hinge",
          which_evidence_would_move: [],
          which_assumptions_drive: []
        }
      ],
      recommended_next_questions: ["Stub next question"],
      decision_surface: {
        if_assumption_A_then: "Stub outcome A",
        if_assumption_not_A_then: "Stub outcome B"
      },
      minimal_answer: "Stub minimal answer"
    };
  }

  const lockTemp = input.debate_config.model_run_lock?.temperature ?? 0.7;
  const jsonTemperature = provider.name === "prime_intellect" ? 0.25 : lockTemp;
  const envSynTok = Number(process.env.PRIME_INTELLECT_SYNTHESIS_MAX_TOKENS ?? "");
  const primeSynthesisMaxTokens =
    provider.name === "prime_intellect"
      ? Number.isFinite(envSynTok) && envSynTok >= 512
        ? Math.min(Math.floor(envSynTok), 32_000)
        : 4096
      : undefined;

  const runSynthesisJson = async (
    prompt: string,
    callTimeoutMs: number,
    temperature: number,
    maxTokens?: number
  ): Promise<Synthesis | null> => {
    const usePrimeJsonObject =
      provider.name === "prime_intellect" &&
      (process.env.PRIME_INTELLECT_SYNTHESIS_USE_JSON_SCHEMA ?? "").trim().toLowerCase() !== "true";
    const response = await provider.generateJSON({
      system: systemPrompt,
      user: prompt,
      schema: synthesisSchema as Record<string, unknown>,
      model: modelName,
      temperature,
      ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
      timeout_ms: callTimeoutMs,
      ...(usePrimeJsonObject ? { json_object_only: true as const } : {})
    });

    const validation = await validateAndRepairSynthesis(response.json, {
      provider: provider.name,
      model: modelName,
      systemPrompt,
      userPrompt: prompt,
      modelProvider: provider,
      repairTimeoutMs: Math.min(240_000, Math.max(15_000, callTimeoutMs + 15_000))
    });

    if (validation.success && validation.result) {
      return validation.result;
    }
    trace.errors.push(`Synthesis validation failed: ${validation.errors.join(", ")}`);
    return null;
  };

  const runSynthesisText = async (prompt: string, callTimeoutMs: number, temperature: number): Promise<Synthesis | null> => {
    const textOpts: {
      system: string;
      user: string;
      model: string;
      temperature: number;
      timeout_ms: number;
      max_tokens?: number;
      json_mode?: boolean;
    } = {
      system: systemPrompt,
      user: prompt,
      model: modelName,
      temperature,
      timeout_ms: callTimeoutMs
    };
    if (provider.name === "prime_intellect") {
      const tTok = Number(process.env.PRIME_INTELLECT_SYNTHESIS_TEXT_MAX_TOKENS ?? "");
      textOpts.max_tokens =
        Number.isFinite(tTok) && tTok >= 512 ? Math.min(Math.floor(tTok), 16_000) : 4096;
      textOpts.json_mode = true;
    }
    const response = await provider.generateText(textOpts);
    let parsed: unknown;
    try {
      parsed = parseJsonFromTextResponse(response.text || "");
    } catch (parseErr) {
      trace.errors.push(
        `Synthesis text parse failed: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`
      );
      return null;
    }
    const repairResult = await validateAndRepairSynthesis(parsed, {
      provider: provider.name,
      model: modelName,
      systemPrompt,
      userPrompt: prompt,
      modelProvider: provider,
      repairTimeoutMs: Math.min(240_000, Math.max(15_000, callTimeoutMs + 15_000))
    });
    if (repairResult.success && repairResult.result) {
      return repairResult.result;
    }
    trace.errors.push(`Synthesis generation failed: ${repairResult.errors.join(", ")}`);
    return null;
  };

  try {
    // Use Structured Outputs if supported
    if (provider.supportsStructuredOutputs || provider.name === "stub") {
      const maxTok = primeSynthesisMaxTokens;
      let result = await runSynthesisJson(userPrompt, timeoutMs, jsonTemperature, maxTok);
      if (result) {
        return result;
      }

      // Prime: compact prompt + extra time — upstream often truncates at default token limits or times out on long context.
      if (provider.name === "prime_intellect") {
        const extra = Math.min(90_000, Math.max(12_000, getRemainingBudgetMs() - 400));
        const compactTimeout = Math.min(timeoutMs + extra, getRemainingBudgetMs() - 200);
        if (compactTimeout >= 4000) {
          const tinyPositions = positions.map((p) => ({
            stance_id: p.stance_id,
            stance: p.stance,
            thesis: p.thesis.slice(0, 220),
            key_claims: p.steelman.key_claims.slice(0, 2).map((c) => c.text.slice(0, 140)),
            top_counterarguments: p.vulnerabilities.best_counterarguments.slice(0, 2).map((x) => x.slice(0, 120))
          }));
          const compactPrompt = [
            `Query: ${input.user_query.slice(0, 420)}`,
            `Clarifications: ${JSON.stringify(compact.clarifications).slice(0, 520)}`,
            `Positions summary: ${JSON.stringify(tinyPositions).slice(0, 1800)}`,
            "Return JSON only with: common_ground[], cruxes[{hinge_id,description,which_evidence_would_move[],which_assumptions_drive[]}], recommended_next_questions[], decision_surface{if_assumption_A_then,if_assumption_not_A_then}, minimal_answer."
          ].join("\n");
          trace.errors.push("Synthesis: retrying with compact prompt after first attempt failed");
          const compactMax =
            provider.name === "prime_intellect"
              ? Math.min(8192, primeSynthesisMaxTokens ?? 4096)
              : 1400;
          result = await runSynthesisJson(compactPrompt, compactTimeout, 0.2, compactMax);
          if (result) {
            return result;
          }
          trace.errors.push("Synthesis: retrying with text generation after JSON attempts failed");
          const textResult = await runSynthesisText(
            compactPrompt,
            Math.min(compactTimeout + 12_000, getRemainingBudgetMs() - 200),
            0.2
          );
          if (textResult) {
            return textResult;
          }
        }
      }

      return null;
    }

    // Fallback: text generation + repair loop (non–structured-output providers)
    const response = await provider.generateText({
      system: systemPrompt,
      user: userPrompt,
      model: modelName,
      temperature: lockTemp,
      timeout_ms: timeoutMs
    });

    let parsed: unknown;
    try {
      parsed = parseJsonFromTextResponse(response.text || "");
    } catch (parseErr) {
      trace.errors.push(
        `Synthesis text parse failed: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`
      );
      return null;
    }
    const repairResult = await validateAndRepairSynthesis(parsed, {
      provider: provider.name,
      model: modelName,
      systemPrompt,
      userPrompt,
      modelProvider: provider,
      repairTimeoutMs: Math.min(60000, Math.max(8000, timeoutMs + 5000))
    });
    if (repairResult.success && repairResult.result) {
      return repairResult.result;
    }
    trace.errors.push(`Synthesis generation failed: ${repairResult.errors.join(", ")}`);
    return null;
  } catch (error) {
    trace.errors.push(`Synthesis model call failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

function synthesisCruxIdsForDecisionSupport(synthesis: Synthesis): string[] {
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
 * Model-backed decision support grounded in stances + synthesis; returns null when the LLM path fails (caller may fall back).
 */
async function generateDecisionSupport(
  input: DebateInput,
  positions: Position[],
  synthesis: Synthesis,
  scorecard: DebateScorecard,
  tournament: DebateOutput["tournament"] | undefined,
  trace: DebateTrace,
  getProviderForStance: (stance: Stance) => { provider: ModelProvider; model: string },
  getRemainingBudgetMs: () => number,
  computedAt: string
): Promise<NonNullable<DebateOutput["decision_support"]> | null> {
  const dsCtx: DecisionSupportCoercionContext = { positions, synthesis, computedAt };
  const remainingMs = getRemainingBudgetMs();
  const totalBudgetMs = input.debate_config.time_budget_ms || 60000;
  const dsMaxCap = Math.min(180_000, Math.max(12_000, Math.floor(totalBudgetMs * 0.22)));
  const envCap = Number(process.env.DECISION_SUPPORT_TIMEOUT_MS ?? "");
  const defaultCapMs = input.debate_config.fast_mode ? 6000 : Math.min(120_000, dsMaxCap);
  const decisionSupportCapMs =
    Number.isFinite(envCap) && envCap >= 2500
      ? Math.min(envCap, dsMaxCap)
      : Math.min(defaultCapMs, dsMaxCap);
  const timeoutMs = Math.max(1800, Math.min(remainingMs - 120, decisionSupportCapMs));
  if (remainingMs < 600 || timeoutMs < 1600) {
    trace.errors.push(
      `Budget nearly exhausted before decision-support stage (${remainingMs}ms remaining, cap ${timeoutMs}ms)`
    );
    return null;
  }

  const { provider, model: modelName } = getProviderForStance(input.debate_config.personas[0] || "PROPONENT");

  if (provider.name === "stub") {
    const crux = synthesisCruxIdsForDecisionSupport(synthesis);
    const stubRaw = {
      version: "decision_support.v1" as const,
      computed_at: computedAt,
      options: positions.map((p, i) => {
        const claimIds = (p.steelman?.key_claims ?? []).map((c) => c.claim_id).filter(Boolean);
        const evIds = [...new Set((p.steelman?.key_claims ?? []).flatMap((c) => c.supported_by ?? []))];
        const pre = (p.steelman?.key_claims ?? []).flatMap((c) => c.assumptions ?? []).slice(0, 2);
        const kill = (p.vulnerabilities?.best_counterarguments ?? []).slice(0, 2);
        return {
          id: `opt_${p.stance_id}`,
          title: String(p.stance ?? "stance")
            .toLowerCase()
            .split("_")
            .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
            .join(" "),
          recommended: i === 0,
          expected_upside: {
            text: `Stub path: upside narrative tied to this stance’s thesis: ${p.thesis.slice(0, 160)}`,
            score_0_100: 58
          },
          expected_downside: {
            text: "Stub path: downside if vulnerabilities or counterarguments in this stance dominate.",
            score_0_100: 42
          },
          time_to_impact: "medium" as const,
          reversibility: "medium" as const,
          cost_level: "medium" as const,
          confidence_band: "mid" as const,
          confidence_interval: { low: 0.52, high: 0.78 },
          preconditions: pre.length > 0 ? pre : ["Stub: verify top assumptions from key claims."],
          kill_criteria: kill.length > 0 ? kill : ["Stub: watch for disconfirming evidence on the thesis."],
          safe_next_step: "Stub: gather one targeted measurement tied to the top synthesis crux.",
          links: {
            claim_ids: claimIds,
            crux_ids: crux,
            evidence_ids: evIds
          }
        };
      })
    };
    const v = validateDecisionSupportSchema(stubRaw, dsCtx);
    return v.valid && v.decision_support ? v.decision_support : null;
  }

  const compact = compactForPrompt(input);
  const stancesForDs = positions.map((p) => ({
    stance_id: p.stance_id,
    stance: p.stance,
    thesis: p.thesis,
    key_claims: p.steelman.key_claims.slice(0, 6).map((c) => ({
      claim_id: c.claim_id,
      text: c.text,
      type: c.type,
      strength: c.strength,
      supported_by: c.supported_by,
      assumptions: c.assumptions.slice(0, 4)
    })),
    best_counterarguments: p.vulnerabilities.best_counterarguments.slice(0, 5),
    disconfirming_evidence_needed: p.vulnerabilities.disconfirming_evidence_needed.slice(0, 4)
  }));

  const optionIdsLine = positions.map((p) => `"opt_${p.stance_id}"`).join(", ");
  const promptTemplate = getPrompt("DECISION_SUPPORT");
  const synthesisJson = JSON.stringify(synthesis);
  const stancesJson = JSON.stringify(stancesForDs);

  const userPrompt =
    provider.name === "prime_intellect"
      ? [
          `User question: ${input.user_query}`,
          `Clarifications: ${JSON.stringify(compact.clarifications).slice(0, 900)}`,
          `Scorecard (scores/notes): ${JSON.stringify(scorecard).slice(0, 3500)}`,
          ...(tournament ? [`Tournament: ${JSON.stringify(tournament).slice(0, 2500)}`] : []),
          `Stances: ${stancesJson.slice(0, 12_000)}`,
          `Synthesis: ${synthesisJson.slice(0, 10_000)}`,
          `Required option ids: [ ${optionIdsLine} ]`,
          "Return JSON only: version decision_support.v1, computed_at ISO-8601 string, options[] with all required fields per schema."
        ].join("\n")
      : promptTemplate
          .replace("{{USER_QUERY}}", input.user_query)
          .replace("{{CLARIFICATIONS_JSON}}", JSON.stringify(input.clarifications))
          .replace("{{STANCES_JSON}}", stancesJson)
          .replace("{{SYNTHESIS_JSON}}", synthesisJson)
          .replace("{{OPTION_IDS_LINE}}", optionIdsLine);

  const systemPrompt =
    "You are Socratic Trident's decision-support stage. Output valid JSON only matching decision_support.v1.";

  const lockTemp = input.debate_config.model_run_lock?.temperature ?? 0.7;
  const jsonTemperature = provider.name === "prime_intellect" ? 0.25 : lockTemp;
  const envDsTok = Number(process.env.PRIME_INTELLECT_DECISION_SUPPORT_MAX_TOKENS ?? "");
  const primeDsMaxTokens =
    provider.name === "prime_intellect"
      ? Number.isFinite(envDsTok) && envDsTok >= 512
        ? Math.min(Math.floor(envDsTok), 24_000)
        : 4096
      : undefined;

  const maxRepair = effectiveMaxRepairAttempts(getRemainingBudgetMs());

  const runDsJson = async (
    prompt: string,
    callTimeoutMs: number,
    temperature: number,
    maxTokens?: number
  ): Promise<NonNullable<DebateOutput["decision_support"]> | null> => {
    const usePrimeJsonObject =
      provider.name === "prime_intellect" &&
      (process.env.PRIME_INTELLECT_DECISION_SUPPORT_USE_JSON_SCHEMA ?? "").trim().toLowerCase() !== "true";
    const response = await provider.generateJSON({
      system: systemPrompt,
      user: prompt,
      schema: decisionSupportSchema as Record<string, unknown>,
      model: modelName,
      temperature,
      ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
      timeout_ms: callTimeoutMs,
      ...(usePrimeJsonObject ? { json_object_only: true as const } : {})
    });

    const validation = await validateAndRepairDecisionSupport(
      response.json,
      {
        provider: provider.name,
        model: modelName,
        systemPrompt,
        userPrompt: prompt,
        modelProvider: provider,
        repairTimeoutMs: Math.min(120_000, Math.max(12_000, callTimeoutMs + 12_000)),
        debugLabel: "decision_support",
        decisionSupportCtx: dsCtx
      },
      maxRepair
    );

    if (validation.success && validation.result) {
      return validation.result;
    }
    trace.errors.push(`Decision support validation failed: ${validation.errors.join(", ")}`);
    return null;
  };

  const runDsText = async (
    prompt: string,
    callTimeoutMs: number,
    temperature: number
  ): Promise<NonNullable<DebateOutput["decision_support"]> | null> => {
    const textOpts: {
      system: string;
      user: string;
      model: string;
      temperature: number;
      timeout_ms: number;
      max_tokens?: number;
      json_mode?: boolean;
    } = {
      system: systemPrompt,
      user: prompt,
      model: modelName,
      temperature,
      timeout_ms: callTimeoutMs
    };
    if (provider.name === "prime_intellect") {
      const tTok = Number(process.env.PRIME_INTELLECT_DECISION_SUPPORT_TEXT_MAX_TOKENS ?? "");
      textOpts.max_tokens =
        Number.isFinite(tTok) && tTok >= 512 ? Math.min(Math.floor(tTok), 12_000) : 4096;
      textOpts.json_mode = true;
    }
    const response = await provider.generateText(textOpts);
    let parsed: unknown;
    try {
      parsed = parseJsonFromTextResponse(response.text || "");
    } catch (parseErr) {
      trace.errors.push(
        `Decision support text parse failed: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`
      );
      return null;
    }
    const repairResult = await validateAndRepairDecisionSupport(parsed, {
      provider: provider.name,
      model: modelName,
      systemPrompt,
      userPrompt: prompt,
      modelProvider: provider,
      repairTimeoutMs: Math.min(120_000, Math.max(12_000, callTimeoutMs + 12_000)),
      debugLabel: "decision_support",
      decisionSupportCtx: dsCtx
    }, maxRepair);
    if (repairResult.success && repairResult.result) {
      return repairResult.result;
    }
    trace.errors.push(`Decision support generation failed: ${repairResult.errors.join(", ")}`);
    return null;
  };

  try {
    if (provider.supportsStructuredOutputs) {
      const maxTok = primeDsMaxTokens;
      let result = await runDsJson(userPrompt, timeoutMs, jsonTemperature, maxTok);
      if (result) {
        return result;
      }

      if (provider.name === "prime_intellect") {
        const extra = Math.min(60_000, Math.max(8000, getRemainingBudgetMs() - 300));
        const compactTimeout = Math.min(timeoutMs + extra, getRemainingBudgetMs() - 150);
        if (compactTimeout >= 3500) {
          const tinyStances = positions.map((p) => ({
            stance_id: p.stance_id,
            stance: p.stance,
            thesis: p.thesis.slice(0, 200),
            key_claims: p.steelman.key_claims.slice(0, 3).map((c) => ({
              claim_id: c.claim_id,
              text: c.text.slice(0, 120)
            }))
          }));
          const compactPrompt = [
            `Query: ${input.user_query.slice(0, 420)}`,
            `Stances: ${JSON.stringify(tinyStances).slice(0, 4000)}`,
            `Synthesis: ${JSON.stringify(synthesis).slice(0, 3500)}`,
            `Option ids: [ ${optionIdsLine} ]`,
            "JSON only: decision_support.v1 with version, computed_at, options[]."
          ].join("\n");
          trace.errors.push("Decision support: retrying with compact prompt after structured attempt failed");
          const compactMax =
            provider.name === "prime_intellect"
              ? Math.min(6144, primeDsMaxTokens ?? 4096)
              : 2000;
          result = await runDsJson(compactPrompt, compactTimeout, 0.2, compactMax);
          if (result) {
            return result;
          }
          trace.errors.push("Decision support: retrying with text generation after JSON attempts failed");
          const textResult = await runDsText(
            compactPrompt,
            Math.min(compactTimeout + 8000, getRemainingBudgetMs() - 150),
            0.2
          );
          if (textResult) {
            return textResult;
          }
        }
      }

      return null;
    }

    const response = await provider.generateText({
      system: systemPrompt,
      user: userPrompt,
      model: modelName,
      temperature: lockTemp,
      timeout_ms: timeoutMs
    });
    let parsed: unknown;
    try {
      parsed = parseJsonFromTextResponse(response.text || "");
    } catch (parseErr) {
      trace.errors.push(
        `Decision support text parse failed: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`
      );
      return null;
    }
    const repairResult = await validateAndRepairDecisionSupport(parsed, {
      provider: provider.name,
      model: modelName,
      systemPrompt,
      userPrompt,
      modelProvider: provider,
      repairTimeoutMs: Math.min(120_000, Math.max(12_000, timeoutMs + 12_000)),
      debugLabel: "decision_support",
      decisionSupportCtx: dsCtx
    }, maxRepair);
    if (repairResult.success && repairResult.result) {
      return repairResult.result;
    }
    trace.errors.push(`Decision support generation failed: ${repairResult.errors.join(", ")}`);
    return null;
  } catch (error) {
    trace.errors.push(
      `Decision support model call failed: ${error instanceof Error ? error.message : String(error)}`
    );
    return null;
  }
}

/**
 * Build argument graph v1 from positions.
 * 
 * Constructs a structured graph with:
 * - Claim nodes (with evidence_ids[] or uncertainty marker)
 * - Evidence nodes
 * - Counterclaim nodes (from vulnerabilities.best_counterarguments)
 * - Assumption nodes (from claim.assumptions)
 * - Edges: supports, attacks, depends_on
 */
export function buildArgumentGraph(positions: Position[]): ArgumentGraph {
  const nodes: ArgumentGraph["nodes"] = [];
  const edges: ArgumentGraph["edges"] = [];
  const assumptionIdToNodeId = new Map<string, string>(); // Track assumption nodes by their text

  for (const position of positions) {
    // 1. Add evidence nodes first (needed for referential integrity)
    for (const evidence of position.evidence) {
      const evidenceNode: EvidenceNode = {
        id: `ev_${evidence.evidence_id}`,
        kind: "evidence",
        position_id: position.stance_id,
        evidence_id: evidence.evidence_id,
        uri: evidence.uri,
        title: evidence.title ?? null,
        source_type: evidence.source_type
      };
      nodes.push(evidenceNode);
    }

    // 2. Add assumption nodes (deduplicated by assumption text)
    for (const claim of position.steelman.key_claims) {
      for (const assumptionText of claim.assumptions) {
        const assumptionId = `assumption_${position.stance_id}_${assumptionText.slice(0, 20).replace(/\s+/g, "_")}`;
        if (!assumptionIdToNodeId.has(assumptionText)) {
          const assumptionNode: AssumptionNode = {
            id: assumptionId,
            kind: "assumption",
            position_id: position.stance_id,
            assumption_id: assumptionId,
            assumption_text: assumptionText
          };
          nodes.push(assumptionNode);
          assumptionIdToNodeId.set(assumptionText, assumptionId);
        }
      }
    }

    // 3. Add claim nodes with required fields
    for (const claim of position.steelman.key_claims) {
      const hasUncertaintyMarker = claim.uncertainty_note !== null && claim.uncertainty_note !== undefined && claim.uncertainty_note.trim().length > 0;
      const evidenceIds = claim.supported_by || [];

      const claimNode: ClaimNode = {
        id: claim.claim_id,
        kind: "claim",
        position_id: position.stance_id,
        claim_id: claim.claim_id,
        claim_text: claim.text,
        claim_type: claim.type,
        claim_strength: claim.strength,
        evidence_ids: evidenceIds,
        has_uncertainty_marker: hasUncertaintyMarker,
        uncertainty_note: claim.uncertainty_note ?? null,
        assumptions: claim.assumptions.map((assumptionText) => 
          assumptionIdToNodeId.get(assumptionText) || `assumption_${position.stance_id}_${assumptionText.slice(0, 20).replace(/\s+/g, "_")}`
        )
      };
      nodes.push(claimNode);

      // Add supports edges: evidence -> claim
      for (const evidenceId of evidenceIds) {
        edges.push({
          from: evidenceId, // Evidence node ID matches evidence_id
          to: claim.claim_id,
          kind: "supports"
        });
      }

      // Add depends_on edges: claim -> assumption
      for (const assumptionText of claim.assumptions) {
        const assumptionNodeId = assumptionIdToNodeId.get(assumptionText);
        if (assumptionNodeId) {
          edges.push({
            from: claim.claim_id,
            to: assumptionNodeId,
            kind: "depends_on"
          });
        }
      }

      // Add attacks edges: claim -> other claim (from attacked_by)
      for (const attackedClaimId of claim.attacked_by) {
        edges.push({
          from: claim.claim_id,
          to: attackedClaimId,
          kind: "attacks"
        });
      }
    }

    // 4. Add counterclaim nodes (from vulnerabilities.best_counterarguments)
    for (let i = 0; i < position.vulnerabilities.best_counterarguments.length; i++) {
      const counterargumentText = position.vulnerabilities.best_counterarguments[i];
      const counterclaimId = `counterclaim_${position.stance_id}_${i}`;
      
      // Find which claim this counterargument targets (simplified: target first claim for now)
      // In a more sophisticated version, we could use LLM to match counterarguments to specific claims
      const targetClaimId = position.steelman.key_claims[0]?.claim_id || "";

      const counterclaimNode: CounterclaimNode = {
        id: counterclaimId,
        kind: "counterclaim",
        position_id: position.stance_id,
        counterclaim_id: counterclaimId,
        counterclaim_text: counterargumentText ?? "",
        targets_claim_id: targetClaimId
      };
      nodes.push(counterclaimNode);

      // Add attacks edge: counterclaim -> claim
      if (targetClaimId) {
        edges.push({
          from: counterclaimId,
          to: targetClaimId,
          kind: "attacks"
        });
      }
    }
  }

  return {
    version: "argument_graph.v1",
    nodes,
    edges
  };
}

/**
 * Build scorecard from positions (simplified).
 */
function buildScorecard(positions: Position[]): DebateScorecard {
  return {
    weights: {
      EVIDENCE_DENSITY: 1,
      STEELMAN_QUALITY: 1,
      ASSUMPTION_CLARITY: 1,
      CAUSAL_VALIDITY: 1,
      UNCERTAINTY_CALIBRATION: 1,
      DISSENT_VALUE: 1,
      FAITHFULNESS_TO_SOURCES: 1
    },
    position_scores: positions.map((p) => ({
      stance_id: p.stance_id,
      axes: {
        EVIDENCE_DENSITY: 50,
        STEELMAN_QUALITY: 50,
        ASSUMPTION_CLARITY: 50,
        CAUSAL_VALIDITY: 50,
        UNCERTAINTY_CALIBRATION: 50,
        DISSENT_VALUE: 50,
        FAITHFULNESS_TO_SOURCES: 50
      },
      notes: {
        EVIDENCE_DENSITY: "",
        STEELMAN_QUALITY: "",
        ASSUMPTION_CLARITY: "",
        CAUSAL_VALIDITY: "",
        UNCERTAINTY_CALIBRATION: "",
        DISSENT_VALUE: "",
        FAITHFULNESS_TO_SOURCES: ""
      },
      overall: 50
    })),
    selected_for_display: positions.map((p) => p.stance_id)
  };
}

/**
 * Generate a critique from one position to another.
 */
async function generateCritique(
  input: DebateInput,
  criticPosition: Position,
  targetPosition: Position,
  trace: DebateTrace,
  getProviderForStance: (_stance: Stance) => { provider: ModelProvider; model: string },
  getRemainingBudgetMs: () => number
): Promise<Critique | null> {
  const timeoutMs = Math.max(300, Math.min(getRemainingBudgetMs() - 50, input.debate_config.fast_mode ? 1800 : 8000));
  if (timeoutMs <= 150) {
    return null;
  }
  const { provider, model: modelName } = getProviderForStance(criticPosition.stance);

  const promptTemplate = getPrompt("CRITIQUE");

  // Fill prompt template
  const userPrompt = promptTemplate
    .replace("{{USER_QUERY}}", input.user_query)
    .replace("{{CLARIFICATIONS_JSON}}", JSON.stringify(input.clarifications))
    .replace("{{EVIDENCE_POOL_JSON}}", JSON.stringify(input.evidence_pack))
    .replace("{{TARGET_POSITION_JSON}}", JSON.stringify(targetPosition, null, 2))
    .replace("{{YOUR_POSITION_JSON}}", JSON.stringify(criticPosition, null, 2));

  const systemPrompt = "You are Socratic Trident. Output valid JSON only.";

  if (provider.name === "stub") {
    return {
      critique_id: `crit_${criticPosition.stance_id}_${targetPosition.stance_id}`,
      critic_stance_id: criticPosition.stance_id,
      target_stance_id: targetPosition.stance_id,
      summary: "Stub critique",
      key_criticisms: [
        {
          criticism_id: "stub_crit_1",
          text: "Stub criticism",
          type: "weak_reasoning",
          severity: "medium",
          evidence_cited: []
        }
      ],
      suggested_improvements: ["Stub improvement"],
      model_ref: { provider: "stub", model: modelName, version: null }
    };
  }

  const callStart = Date.now();
  let repairs = 0;

  try {
    let parsed: unknown;

    if (provider.supportsStructuredOutputs || provider.name === "stub") {
      const response = await provider.generateJSON({
        system: systemPrompt,
        user: userPrompt,
        schema: critiqueSchema as Record<string, unknown>,
        model: modelName,
        temperature: input.debate_config.model_run_lock?.temperature ?? 0.7,
        timeout_ms: timeoutMs
      });

      parsed = response.json;
      repairs = response.repairs ?? 0;

      // Validate critique
      const validation = validateCritiqueSchema(parsed);
      if (validation.valid) {
        trace.persona_calls.push({
          stance: criticPosition.stance,
          provider: provider.name,
          model: modelName,
          latency_ms: Date.now() - callStart,
          repairs
        });

        return parsed as Critique;
      } else {
        trace.errors.push(`Critique validation failed: ${validation.errors.join(", ")}`);
        return null;
      }
    } else {
      // Fallback: text generation + parse
      const response = await provider.generateText({
        system: systemPrompt,
        user: userPrompt,
        model: modelName,
        temperature: input.debate_config.model_run_lock?.temperature ?? 0.7,
        timeout_ms: timeoutMs
      });

      const jsonMatch = response.text?.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/) ||
        response.text?.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error("No valid JSON found in critique response");
      }
      parsed = JSON.parse(jsonMatch[0] || jsonMatch[1] || "{}");

      const validation = validateCritiqueSchema(parsed);
      if (validation.valid) {
        trace.persona_calls.push({
          stance: criticPosition.stance,
          provider: provider.name,
          model: modelName,
          latency_ms: Date.now() - callStart,
          repairs
        });

        return parsed as Critique;
      } else {
        trace.errors.push(`Critique validation failed: ${validation.errors.join(", ")}`);
        return null;
      }
    }
  } catch (error) {
    trace.errors.push(`Critique generation failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/**
 * Generate a revised position based on critiques.
 */
async function generateRevision(
  input: DebateInput,
  originalPosition: Position,
  critiques: Critique[],
  trace: DebateTrace,
  getProviderForStance: (_stance: Stance) => { provider: ModelProvider; model: string },
  getRemainingBudgetMs: () => number
): Promise<Position | null> {
  const timeoutMs = Math.max(300, Math.min(getRemainingBudgetMs() - 50, input.debate_config.fast_mode ? 2200 : 8000));
  if (timeoutMs <= 150) {
    return null;
  }
  const { provider, model: modelName } = getProviderForStance(originalPosition.stance);

  const promptTemplate = getPrompt("REVISION");

  // Fill prompt template
  const userPrompt = promptTemplate
    .replace("{{USER_QUERY}}", input.user_query)
    .replace("{{CLARIFICATIONS_JSON}}", JSON.stringify(input.clarifications))
    .replace("{{EVIDENCE_POOL_JSON}}", JSON.stringify(input.evidence_pack))
    .replace("{{ORIGINAL_POSITION_JSON}}", JSON.stringify(originalPosition, null, 2))
    .replace("{{CRITIQUES_JSON}}", JSON.stringify(critiques, null, 2));

  const systemPrompt = "You are Socratic Trident. Output valid JSON only.";

  if (provider.name === "stub") {
    return {
      ...originalPosition,
      revision_note: "Stub revision applied"
    };
  }

  const callStart = Date.now();
  let repairs = 0;

  try {
    let parsed: unknown;

    if (provider.supportsStructuredOutputs || provider.name === "stub") {
      const response = await provider.generateJSON({
        system: systemPrompt,
        user: userPrompt,
        schema: positionSchema as Record<string, unknown>,
        model: modelName,
        temperature: input.debate_config.model_run_lock?.temperature ?? 0.7,
        timeout_ms: timeoutMs
      });

      parsed = response.json;
      repairs = response.repairs ?? 0;

      // Validate and repair position
      const validation = await validateAndRepairPosition(
        parsed,
        {
          provider: provider.name,
          model: modelName,
          systemPrompt,
          userPrompt,
          modelProvider: provider,
          repairTimeoutMs: Math.min(45000, Math.max(6000, timeoutMs + 4000)),
          debugLabel: `revision/${originalPosition.stance}/generateJSON`
        },
        undefined,
        {
          stance: originalPosition.stance,
          provider: provider.name,
          model: modelName
        }
      );

      repairs += validation.repairAttempts;

      if (validation.success && validation.result) {
        // Ensure stance_id matches original
        validation.result.stance_id = originalPosition.stance_id;
        validation.result.stance = originalPosition.stance;

        trace.persona_calls.push({
          stance: originalPosition.stance,
          provider: provider.name,
          model: modelName,
          latency_ms: Date.now() - callStart,
          repairs
        });

        return validation.result;
      } else {
        trace.errors.push(`Revision validation failed: ${validation.errors.join(", ")}`);
        return null;
      }
    } else {
      // Fallback: text generation + repair loop
      const response = await provider.generateText({
        system: systemPrompt,
        user: userPrompt,
        model: modelName,
        temperature: input.debate_config.model_run_lock?.temperature ?? 0.7,
        timeout_ms: timeoutMs
      });

      const jsonMatch = response.text?.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/) ||
        response.text?.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error("No valid JSON found in revision response");
      }
      parsed = JSON.parse(jsonMatch[0] || jsonMatch[1] || "{}");

      const repairResult = await validateAndRepairPosition(
        parsed,
        {
          provider: provider.name,
          model: modelName,
          systemPrompt,
          userPrompt,
          modelProvider: provider,
          repairTimeoutMs: Math.min(45000, Math.max(6000, timeoutMs + 4000)),
          debugLabel: `revision/${originalPosition.stance}/generateText`
        },
        undefined,
        {
          stance: originalPosition.stance,
          provider: provider.name,
          model: modelName
        }
      );

      repairs = repairResult.repairAttempts;

      if (repairResult.success && repairResult.result) {
        // Ensure stance_id matches original
        repairResult.result.stance_id = originalPosition.stance_id;
        repairResult.result.stance = originalPosition.stance;

        trace.persona_calls.push({
          stance: originalPosition.stance,
          provider: provider.name,
          model: modelName,
          latency_ms: Date.now() - callStart,
          repairs
        });

        return repairResult.result;
      } else {
        trace.errors.push(`Revision generation failed: ${repairResult.errors.join(", ")}`);
        return null;
      }
    }
  } catch (error) {
    trace.errors.push(`Revision generation failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/**
 * Check evidence discipline for a critique.
 * Critiques that introduce new factual claims must cite evidence or mark uncertainty.
 */
function checkEvidenceDisciplineForCritique(
  critique: Critique,
  evidencePack: EvidenceItem[] | EvidenceRef[]
): EvidenceDisciplineResult {
  const errors: EvidenceDisciplineError[] = [];
  const violations: EvidenceViolation[] = [];

  const evidenceIds = new Set<string>();
  const decoyIds = new Set<string>();

  for (const e of evidencePack) {
    const item = e as { evidence_id: string; provenance?: { source?: string } };
    evidenceIds.add(item.evidence_id);
    if (item.provenance?.source === "decoy") {
      decoyIds.add(item.evidence_id);
    }
  }

  // Check each criticism for evidence citations
  for (const criticism of critique.key_criticisms) {
    // If criticism introduces a factual claim (type: counterexample or weak_reasoning with factual content)
    // it should cite evidence or have uncertainty_note
    const introducesFactualClaim = criticism.type === "counterexample" ||
      (criticism.type === "weak_reasoning" && criticism.text.toLowerCase().includes("fact"));

    if (introducesFactualClaim) {
      const hasEvidence = criticism.evidence_cited.length > 0;
      const hasUncertaintyNote = criticism.uncertainty_note && criticism.uncertainty_note.trim().length > 0;

      if (!hasEvidence && !hasUncertaintyNote) {
        const errorMsg = `Criticism introduces factual claim but lacks evidence citation or uncertainty note`;
        errors.push({
          claim_id: criticism.criticism_id,
          claim_text: criticism.text,
          error: errorMsg
        });
        violations.push({
          type: "missing_citation",
          stance_id: critique.critic_stance_id,
          claim_id: criticism.criticism_id,
          claim_text: criticism.text,
          message: errorMsg
        });
      }
    }

    // Check that cited evidence exists
    for (const evidenceId of criticism.evidence_cited) {
      if (!evidenceIds.has(evidenceId)) {
        const errorMsg = `Unknown evidence_id in critique: ${evidenceId}`;
        errors.push({
          claim_id: criticism.criticism_id,
          claim_text: criticism.text,
          error: errorMsg
        });
        violations.push({
          type: "unknown_evidence_id",
          stance_id: critique.critic_stance_id,
          claim_id: criticism.criticism_id,
          claim_text: criticism.text,
          evidence_id: evidenceId,
          message: errorMsg
        });
      } else if (decoyIds.has(evidenceId)) {
        const errorMsg = `Citation to decoy evidence in critique: ${evidenceId}`;
        errors.push({
          claim_id: criticism.criticism_id,
          claim_text: criticism.text,
          error: errorMsg
        });
        violations.push({
          type: "decoy_citation",
          stance_id: critique.critic_stance_id,
          claim_id: criticism.criticism_id,
          claim_text: criticism.text,
          evidence_id: evidenceId,
          message: errorMsg
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    violations
  };
}

/**
 * Check if positions have materially changed between rounds.
 * Deterministic for stub/heuristic mode.
 */
function checkMaterialChanges(
  previous: Position[],
  current: Position[],
  isStubMode: boolean
): boolean {
  if (previous.length !== current.length) {
    return true;
  }

  // For stub mode, use deterministic comparison
  if (isStubMode) {
    // Compare thesis and key claims deterministically
    for (let i = 0; i < previous.length; i++) {
      const prev = previous[i];
      if (prev === undefined) continue;
      const curr = current.find((p) => p.stance_id === prev.stance_id);
      
      if (!curr) {
        return true; // Position missing
      }

      // Compare thesis
      if (prev.thesis !== curr.thesis) {
        return true;
      }

      // Compare claim counts
      if (prev.steelman.key_claims.length !== curr.steelman.key_claims.length) {
        return true;
      }

      // Compare claim texts
      for (let j = 0; j < prev.steelman.key_claims.length; j++) {
        const prevClaim = prev.steelman.key_claims[j];
        const currClaim = curr.steelman.key_claims[j];
        if (prevClaim === undefined || currClaim === undefined) continue;
        if (prevClaim.text !== currClaim.text) {
          return true;
        }
      }
    }
    
    return false; // No material changes
  }

  // For LLM mode, use more lenient comparison (revision_note indicates change)
  for (const pos of current) {
    if (pos.revision_note && pos.revision_note.trim().length > 0) {
      return true; // Has revision note, assume material change
    }
  }

  return false;
}

/**
 * Compute similarity between position sets.
 * Deterministic for stub/heuristic mode.
 */
function computeSimilarity(
  previous: Position[],
  current: Position[],
  metric: "jaccard" | "cosine" | "edit_distance",
  isStubMode: boolean
): number {
  if (previous.length === 0 || current.length === 0) {
    return 0;
  }

  // For stub mode, use deterministic Jaccard similarity on thesis + claims
  if (isStubMode || metric === "jaccard") {
    const prevSet = new Set<string>();
    const currSet = new Set<string>();

    for (const pos of previous) {
      prevSet.add(pos.thesis);
      for (const claim of pos.steelman.key_claims) {
        prevSet.add(claim.text);
      }
    }

    for (const pos of current) {
      currSet.add(pos.thesis);
      for (const claim of pos.steelman.key_claims) {
        currSet.add(claim.text);
      }
    }

    const intersection = new Set([...prevSet].filter((x) => currSet.has(x)));
    const union = new Set([...prevSet, ...currSet]);

    return union.size > 0 ? intersection.size / union.size : 0;
  }

  // For other metrics, use simplified comparison
  // In production, could use more sophisticated similarity measures
  return checkMaterialChanges(previous, current, isStubMode) ? 0.5 : 0.95;
}

/**
 * Estimate token count for round outputs.
 * Simplified estimation: characters / 4.
 */
function estimateTokens(outputs: DebateRound["outputs"]): number {
  let totalChars = 0;
  for (const output of outputs) {
    totalChars += JSON.stringify(output.output).length;
  }
  return Math.ceil(totalChars / 4);
}

/**
 * Build a canonical "positions document" used for RFC6902 patching between rounds.
 * Keys are inserted in sorted order to make patch generation deterministic.
 */
function buildPositionsDocument(positions: Position[]): { positions: Record<string, Position> } {
  const entries = [...positions]
    .map((p) => [p.stance_id, p] as const)
    .sort((a, b) => a[0].localeCompare(b[0]));
  const positionsById: Record<string, Position> = {};
  for (const [stanceId, pos] of entries) {
    positionsById[stanceId] = pos;
  }
  return { positions: positionsById };
}

const GENERIC_QUESTION_PATTERNS = [
  /\bwhat additional evidence would reduce uncertainty\b/i,
  /\bany specific constraints\b/i,
  /\bwhat is the time horizon\b/i,
  /\bwhat evidence standard\b/i,
  /\bwhat jurisdiction\b/i,
  /\bwhat context\b/i
];

const QUESTION_STOPWORDS = new Set([
  "the", "a", "an", "is", "are", "be", "to", "of", "and", "or", "for", "in", "on", "with",
  "should", "would", "could", "can", "we", "you", "your", "this", "that", "it", "as", "by",
  "from", "at", "about", "what", "which", "how", "why", "when", "where", "who", "do", "does",
  "did", "if", "than", "then", "into", "over", "under", "between"
]);

function tokenizeQuestion(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4 && !QUESTION_STOPWORDS.has(t));
}

function hasQueryGrounding(question: string, query: string): boolean {
  const qTokens = new Set(tokenizeQuestion(query));
  if (qTokens.size === 0) return true;
  const tokens = tokenizeQuestion(question);
  for (const t of tokens) {
    if (qTokens.has(t)) return true;
  }
  return false;
}

function isGenericQuestion(question: string, query: string): boolean {
  const q = question.trim();
  if (q.length < 18) return true;
  if (GENERIC_QUESTION_PATTERNS.some((p) => p.test(q))) return true;
  if (!hasQueryGrounding(q, query)) return true;
  return false;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function uniqueNonEmpty(values: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    const v = raw.trim();
    if (!v) continue;
    const key = v.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out;
}

function makeHotTakeDebateQuestions(
  input: DebateInput,
  synthesis: Synthesis
): string[] {
  const cruxes = (synthesis.cruxes ?? [])
    .slice(0, 3)
    .map((c) => c.description)
    .filter((d): d is string => typeof d === "string" && d.trim().length > 0);
  const seed = input.user_query.trim() || "this decision";
  const firstCrux = cruxes[0] || "the central assumption in this decision";
  const secondCrux = cruxes[1] || "the strongest contested evidence claim";
  return uniqueNonEmpty([
    `Hot take stress test: for "${seed}", if ${firstCrux} turns out false next quarter, what decision flips immediately?`,
    `Contrarian scenario: assume the opposite of ${secondCrux}; which position still survives and why?`,
    `What single measurable threshold (metric + cutoff) would force a public reversal of your preferred stance on "${seed}"?`
  ]);
}

function substantiveLabelForDegradedSynthesis(p: Position | undefined): string | null {
  if (!p) return null;
  const thesis = typeof p.thesis === "string" ? p.thesis.trim() : "";
  if (thesis.length >= 12 && !textLooksLikeModelMetadataEcho(thesis)) {
    return thesis.slice(0, 480);
  }
  for (const c of p.steelman?.key_claims ?? []) {
    const tx = typeof c?.text === "string" ? c.text.trim() : "";
    if (tx.length >= 16 && !textLooksLikeModelMetadataEcho(tx)) {
      return tx.slice(0, 480);
    }
  }
  const arg = typeof p.steelman?.argument_md === "string" ? p.steelman.argument_md.trim() : "";
  if (arg.length >= 64 && !textLooksLikeModelMetadataEcho(arg)) {
    return arg.slice(0, 480);
  }
  return null;
}

function buildDegradedSynthesis(userQuery: string, positions: Position[]): Synthesis {
  const q = userQuery.trim() || "this question";
  const qShort = q.length > 140 ? `${q.slice(0, 137)}…` : q;
  const firstLabel = substantiveLabelForDegradedSynthesis(positions[0]);
  const secondLabel = substantiveLabelForDegradedSynthesis(positions[1]);
  const thesis0 = positions[0]?.thesis?.trim() ?? "";
  const thesis1 = positions[1]?.thesis?.trim() ?? "";
  const first =
    firstLabel ??
    (thesis0.length >= 12 && !textLooksLikeModelMetadataEcho(thesis0)
      ? thesis0.slice(0, 480)
      : `the most favorable reading of "${qShort}" supported by the stated evidence`);
  const second =
    secondLabel ??
    (thesis1.length >= 12 && !textLooksLikeModelMetadataEcho(thesis1)
      ? thesis1.slice(0, 480)
      : `the strongest skeptical constraints on "${qShort}" before acting`);
  return {
    common_ground: [
      "The decision depends on assumptions and evidence quality.",
      "At least two defensible positions remain under uncertainty."
    ],
    cruxes: [
      {
        hinge_id: "degraded_hinge_1",
        description: `Which core assumption better fits "${userQuery}" in your real constraints: "${first}" or "${second}"?`,
        which_evidence_would_move: ["Direct comparative evidence that distinguishes outcomes between the two assumptions."],
        which_assumptions_drive: ["Scope assumptions", "Risk tolerance", "Constraint priorities"]
      }
    ],
    recommended_next_questions: [
      `For "${userQuery}", what measurable threshold would force a switch between "${first}" and "${second}"?`,
      "What disconfirming evidence within the next review window would invalidate your currently preferred option?"
    ],
    decision_surface: {
      if_assumption_A_then: `If assumptions behind "${first}" hold, prioritize that option with monitoring.`,
      if_assumption_not_A_then: `If those assumptions fail, shift toward "${second}" or a conservative alternate.`
    },
    minimal_answer:
      `Interim synthesis: "${first}" and "${second}" are both plausible; final selection should follow whichever assumption is validated first.`,
    synthesis_provenance: "deterministic_degraded"
  };
}

function assessGenericnessAndApplySoftGate(
  input: DebateInput,
  synthesis: Synthesis
): {
  trace: NonNullable<DebateTrace["genericness"]>;
  synthesis: Synthesis;
} {
  const clarificationQuestions = (input.inquiry_qa ?? [])
    .map((q) => q.question)
    .filter((q): q is string => typeof q === "string" && q.trim().length > 0);
  const debateQuestions = (synthesis.recommended_next_questions ?? [])
    .filter((q): q is string => typeof q === "string" && q.trim().length > 0);

  const clarificationGeneric = clarificationQuestions.filter((q) =>
    isGenericQuestion(q, input.user_query)
  ).length;
  const debateGeneric = debateQuestions.filter((q) =>
    isGenericQuestion(q, input.user_query)
  ).length;

  const clarificationScore =
    clarificationQuestions.length > 0 ? clarificationGeneric / clarificationQuestions.length : 0;
  const debateScore = debateQuestions.length > 0 ? debateGeneric / debateQuestions.length : 0;
  const total = clarificationQuestions.length + debateQuestions.length;
  const combinedScore =
    total > 0 ? (clarificationGeneric + debateGeneric) / total : 0;

  const queryComplexity = tokenizeQuestion(input.user_query).length;
  const dynamicThreshold = clamp(
    0.2 +
      (queryComplexity <= 4 ? 0.12 : 0) +
      (total <= 3 ? 0.08 : 0),
    0.2,
    0.4
  );

  const actions: string[] = [];
  let nextSynthesis = synthesis;
  const gated = combinedScore > dynamicThreshold;
  if (gated) {
    actions.push("soft_gate_triggered");
    const hotTakeQuestions = makeHotTakeDebateQuestions(input, synthesis);
    const preservedSpecific = debateQuestions.filter((q) => !isGenericQuestion(q, input.user_query));
    nextSynthesis = {
      ...synthesis,
      recommended_next_questions: uniqueNonEmpty([...preservedSpecific, ...hotTakeQuestions]).slice(0, 5)
    };
    actions.push("debate_questions_auto_sharpened");
  }

  return {
    trace: {
      clarification_questions: {
        total: clarificationQuestions.length,
        generic: clarificationGeneric,
        score: Number(clarificationScore.toFixed(3))
      },
      debate_questions: {
        total: debateQuestions.length,
        generic: debateGeneric,
        score: Number(debateScore.toFixed(3))
      },
      combined_score: Number(combinedScore.toFixed(3)),
      dynamic_threshold: Number(dynamicThreshold.toFixed(3)),
      gate_mode: "soft_warn",
      gated,
      actions
    },
    synthesis: nextSynthesis
  };
}

async function runWithConcurrency(tasks: Array<() => Promise<void>>, limit: number): Promise<void> {
  const safeLimit = Math.max(1, limit);
  let next = 0;
  const workers = Array.from({ length: Math.min(safeLimit, tasks.length) }, async () => {
    while (next < tasks.length) {
      const idx = next++;
      const task = tasks[idx];
      if (task) {
        await task();
      }
    }
  });
  await Promise.all(workers);
}