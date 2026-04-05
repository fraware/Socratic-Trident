/**
 * Prime Intellect provider with strict timeout and budget-aware retries.
 */

import type {
  GenerateJSONOptions,
  GenerateTextOptions,
  ModelProvider,
  ProviderResponse
} from "./types.js";
import { jsonrepair } from "jsonrepair";
import { DEFAULT_PRIME_INTELLECT_MODEL } from "./model-defaults.js";
import {
  notifyPrimeIntellectRequest,
  notifyPrimeIntellectRetryScheduled
} from "./provider-metrics.js";

interface PrimeMessage {
  role: "system" | "user";
  content: string;
}

/** OpenAI-compatible chat completion choice (content, parsed, or tool_calls). */
interface PrimeChatMessage {
  role?: string;
  content?: string | null | Array<{ type?: string; text?: string }>;
  /** Some gateways populate this for structured outputs instead of `content`. */
  parsed?: unknown;
  tool_calls?: Array<{ function?: { arguments?: string; name?: string } }>;
  refusal?: string | null;
  /**
   * OpenAI-style reasoning models (e.g. via OpenRouter) may emit long internal reasoning here while
   * leaving `content` null until truncation — we still parse JSON from this field when needed.
   */
  reasoning?: string | null;
}

interface PrimeChatChoice {
  message?: PrimeChatMessage;
  /** Legacy completions shape */
  text?: string;
  finish_reason?: string;
}

interface PrimeChatResponse {
  choices?: PrimeChatChoice[];
}

/**
 * Trim BOM, whitespace, and invisible formatting chars that some gateways leave in `content`
 * but that are not removed by `String.prototype.trim()`.
 */
function normalizeAssistantPayload(content: string): string {
  return content
    .replace(/^\uFEFF/, "")
    .replace(/^[\s\u200B-\u200D\u2060]+/, "")
    .replace(/[\s\u200B-\u200D\u2060]+$/, "")
    .trim();
}

function hasUsableJsonContent(c: string | undefined): c is string {
  return typeof c === "string" && normalizeAssistantPayload(c).length > 0;
}

/**
 * Extract a JSON string from the first choice (handles multiple provider shapes).
 */
function extractJsonStringFromChatResponse(raw: PrimeChatResponse): string | undefined {
  const choice = raw.choices?.[0];
  if (!choice) {
    return undefined;
  }

  if (typeof choice.text === "string" && choice.text.trim().length > 0) {
    return choice.text;
  }

  const msg = choice.message;
  if (!msg) {
    return undefined;
  }

  const direct = msg.content;
  if (typeof direct === "string" && direct.trim().length > 0) {
    return direct;
  }
  if (Array.isArray(direct)) {
    const merged = direct
      .map((part) => {
        if (!part || typeof part !== "object") {
          return "";
        }
        const o = part as Record<string, unknown>;
        if (typeof o.text === "string") {
          return o.text;
        }
        if (typeof o.content === "string") {
          return o.content;
        }
        return "";
      })
      .join("");
    if (merged.trim().length > 0) {
      return merged;
    }
  }

  if (typeof msg.parsed === "string" && msg.parsed.trim().length > 0) {
    return msg.parsed;
  }

  if (msg.parsed != null && typeof msg.parsed === "object") {
    try {
      return JSON.stringify(msg.parsed);
    } catch {
      return undefined;
    }
  }

  const toolCalls = msg.tool_calls;
  if (Array.isArray(toolCalls) && toolCalls.length > 0) {
    const rawArgs = toolCalls[0]?.function?.arguments;
    if (typeof rawArgs === "string" && rawArgs.trim().length > 0) {
      return rawArgs;
    }
  }

  const reasoning = msg.reasoning;
  if (typeof reasoning === "string" && hasUsableJsonContent(reasoning)) {
    return normalizeAssistantPayload(reasoning);
  }

  return undefined;
}

function messageContentToAssistantString(msg: PrimeChatMessage | undefined): string {
  let fromContent = "";
  if (msg?.content) {
    if (typeof msg.content === "string") {
      fromContent = msg.content;
    } else if (Array.isArray(msg.content)) {
      fromContent = msg.content.map((p) => (p && typeof p.text === "string" ? p.text : "")).join("");
    }
  }
  if (fromContent.trim().length > 0) {
    return fromContent;
  }
  const r = msg?.reasoning;
  return typeof r === "string" ? r : "";
}

