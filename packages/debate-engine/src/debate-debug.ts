/**
 * Safe, size-bounded helpers for debate-engine diagnostics (no PII assumptions;
 * still avoid logging full prompts unless TRIDENT_DEBATE_ENGINE_VERBOSE).
 */

export const debateEngineVerboseLogging = (): boolean =>
  process.env.TRIDENT_DEBATE_ENGINE_VERBOSE === "true" ||
  process.env.TRIDENT_DEBATE_ENGINE_VERBOSE === "1";

export function describeUnknown(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  const t = typeof value;
  if (t === "string") return `string(len=${(value as string).length})`;
  if (t === "number" || t === "boolean" || t === "bigint") return `${t}=${String(value)}`;
  if (Array.isArray(value)) return `array(len=${value.length})`;
  if (t === "object") {
    const keys = Object.keys(value as object);
    const head = keys.slice(0, 14).join(",");
    return `object(n=${keys.length},keys=[${head}${keys.length > 14 ? ",…" : ""}])`;
  }
  return t;
}

export function truncateJson(value: unknown, maxChars: number): string {
  try {
    const s = value === undefined ? "(undefined)" : JSON.stringify(value);
    if (typeof s !== "string") return String(s);
    if (s.length <= maxChars) return s;
    return `${s.slice(0, maxChars)}…(+${s.length - maxChars} chars)`;
  } catch {
    return "[json stringify failed]";
  }
}

export function oneLinePreview(text: string, max: number): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (collapsed.length <= max) return collapsed;
  return `${collapsed.slice(0, max)}…`;
}

/** Best-effort snippet of provider `raw` for logs (truncated). */
export function summarizeProviderRaw(raw: unknown, maxChars: number): string {
  try {
    if (raw === null || raw === undefined) return String(raw);
    const s = typeof raw === "string" ? raw : JSON.stringify(raw);
    if (s.length <= maxChars) return s;
    return `${s.slice(0, maxChars)}…(+${s.length - maxChars} chars)`;
  } catch {
    return "[unserializable raw]";
  }
}
