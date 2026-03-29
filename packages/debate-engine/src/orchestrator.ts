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
import { validateAndRepairPosition, validateAndRepairSynthesis } from "./repair.js";
import {
  checkEvidenceDisciplineForPositions,
  checkEvidenceDisciplineForArgumentGraph,
  type EvidenceViolation,
  type EvidenceDisciplineResult,
  type EvidenceDisciplineError
} from "./evidence-discipline.js";
import { positionSchema, synthesisSchema, critiqueSchema, validateCritiqueSchema } from "./validation.js";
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
  AssumptionNode
} from "./types.js";

export interface OrchestratorResult {
  success: boolean;
  output?: DebateOutput;
  error?: DebateError;
}

const DEFAULT_REPAIR_ATTEMPTS_CAP = 2;

function effectiveMaxRepairAttempts(remainingMs: number): number {
  if (remainingMs < 4000) {
    return 0;
  }
  if (remainingMs < 14000) {
    return 1;
  }
  return DEFAULT_REPAIR_ATTEMPTS_CAP;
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
  const base = {
    stage: input.stage,
    class: cls,
    message_key: messageKeyFromError(msg)
  } as const;
  const opt: {
    stance?: Stance;
    finish_reason?: string;
    http_status?: number;
    redacted_preview_len?: number;
  } = {};
  if (input.stance) opt.stance = input.stance;
  const fr = extractFinishReasonFromMessage(msg);
  if (fr) opt.finish_reason = fr;
  const hs = extractHttpStatusFromMessage(msg);
  if (typeof hs === "number") opt.http_status = hs;
  if (typeof input.redacted_preview_len === "number") opt.redacted_preview_len = input.redacted_preview_len;
  recordPositionFailure(trace, { ...base, ...opt });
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

  const textOptsBase = {
    system: `${systemPrompt} Respond with exactly one JSON object matching the user message; no markdown fences or commentary outside the JSON.`,
    user: userPrompt,
    model: modelName,
    temperature: 0.2,
    timeout_ms: textBudget,
    max_tokens: Number(process.env.PRIME_INTELLECT_POSITION_TEXT_MAX_TOKENS || "4096")
  };

  let response: Awaited<ReturnType<ModelProvider["generateText"]>>;
  try {
    try {
      response = await provider.generateText({ ...textOptsBase, json_mode: true });
    } catch (jsonModeErr) {
      const jm = jsonModeErr instanceof Error ? jsonModeErr.message : String(jsonModeErr);
      if (/Prime Intellect HTTP 400|response_format|json_object|invalid_request/i.test(jm)) {
        trace.errors.push(
          `Prime generateText json_mode rejected for ${stance} (${jm}); retrying without json_mode`
        );
        console.warn(`[DEBATE_ENGINE] Prime text fallback: json_mode failed, retrying plain: ${jm}`);
        response = await provider.generateText(textOptsBase);
      } else {
        throw jsonModeErr;
      }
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
    const emptyEvent: Parameters<typeof recordPositionFailure>[1] = {
      stance,
      stage: "position:primeTextFallback",
      class: "EMPTY_CONTENT",
      message_key: "empty text after generateText"
    };
    const frEmpty = getPrimeChoiceFinishReason(response.raw);
    if (frEmpty !== undefined) {
      emptyEvent.finish_reason = frEmpty;
    }
    recordPositionFailure(trace, emptyEvent);
    return null;
  }

  console.log(
    `[DEBATE_ENGINE] Prime text fallback body preview for ${stance}: ${oneLinePreview(rawText, debateEngineVerboseLogging() ? 400 : 220)}`
  );

  const textFinish = getPrimeChoiceFinishReason(response.raw);
  let parsed: unknown;
  try {
    parsed =
      textFinish === undefined
        ? parsePrimeIntellectModelJson(rawText)
        : parsePrimeIntellectModelJson(rawText, { finish_reason: textFinish });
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
      repairTimeoutMs: Math.min(60000, Math.max(8000, repairTimeoutMs)),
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
 * Inject schema-valid placeholder positions/synthesis when the model fails.
 *
 * - Default (unset / false / 0): never — fail the run or return errors so callers wait/retry with real models.
 * - ALLOW_MODEL_FALLBACK=true (or 1 / yes): allow degraded placeholders (pilot / resilience only).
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
      best_counterarguments: ["Fallback counterargument"],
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
  // Reserve a synthesis slice so earlier stages cannot starve final answer generation.
  const synthesisReserveMs = clamp(
    input.debate_config.fast_mode ? 3000 : Math.floor(totalBudgetMs * 0.2),
    input.debate_config.fast_mode ? 2000 : 8000,
    input.debate_config.fast_mode ? 6000 : 20000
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

    const stanceTasks = input.debate_config.personas.map((stance, stanceIndex) => async () => {
       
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
        const position = await generatePosition(
          input,
          stance,
          trace,
          getProviderForStance,
          getFairStanceGenerationBudgetMs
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
    try {
      const synthesisResult = await generateSynthesis(input, positions, trace, getProviderForStance, getRemainingBudgetMs);
      if (!synthesisResult) {
        trace.errors.push("Synthesis generation failed after retries; using degraded synthesis fallback.");
        if (!shouldUseLocalFallback()) {
          trace.timings_ms.total = Date.now() - startTime;
          return {
            success: false,
            error: {
              error: "Synthesis generation failed",
              details: [
                "No synthesis result from the model. Set ALLOW_MODEL_FALLBACK=true to allow degraded synthesis, or raise DEBATE_TIME_BUDGET_MS / fix provider errors."
              ]
            }
          };
        }
        console.warn(
          `[DEBATE_ENGINE] MODEL_FALLBACK buildDegradedSynthesis (synthesis returned null). ` +
            `Placeholders require ALLOW_MODEL_FALLBACK=true; otherwise the run fails.`
        );
        synthesis = buildDegradedSynthesis(input.user_query, positions);
      } else {
        synthesis = synthesisResult;
      }
    } catch (error) {
      trace.errors.push(
        `Synthesis generation error: ${error instanceof Error ? error.message : String(error)}; using degraded synthesis fallback.`
      );
      if (!shouldUseLocalFallback()) {
        trace.timings_ms.total = Date.now() - startTime;
        return {
          success: false,
          error: {
            error: "Synthesis generation failed",
            details: [
              error instanceof Error ? error.message : String(error),
              "Set ALLOW_MODEL_FALLBACK=true to allow degraded synthesis after errors."
            ],
            trace,
            trace_summary: summarizePositionFailures(trace)
          }
        };
      }
      console.warn(
        `[DEBATE_ENGINE] MODEL_FALLBACK buildDegradedSynthesis after synthesis threw. ` +
          `Placeholders require ALLOW_MODEL_FALLBACK=true; otherwise the run fails.`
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

    output.decision_support = buildDeterministicDecisionSupport({
      positions,
      synthesis,
      scorecard,
      tournament: tournamentResult,
      computedAt: new Date().toISOString()
    });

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
        text: `Expected upside for ${stanceTitle} under current evidence.`,
        score_0_100: upside
      },
      expected_downside: {
        text: `Primary downside if assumptions fail for ${stanceTitle}.`,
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
      safe_next_step: "Run a small reversible pilot and measure disconfirming signals.",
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

/**
 * Generate a position for a given stance.
 */
async function generatePosition(
  input: DebateInput,
  stance: Stance,
  trace: DebateTrace,
  getProviderForStance: (_stance: Stance) => { provider: ModelProvider; model: string },
  getRemainingBudgetMs: () => number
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

    const maxPerCallMs = input.debate_config.fast_mode
    ? 8000
    : provider.name === "prime_intellect"
      ? Number(process.env.PRIME_INTELLECT_POSITION_TIMEOUT_MS || "180000")
      : 50000;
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
      userPrompt = promptTemplate
        .replace("{{USER_QUERY}}", input.user_query)
        .replace("{{CLARIFICATIONS_JSON}}", JSON.stringify(compact.clarifications))
        .replace("{{EVIDENCE_POOL_JSON}}", JSON.stringify(compact.evidence));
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
                  process.env.PRIME_INTELLECT_POSITION_JSON_MAX_TOKENS || "4096"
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
          repairTimeoutMs: Math.min(60000, Math.max(8000, timeoutMs)),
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
          const fr = getPrimeChoiceFinishReason(response.raw);
          parsed =
            fr === undefined
              ? parsePrimeIntellectModelJson(textBody)
              : parsePrimeIntellectModelJson(textBody, { finish_reason: fr });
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
          repairTimeoutMs: Math.min(60000, Math.max(8000, timeoutMs + 5000)),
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
  // Align with position stage caps (~50s): synthesis often failed when capped at 28s and Prime's
  // default max_tokens (700) truncated multi-field JSON cruxes.
  const timeoutMs = Math.max(2000, Math.min(remainingMs - 150, input.debate_config.fast_mode ? 8000 : 52000));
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
  const primeSynthesisMaxTokens = 1800;

  const runSynthesisJson = async (
    prompt: string,
    callTimeoutMs: number,
    temperature: number,
    maxTokens?: number
  ): Promise<Synthesis | null> => {
    const response = await provider.generateJSON({
      system: systemPrompt,
      user: prompt,
      schema: synthesisSchema as Record<string, unknown>,
      model: modelName,
      temperature,
      ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
      timeout_ms: callTimeoutMs
    });

    const validation = await validateAndRepairSynthesis(response.json, {
      provider: provider.name,
      model: modelName,
      systemPrompt,
      userPrompt: prompt,
      modelProvider: provider,
      repairTimeoutMs: Math.min(70000, Math.max(10000, callTimeoutMs + 8000))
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
    } = {
      system: systemPrompt,
      user: prompt,
      model: modelName,
      temperature,
      timeout_ms: callTimeoutMs
    };
    if (provider.name === "prime_intellect") {
      textOpts.max_tokens = 1200;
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
      repairTimeoutMs: Math.min(70000, Math.max(10000, callTimeoutMs + 8000))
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
      const maxTok =
        provider.name === "prime_intellect" ? primeSynthesisMaxTokens : undefined;
      let result = await runSynthesisJson(userPrompt, timeoutMs, jsonTemperature, maxTok);
      if (result) {
        return result;
      }

      // Prime: compact prompt + extra time — upstream often truncates at default token limits or times out on long context.
      if (provider.name === "prime_intellect") {
        const extra = Math.min(20000, Math.max(8000, getRemainingBudgetMs() - 400));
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
          result = await runSynthesisJson(compactPrompt, compactTimeout, 0.2, 1400);
          if (result) {
            return result;
          }
          trace.errors.push("Synthesis: retrying with text generation after JSON attempts failed");
          const textResult = await runSynthesisText(compactPrompt, compactTimeout + 4000, 0.2);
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
    if (shouldUseLocalFallback()) {
      console.warn(
        `[DEBATE_ENGINE] MODEL_FALLBACK synthesis fallback used (upstream model error). ` +
          `Default is no degraded synthesis; set ALLOW_MODEL_FALLBACK=true only if you accept placeholders.`
      );
      return {
        common_ground: ["Fallback common ground due to synthesis model failure."],
        cruxes: [
          {
            hinge_id: "fallback_hinge_1",
            description: "Fallback synthesis hinge",
            which_evidence_would_move: [],
            which_assumptions_drive: []
          }
        ],
        recommended_next_questions: [
          `For "${input.user_query}", what specific evidence threshold would change your preferred option?`
        ],
        decision_surface: {
          if_assumption_A_then: "Proceed cautiously with assumption A.",
          if_assumption_not_A_then: "Prefer conservative alternative when A is not true."
        },
        minimal_answer: "Fallback synthesis was used due to upstream model failure."
      };
    }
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

function buildDegradedSynthesis(userQuery: string, positions: Position[]): Synthesis {
  const theses = positions
    .slice(0, 2)
    .map((p) => p.thesis?.trim())
    .filter((t): t is string => typeof t === "string" && t.length > 0);
  const first = theses[0] ?? "position one";
  const second = theses[1] ?? "position two";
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
      if_assumption_not_A_then: `If those assumptions fail, shift toward "${second}" or a conservative fallback.`
    },
    minimal_answer:
      `Interim synthesis: "${first}" and "${second}" are both plausible; final selection should follow whichever assumption is validated first.`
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