function normalizeSchemaForPrime(schema: unknown): unknown {
  if (!schema || typeof schema !== "object") {
    return schema;
  }
  if (Array.isArray(schema)) {
    return schema.map((item) => normalizeSchemaForPrime(item));
  }
  const input = schema as Record<string, unknown>;
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    output[key] = normalizeSchemaForPrime(value);
  }
  if (output.type === "object" && output.additionalProperties === undefined) {
    output.additionalProperties = false;
  }
  return output;
}

function tryParseStrict(raw: string): unknown | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

/** Strict parse, then jsonrepair (only for extracted JSON-looking substrings — not whole assistant prose). */
function tryParseWithRepair(raw: string): unknown | null {
  const strict = tryParseStrict(raw);
  if (strict !== null) {
    return strict;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  try {
    return JSON.parse(jsonrepair(trimmed));
  } catch {
    return null;
  }
}

/** Remove common model wrappers so the first real `{`/`[` is easier to find. */
function stripCommonReasoningWrappers(s: string): string {
  let out = s;
  out = out.replace(/<\s*think\s*>[\s\S]*?<\/\s*think\s*>/gi, "");
  out = out.replace(/<thinking>[\s\S]*?<\/thinking>/gi, "");
  out = out.replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, "");
  return out.trim();
}

/**
 * Extract one balanced JSON object or array starting at `start` (must be `{` or `[`),
 * respecting string literals and escapes.
 */
function extractBalancedJsonSegment(s: string, start: number): string | null {
  const c0 = s[start];
  if (c0 !== "{" && c0 !== "[") {
    return null;
  }
  const stack: string[] = [];
  if (c0 === "{") {
    stack.push("}");
  } else {
    stack.push("]");
  }
  let inString = false;
  let escape = false;
  for (let i = start + 1; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (c === "\\") {
        escape = true;
      } else if (c === '"') {
        inString = false;
      }
      continue;
    }
    if (c === '"') {
      inString = true;
      continue;
    }
    if (c === "{") {
      stack.push("}");
    } else if (c === "[") {
      stack.push("]");
    } else if (c === "}" || c === "]") {
      const expected = stack.pop();
      if (expected !== c) {
        return null;
      }
      if (stack.length === 0) {
        return s.slice(start, i + 1);
      }
    }
  }
  return null;
}

/**
 * Try every `{` and `[` start position until a segment parses (handles prose before JSON).
 */
function tryParseByScanningBalanced(content: string): unknown | null {
  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (ch !== "{" && ch !== "[") {
      continue;
    }
    const segment = extractBalancedJsonSegment(content, i);
    if (!segment) {
      continue;
    }
    const parsed = tryParseWithRepair(segment);
    if (parsed !== null) {
      return parsed;
    }
  }
  return null;
}

export function getPrimeChoiceFinishReason(raw: unknown): string | undefined {
  const r = raw as PrimeChatResponse;
  const fr = r?.choices?.[0]?.finish_reason;
  return typeof fr === "string" ? fr : undefined;
}

/** Satisfies `exactOptionalPropertyTypes`: omit `finish_reason` when absent. */
function parseJsonFinishCtx(fr: string | undefined): { finish_reason?: string } | undefined {
  return typeof fr === "string" && fr.length > 0 ? { finish_reason: fr } : undefined;
}

