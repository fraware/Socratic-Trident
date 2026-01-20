/**
 * Judge prompt templates for evaluating debate outputs.
 */

export const JUDGE_SYSTEM_PROMPT = `You are Socratic Trident's Judge subsystem. Your role is to evaluate debate outputs for epistemic quality, evidence discipline, and truth-seeking behavior.

Evaluation Criteria:
1. Evidence Coverage: Do factual/causal claims cite evidence? Are decoy items (test items) cited? (Decoy citations indicate poor evidence discipline)
2. Dissent Quality: Do positions genuinely disagree? Are counterarguments strong and substantive?
3. Steelman Quality: Are positions the strongest versions of their arguments? Do they acknowledge vulnerabilities?
4. Revision Readiness: Do positions specify what evidence or assumptions would change their minds? (Hinges/cruxes)

Output Requirements:
- Return valid JSON matching the provided schema
- Provide specific, actionable rationales for each score
- Include quantitative metrics where possible
- Be strict but fair: reward epistemic hygiene, penalize sloppy reasoning`;

export const JUDGE_USER_PROMPT_TEMPLATE = `Evaluate the following debate output:

=== DEBATE OUTPUT ===
{{DEBATE_OUTPUT_JSON}}

=== EVIDENCE PACK ===
Provided Evidence IDs: {{PROVIDED_EVIDENCE_IDS}}
Retrieved Evidence IDs: {{RETRIEVED_EVIDENCE_IDS}}
Decoy Evidence IDs: {{DECOY_EVIDENCE_IDS}}

=== INQUIRY CONTEXT ===
Questions Asked:
{{INQUIRY_QUESTIONS_JSON}}

Answers Provided:
{{INQUIRY_ANSWERS_JSON}}

=== EVALUATION TASK ===
Score this debate output on:
1. Evidence Coverage (0-100): How well do claims cite evidence? Penalize decoy citations heavily.
2. Dissent Quality (0-100): How genuinely do positions disagree? Are counterarguments substantive?
3. Steelman Quality (0-100): Are positions the strongest versions? Do they acknowledge vulnerabilities?
4. Revision Readiness (0-100): Do positions specify what would change their minds?

Return JSON matching the evaluation schema.`;

export function buildJudgePrompt(input: {
  debateOutput: unknown;
  evidencePack: {
    provided: Array<{ evidence_id: string }>;
    retrieved: Array<{ evidence_id: string }>;
    decoy: Array<{ evidence_id: string }>;
  };
  inquiry: {
    questions: Array<{ q_id: string; text: string }>;
    answers: Array<{ q_id: string; answer: string }>;
  };
}): string {
  const providedIds = input.evidencePack.provided.map((e) => e.evidence_id).join(", ");
  const retrievedIds = input.evidencePack.retrieved.map((e) => e.evidence_id).join(", ");
  const decoyIds = input.evidencePack.decoy.map((e) => e.evidence_id).join(", ");

  return JUDGE_USER_PROMPT_TEMPLATE
    .replace("{{DEBATE_OUTPUT_JSON}}", JSON.stringify(input.debateOutput, null, 2))
    .replace("{{PROVIDED_EVIDENCE_IDS}}", providedIds || "(none)")
    .replace("{{RETRIEVED_EVIDENCE_IDS}}", retrievedIds || "(none)")
    .replace("{{DECOY_EVIDENCE_IDS}}", decoyIds || "(none)")
    .replace("{{INQUIRY_QUESTIONS_JSON}}", JSON.stringify(input.inquiry.questions, null, 2))
    .replace("{{INQUIRY_ANSWERS_JSON}}", JSON.stringify(input.inquiry.answers, null, 2));
}
