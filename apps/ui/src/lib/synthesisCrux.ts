/**
 * Normalize synthesis crux items: debate-engine uses Hinge { hinge_id, description, ... };
 * older/mock payloads may use { text } or plain strings.
 */
export function getCruxDisplayText(crux: unknown): string {
  if (typeof crux === "string") return crux;
  if (!crux || typeof crux !== "object") return "";
  const o = crux as Record<string, unknown>;
  const text = o.text;
  if (typeof text === "string" && text.trim()) return text;
  const description = o.description;
  if (typeof description === "string" && description.trim()) return description;
  return "";
}

export function getCruxStableKey(crux: unknown, index: number): string {
  if (crux && typeof crux === "object") {
    const o = crux as Record<string, unknown>;
    const id = o.crux_id ?? o.hinge_id;
    if (typeof id === "string" && id.trim()) return id;
  }
  return `crux-${index}`;
}
