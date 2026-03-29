/**
 * Small helpers for inquiry step UX (no API calls).
 */

/** One or two short bullets summarizing the user's query for the "what we understood" strip. */
export function queryUnderstandingBullets(userQuery: string): string[] {
  const t = userQuery.trim();
  if (!t) return [];

  const sentences = t
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (sentences.length >= 2) {
    return [
      sentences[0].length > 220 ? `${sentences[0].slice(0, 217)}…` : sentences[0],
      sentences[1].length > 220 ? `${sentences[1].slice(0, 217)}…` : sentences[1]
    ];
  }

  if (t.length <= 220) {
    return [t];
  }

  const breakAt = t.lastIndexOf(" ", 180);
  const a = (breakAt > 40 ? t.slice(0, breakAt) : t.slice(0, 180)).trim();
  const b = (breakAt > 40 ? t.slice(breakAt).trim() : t.slice(180).trim()).slice(0, 220);
  return b ? [`${a}…`, b.length > 220 ? `${b.slice(0, 217)}…` : b] : [`${a}…`];
}
