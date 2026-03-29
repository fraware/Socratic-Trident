import type { Synthesis } from "@/lib/types";

/**
 * Merge next_questions and recommended_next_questions without duplicate strings.
 */
export function mergeFollowUpQuestions(synthesis: Synthesis): string[] {
  const a = synthesis.next_questions ?? [];
  const b = synthesis.recommended_next_questions ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const q of [...a, ...b]) {
    const t = typeof q === "string" ? q.trim() : "";
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}
