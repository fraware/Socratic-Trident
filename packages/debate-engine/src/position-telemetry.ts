/**
 * Structured telemetry for position generation (failure taxonomy for logs / metrics / API).
 */

import type { DebateTrace, PositionFailureClass, PositionFailureEvent, Stance } from "./types.js";

export type { PositionFailureClass, PositionFailureEvent };

/** Record a classified failure on the debate trace (caps list size). */
const MAX_POSITION_FAILURE_EVENTS = 32;

/** Compact, log-safe error fingerprint (no multi-line dumps). */
export function messageKeyFromError(msg: string, max = 200): string {
  const one = msg.replace(/\s+/g, " ").trim();
  return one.length <= max ? one : `${one.slice(0, max)}…`;
}

export function recordPositionFailure(
  trace: DebateTrace,
  event: Omit<PositionFailureEvent, "at"> & { at?: string }
): void {
  if (!trace.position_failures) {
    trace.position_failures = [];
  }
  const row: PositionFailureEvent = {
    ...event,
    at: event.at ?? new Date().toISOString()
  };
  trace.position_failures.push(row);
  if (trace.position_failures.length > MAX_POSITION_FAILURE_EVENTS) {
    trace.position_failures.shift();
  }
}

/** Best-effort classification from provider/orchestrator error text (English messages). */
export function classifyProviderErrorMessage(msg: string): PositionFailureClass {
  const m = msg.toLowerCase();
  if (/prime intellect refusal|^refusal:/i.test(msg) || /refusal:/i.test(msg)) {
    return "REFUSAL";
  }
  if (/prime intellect http \d{3}/i.test(msg) || /http \d{3}/.test(m)) {
    return "PROVIDER_HTTP";
  }
  if (/timeout|timed out|\babort\b|econnreset|socket/i.test(m)) {
    return "PROVIDER_TIMEOUT";
  }
  if (/empty json|empty content|returned empty/i.test(m)) {
    return "EMPTY_CONTENT";
  }
  if (/finish_reason=length|finish_reason:\s*length|\blength\b.*truncat/i.test(msg)) {
    return "TRUNCATION";
  }
  if (/html instead of json|non-json|could not parse|parse failed|parse json/i.test(m)) {
    return "PARSE_NON_JSON";
  }
  if (/validation failed|schema validation|invalid before repair|still invalid/i.test(m)) {
    return "VALIDATION_FAIL";
  }
  if (/exhausted repair|repair llm returned unusable|repair output still invalid/i.test(m)) {
    return "REPAIR_EXHAUSTED";
  }
  if (/budget exhausted|skipped prime text fallback.*textbudget/i.test(m)) {
    return "BUDGET_EXHAUSTED";
  }
  return "UNKNOWN";
}

export function extractHttpStatusFromMessage(msg: string): number | undefined {
  const m = /^Prime Intellect HTTP (\d{3}):/i.exec(msg);
  if (m) {
    return Number(m[1]);
  }
  return undefined;
}

export function extractFinishReasonFromMessage(msg: string): string | undefined {
  const m = /finish_reason=([a-z0-9_-]+)/i.exec(msg);
  return m ? m[1] : undefined;
}

/** Build a short list for API responses (no raw model text). */
export function summarizePositionFailures(trace: DebateTrace, max = 12): Array<{
  class: PositionFailureClass;
  stage: string;
  stance?: Stance;
  message_key: string;
}> {
  const rows = trace.position_failures ?? [];
  return rows.slice(-max).map((e) => {
    const row: {
      class: PositionFailureClass;
      stage: string;
      message_key: string;
      stance?: Stance;
    } = {
      class: e.class,
      stage: e.stage,
      message_key: e.message_key
    };
    if (e.stance !== undefined) {
      row.stance = e.stance;
    }
    return row;
  });
}