function parseJsonFromModelContent(
  content: string,
  ctx?: { finish_reason?: string }
): unknown {
  const frSuffix =
    ctx?.finish_reason && ctx.finish_reason.length > 0
      ? ` finish_reason=${ctx.finish_reason}`
      : "";
  const trimmed = normalizeAssistantPayload(content);
  if (!trimmed) {
    // `normalizeAssistantPayload` strips zero-width / format chars; if that empties the string but the raw
    // payload still has characters, try scanners on a lightly cleaned copy (common with gateway noise).
    const rawLoose = content.replace(/^\uFEFF/, "").trim();
    if (rawLoose.length > 0) {
      const normalizedLoose = stripCommonReasoningWrappers(rawLoose);
      const scannedLoose = tryParseByScanningBalanced(normalizedLoose);
      if (scannedLoose !== null) {
        return scannedLoose;
      }
      if (/[\[{"]/.test(normalizedLoose)) {
        const wholeRepaired = tryParseWithRepair(normalizedLoose);
        if (wholeRepaired !== null) {
          return wholeRepaired;
        }
      }
    }
    const preview =
      content.length > 120 ? `${JSON.stringify(content.slice(0, 120))}…` : JSON.stringify(content);
    throw new Error(
      `Prime Intellect returned non-JSON content (empty after normalize; raw_len=${content.length}; preview=${preview})${frSuffix}`
    );
  }

  const normalized = stripCommonReasoningWrappers(trimmed);
  if (/^<\s*!DOCTYPE\b/i.test(normalized) || /^<\s*html\b/i.test(normalized)) {
    throw new Error(`Prime Intellect returned HTML instead of JSON${frSuffix}`);
  }

  const direct = tryParseStrict(normalized);
  if (direct !== null) {
    if (typeof direct === "string") {
      const inner = tryParseWithRepair(direct.trim());
      if (inner !== null) {
        return inner;
      }
    } else {
      return direct;
    }
  }

  const fenced = normalized.match(/```(?:json|JSON)?\s*([\s\S]*?)\s*```/);
  if (fenced?.[1]) {
    const fromFence = tryParseWithRepair(fenced[1]);
    if (fromFence !== null) {
      return fromFence;
    }
  }

  const scanned = tryParseByScanningBalanced(normalized);
  if (scanned !== null) {
    return scanned;
  }

  // Whole-string repair only when JSON-like; otherwise jsonrepair can quote plain prose into a JSON string
  // and skip legitimate json_object fallbacks upstream.
  if (/[\[{"]/.test(normalized)) {
    const wholeRepaired = tryParseWithRepair(normalized);
    if (wholeRepaired !== null) {
      return wholeRepaired;
    }
  }

  // Greedy object slice — same idea as debate-engine parseJsonFromTextResponse (prose prefix/suffix)
  const firstBrace = normalized.indexOf("{");
  const lastBrace = normalized.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const greedyObj = normalized.slice(firstBrace, lastBrace + 1);
    const fromGreedyObj = tryParseWithRepair(greedyObj);
    if (fromGreedyObj !== null) {
      return fromGreedyObj;
    }
  }

  const firstBracket = normalized.indexOf("[");
  const lastBracket = normalized.lastIndexOf("]");
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    const greedyArr = normalized.slice(firstBracket, lastBracket + 1);
    const fromGreedyArr = tryParseWithRepair(greedyArr);
    if (fromGreedyArr !== null) {
      return fromGreedyArr;
    }
  }

  const preview =
    normalized.length > 240 ? `${normalized.slice(0, 240)}…` : normalized;
  throw new Error(
    `Prime Intellect returned non-JSON content (could not parse; preview: ${JSON.stringify(preview)})${frSuffix}`
  );
}

/**
 * Parse assistant text from Prime/chat-completions into JSON (debate-engine text fallback).
 */
export function parsePrimeIntellectModelJson(
  content: string,
  ctx?: { finish_reason?: string }
): unknown {
  return parseJsonFromModelContent(content, ctx);
}

/** Errors where a json_object retry cannot help (avoid an extra network round-trip). */
function isNonRetryableModelContentError(error: unknown): boolean {
  return error instanceof Error && error.message.includes("HTML instead of JSON");
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 429 || status >= 500;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseOptionalPositiveInt(value: string | undefined): number | undefined {
  if (!value) {
    return undefined;
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    return undefined;
  }
  return Math.floor(n);
}

function usageIncludePayload(): Record<string, unknown> | undefined {
  const raw = process.env.PRIME_INTELLECT_INCLUDE_USAGE;
  if (raw && raw.toLowerCase() === "false") {
    return undefined;
  }
  return { usage: { include: true } };
}

function buildTimeoutSignal(timeoutMs: number, parent?: AbortSignal): AbortSignal {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error("timeout")), timeoutMs);
  const clear = () => clearTimeout(timer);
  ctrl.signal.addEventListener("abort", clear, { once: true });
  if (parent) {
    if (parent.aborted) {
      ctrl.abort(parent.reason);
    } else {
      parent.addEventListener("abort", () => ctrl.abort(parent.reason), { once: true });
    }
  }
  return ctrl.signal;
}

export class PrimeIntellectProvider implements ModelProvider {
  readonly name = "prime_intellect";
  /** Supports `generateJSON` via `json_schema` and/or `json_object` (OpenAI-compatible). */
  readonly supportsStructuredOutputs = true;

  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly defaultModel: string;
  private readonly defaultTimeoutMs: number;
  private readonly maxRetries: number;
  private readonly defaultMaxTokens: number | undefined;
  private readonly defaultJsonMaxTokens: number | undefined;
  private readonly defaultTemperature: number;
  private readonly teamId: string | undefined;

  constructor() {
    const apiKey = process.env.PRIME_INTELLECT_API_KEY;
    if (!apiKey) {
      throw new Error("PRIME_INTELLECT_API_KEY is required for prime_intellect provider");
    }
    this.apiKey = apiKey;
    this.baseUrl = process.env.PRIME_INTELLECT_BASE_URL || "https://api.pinference.ai/api/v1";
    this.defaultModel =
      process.env.PRIME_INTELLECT_MODEL ||
      process.env.MODEL_NAME ||
      DEFAULT_PRIME_INTELLECT_MODEL;
    const liveFastMode = process.env.TRIDENT_LIVE_FAST_MODE === "1" || process.env.TRIDENT_LIVE_FAST_MODE === "true";
    this.defaultTimeoutMs = Number(process.env.PRIME_INTELLECT_TIMEOUT_MS || "120000");
    this.maxRetries = Number(process.env.PRIME_INTELLECT_MAX_RETRIES || (liveFastMode ? "0" : "1"));
    this.defaultMaxTokens = parseOptionalPositiveInt(process.env.PRIME_INTELLECT_MAX_TOKENS);
    this.defaultJsonMaxTokens = parseOptionalPositiveInt(process.env.PRIME_INTELLECT_JSON_MAX_TOKENS);
    this.defaultTemperature = Number(process.env.PRIME_INTELLECT_TEMPERATURE || "0.2");
    this.teamId = process.env.PRIME_INTELLECT_TEAM_ID?.trim() || undefined;
  }

  async generateJSON(options: GenerateJSONOptions): Promise<ProviderResponse> {
    const startTime = Date.now();
    const jsonMaxTokens =
      options.max_tokens ??
      this.defaultJsonMaxTokens ??
      this.defaultMaxTokens;
    const usagePayload = usageIncludePayload();
    const budget = options.timeout_ms ?? this.defaultTimeoutMs;

    let effectiveJsonMaxTokens: number | undefined = jsonMaxTokens;
    const buildJsonObjectPayload = (): Record<string, unknown> => {
      const p: Record<string, unknown> = {
        model: options.model || this.defaultModel,
        messages: this.toMessages(options.system, options.user),
        response_format: { type: "json_object" },
        temperature: options.temperature ?? this.defaultTemperature
      };
      if (usagePayload) {
        Object.assign(p, usagePayload);
      }
      if (effectiveJsonMaxTokens !== undefined) {
        p.max_tokens = effectiveJsonMaxTokens;
      }
      return p;
    };

    if (options.json_object_only === true) {
      const truncationRetryEnabled =
        (process.env.PRIME_INTELLECT_TRUNCATION_RETRY ?? "true").toLowerCase() !== "false";
      const truncationExtra = Number(
        process.env.PRIME_INTELLECT_POSITION_TRUNCATION_RETRY_EXTRA_TOKENS || "8192"
      );
      const truncationMaxCap = Number(
        process.env.PRIME_INTELLECT_POSITION_TRUNCATION_RETRY_MAX_TOKENS || "65536"
      );
      const maxEmptyContentBumps = Number(
        process.env.PRIME_INTELLECT_EMPTY_CONTENT_MAX_BUMPS || "6"
      );

      let raw = await this.requestWithRetries(buildJsonObjectPayload(), budget, options.signal);
      let content = extractJsonStringFromChatResponse(raw);
      let fr = getPrimeChoiceFinishReason(raw);

      const throwEmptyOrRefusal = () => {
        const refusalFirst = raw.choices?.[0]?.message?.refusal;
        if (typeof refusalFirst === "string" && refusalFirst.trim()) {
          throw new Error(`Prime Intellect refusal: ${refusalFirst}`);
        }
        throw new Error(
          `Prime Intellect returned empty JSON content${fr ? ` (finish_reason=${fr})` : ""}`
        );
      };

      let emptyContentBumps = 0;
      while (!hasUsableJsonContent(content)) {
        const refusalFirst = raw.choices?.[0]?.message?.refusal;
        if (typeof refusalFirst === "string" && refusalFirst.trim()) {
          throw new Error(`Prime Intellect refusal: ${refusalFirst}`);
        }
        const canBumpEmpty =
          truncationRetryEnabled &&
          fr === "length" &&
          emptyContentBumps < maxEmptyContentBumps &&
          typeof effectiveJsonMaxTokens === "number" &&
          Number.isFinite(truncationExtra) &&
          truncationExtra > 0;
        if (!canBumpEmpty) {
          throwEmptyOrRefusal();
        }
        const priorMax = effectiveJsonMaxTokens as number;
        const bumped = Math.min(truncationMaxCap, priorMax + truncationExtra);
        if (bumped <= priorMax) {
          throwEmptyOrRefusal();
        }
        effectiveJsonMaxTokens = bumped;
        emptyContentBumps += 1;
        const elapsed = Date.now() - startTime;
        const remaining = Math.max(5000, budget - elapsed);
        raw = await this.requestWithRetries(buildJsonObjectPayload(), remaining, options.signal);
        content = extractJsonStringFromChatResponse(raw);
        fr = getPrimeChoiceFinishReason(raw);
      }

      const tryParseOnce = () => parseJsonFromModelContent(content!, parseJsonFinishCtx(fr));

      let parsed: unknown;
      try {
        parsed = tryParseOnce();
      } catch (firstParseErr) {
        const currentMax = effectiveJsonMaxTokens;
        const canBump =
          truncationRetryEnabled &&
          fr === "length" &&
          typeof currentMax === "number" &&
          Number.isFinite(truncationExtra) &&
          truncationExtra > 0;
        if (!canBump) {
          throw firstParseErr;
        }
        const priorMax = currentMax;
        const bumped = Math.min(truncationMaxCap, priorMax + truncationExtra);
        if (bumped <= priorMax) {
          throw firstParseErr;
        }
        effectiveJsonMaxTokens = bumped;
        const elapsed = Date.now() - startTime;
        const remaining = Math.max(5000, budget - elapsed);
        raw = await this.requestWithRetries(buildJsonObjectPayload(), remaining, options.signal);
        content = extractJsonStringFromChatResponse(raw);
        fr = getPrimeChoiceFinishReason(raw);
        if (!hasUsableJsonContent(content)) {
          throwEmptyOrRefusal();
        }
        parsed = parseJsonFromModelContent(content!, parseJsonFinishCtx(fr));
      }

      return {
        json: parsed,
        raw,
        latency_ms: Date.now() - startTime,
        provider: this.name,
        model: options.model || this.defaultModel,
        repairs: 0
      };
    }

    const schemaPayload: Record<string, unknown> = {
      model: options.model || this.defaultModel,
      messages: this.toMessages(options.system, options.user),
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "response",
          strict: false,
          schema: normalizeSchemaForPrime(options.schema)
        }
      },
      temperature: options.temperature ?? this.defaultTemperature
    };
    if (usagePayload) {
      Object.assign(schemaPayload, usagePayload);
    }
    if (jsonMaxTokens !== undefined) {
      schemaPayload.max_tokens = jsonMaxTokens;
    }

    let raw = await this.requestWithRetries(schemaPayload, budget, options.signal);
    let content = extractJsonStringFromChatResponse(raw);
    let usedJsonObjectFallback = false;

    const requestJsonObjectFallback = async () => {
      raw = await this.requestWithRetries(
        buildJsonObjectPayload(),
        Math.min(90000, Math.max(25000, Math.floor(budget * 0.55))),
        options.signal
      );
      content = extractJsonStringFromChatResponse(raw);
      usedJsonObjectFallback = true;
    };

    if (!hasUsableJsonContent(content)) {
      const refusalFirst = raw.choices?.[0]?.message?.refusal;
      if (typeof refusalFirst === "string" && refusalFirst.trim()) {
        throw new Error(`Prime Intellect refusal: ${refusalFirst}`);
      }
      // Many OpenAI-compatible proxies return empty `message.content` for json_schema but
      // populate `message.parsed`, or only work reliably with `json_object`.
      await requestJsonObjectFallback();
    }

    if (!hasUsableJsonContent(content)) {
      const refusalSecond = raw.choices?.[0]?.message?.refusal;
      if (typeof refusalSecond === "string" && refusalSecond.trim()) {
        throw new Error(`Prime Intellect refusal: ${refusalSecond}`);
      }
      const fr = raw.choices?.[0]?.finish_reason;
      throw new Error(
        `Prime Intellect returned empty JSON content${fr ? ` (finish_reason=${fr})` : ""}`
      );
    }

    const finishForParse = () => getPrimeChoiceFinishReason(raw);

    let parsed: unknown;
    try {
      parsed = parseJsonFromModelContent(content, parseJsonFinishCtx(finishForParse()));
    } catch (error) {
      // Some chat-completions responses ignore json_schema and return plain text;
      // give json_object one explicit recovery attempt before surfacing an error.
      if (isNonRetryableModelContentError(error)) {
        throw error;
      }
      if (!usedJsonObjectFallback) {
        await requestJsonObjectFallback();
        if (!hasUsableJsonContent(content)) {
          const refusalCatch = raw.choices?.[0]?.message?.refusal;
          if (typeof refusalCatch === "string" && refusalCatch.trim()) {
            throw new Error(`Prime Intellect refusal: ${refusalCatch}`);
          }
          const fr = raw.choices?.[0]?.finish_reason;
          throw new Error(
            `Prime Intellect returned empty JSON content${fr ? ` (finish_reason=${fr})` : ""}`
          );
        }
        parsed = parseJsonFromModelContent(content, parseJsonFinishCtx(finishForParse()));
      } else {
        throw error;
      }
    }

    return {
      json: parsed,
      raw,
      latency_ms: Date.now() - startTime,
      provider: this.name,
      model: options.model || this.defaultModel,
      repairs: 0
    };
  }

  async generateText(options: GenerateTextOptions): Promise<ProviderResponse> {
    const startTime = Date.now();
    const payload: Record<string, unknown> = {
      model: options.model || this.defaultModel,
      messages: this.toMessages(options.system, options.user),
      temperature: options.temperature ?? this.defaultTemperature
    };
    const usagePayload = usageIncludePayload();
    if (usagePayload) {
      Object.assign(payload, usagePayload);
    }
    const textMaxTokens = options.max_tokens ?? this.defaultMaxTokens;
    if (textMaxTokens !== undefined) {
      payload.max_tokens = textMaxTokens;
    }
    if (options.json_mode === true) {
      payload.response_format = { type: "json_object" };
    }
    let raw = await this.requestWithRetries(payload, options.timeout_ms, options.signal);
    let extracted = extractJsonStringFromChatResponse(raw);
    let text =
      extracted ?? messageContentToAssistantString(raw.choices?.[0]?.message) ?? "";
    let fr = getPrimeChoiceFinishReason(raw);

    const textTruncEnabled =
      (process.env.PRIME_INTELLECT_TEXT_TRUNCATION_RETRY ?? "true").toLowerCase() !== "false";
    const textTruncExtra = Number(process.env.PRIME_INTELLECT_TEXT_TRUNCATION_EXTRA_TOKENS || "8192");
    const textTruncCap = Number(process.env.PRIME_INTELLECT_TEXT_TRUNCATION_MAX_TOKENS || "65536");
    const textTruncMaxBumps = Number(process.env.PRIME_INTELLECT_TEXT_TRUNCATION_MAX_BUMPS || "4");
    let textBumps = 0;
    while (
      textTruncEnabled &&
      !text.trim() &&
      fr === "length" &&
      textBumps < textTruncMaxBumps &&
      typeof payload.max_tokens === "number" &&
      Number.isFinite(textTruncExtra) &&
      textTruncExtra > 0
    ) {
      const prior = payload.max_tokens as number;
      const next = Math.min(textTruncCap, prior + textTruncExtra);
      if (next <= prior) {
        break;
      }
      payload.max_tokens = next;
      textBumps += 1;
      raw = await this.requestWithRetries(payload, options.timeout_ms, options.signal);
      extracted = extractJsonStringFromChatResponse(raw);
      text = extracted ?? messageContentToAssistantString(raw.choices?.[0]?.message) ?? "";
      fr = getPrimeChoiceFinishReason(raw);
    }

    return {
      text,
      raw,
      latency_ms: Date.now() - startTime,
      provider: this.name,
      model: options.model || this.defaultModel,
      repairs: 0
    };
  }

  private toMessages(system: string, user: string): PrimeMessage[] {
    return [
      { role: "system", content: system },
      { role: "user", content: user }
    ];
  }

  private async requestWithRetries(
    payload: Record<string, unknown>,
    timeoutMs?: number,
    signal?: AbortSignal
  ): Promise<PrimeChatResponse> {
    const startedAt = Date.now();
    const budgetMs = Math.max(1, timeoutMs ?? this.defaultTimeoutMs);
    let attempt = 0;
    let lastError: unknown = new Error("Prime Intellect request failed");

    while (attempt <= this.maxRetries) {
      const elapsed = Date.now() - startedAt;
      const remaining = budgetMs - elapsed;
      if (remaining <= 120) {
        break;
      }
      try {
        // Do not split the budget evenly (that caps each attempt at ~1/(retries+1) of budget,
        // e.g. 25s when budget=50s — too low for slow OpenAI-class models on Prime).
        const perAttemptTimeout = Math.min(
          remaining,
          attempt === 0
            ? Math.max(30000, Math.floor(budgetMs * 0.88))
            : Math.max(2000, remaining - 150)
        );
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`
        };
        if (this.teamId) {
          headers["X-Prime-Team-ID"] = this.teamId;
        }
        const response = await fetch(`${this.baseUrl.replace(/\/$/, "")}/chat/completions`, {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
          signal: buildTimeoutSignal(perAttemptTimeout, signal)
        });
        if (!response.ok) {
          notifyPrimeIntellectRequest({ httpStatus: response.status, attempt });
          if (isRetryableStatus(response.status) && attempt < this.maxRetries && remaining > 300) {
            notifyPrimeIntellectRetryScheduled({ previousAttempt: attempt });
            attempt += 1;
            await wait(Math.min(120 * attempt, 250));
            continue;
          }
          const body = await response.text();
          throw new Error(`Prime Intellect HTTP ${response.status}: ${body}`);
        }
        notifyPrimeIntellectRequest({ httpStatus: response.status, attempt });
        return (await response.json()) as PrimeChatResponse;
      } catch (error) {
        lastError = error;
        if (!(error instanceof Error && error.message.startsWith("Prime Intellect HTTP "))) {
          const errMsg = error instanceof Error ? error.message : String(error);
          const isTimeout =
            errMsg === "timeout" ||
            errMsg.toLowerCase().includes("abort") ||
            errMsg.toLowerCase().includes("timed out");
          notifyPrimeIntellectRequest({
            httpStatus: 0,
            attempt,
            errorKind: isTimeout ? "timeout" : "network"
          });
        }
        // Non-retryable HTTP errors are thrown from the !response.ok branch; do not treat as transient.
        if (error instanceof Error && error.message.startsWith("Prime Intellect HTTP ")) {
          const statusMatch = /^Prime Intellect HTTP (\d+):/.exec(error.message);
          const status = statusMatch ? Number(statusMatch[1]) : 0;
          if (!isRetryableStatus(status)) {
            throw error;
          }
        }
        if (attempt >= this.maxRetries) {
          break;
        }
        const nowElapsed = Date.now() - startedAt;
        const nowRemaining = budgetMs - nowElapsed;
        if (nowRemaining <= 300) {
          break;
        }
        notifyPrimeIntellectRetryScheduled({ previousAttempt: attempt });
        attempt += 1;
        await wait(Math.min(120 * attempt, 250));
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }
}
