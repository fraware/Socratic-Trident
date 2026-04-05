/**
 * Prompt templates for the Debate Engine.
 */

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

export function loadPrompt(name: string): string {
  // Resolve from package root (parent of dist) so .txt templates are found when running from dist
  const path = join(__dirname, "..", `${name}.txt`);
  return readFileSync(path, "utf8");
}

export const PROMPTS = {
  INQUIRY_QUESTION_GENERATOR: "inquiry-question-generator",
  STANCE_PROPONENT: "stance-proponent",
  STANCE_DEVILS_ADVOCATE: "stance-devils-advocate",
  SYNTHESIS: "synthesis",
  SYNTHESIS_MINIMAL: "synthesis-minimal",
  SYNTHESIS_DETAILED: "synthesis-detailed",
  SYNTHESIS_CRUX_FOCUSED: "synthesis-crux-focused",
  DECISION_SUPPORT: "decision-support",
  SCHEMA_REPAIR: "schema-repair",
  CRITIQUE: "critique",
  REVISION: "revision"
} as const;

export function getPrompt(promptName: keyof typeof PROMPTS): string {
  return loadPrompt(PROMPTS[promptName]);
}
