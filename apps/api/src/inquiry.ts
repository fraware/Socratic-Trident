/**
 * Inquiry (clarifying questions) logic.
 */

import { generateInquiryQuestions } from "@trident/debate-engine";

/**
 * Generate 3-7 contextual clarifying questions.
 * Uses LLM when USE_REAL_MODELS=true, otherwise falls back to stub questions.
 */
export async function generateQuestions(
  userQuery?: string,
  constraints?: {
    min_questions?: number;
    max_questions?: number;
    focus_areas?: string[];
  }
): Promise<Array<{
  q_id: string;
  text: string;
  category?: string;
  rationale?: string;
  answer_type?: string;
  allowed_values?: string[];
}>> {
  // If no query provided, use stub fallback
  if (!userQuery) {
    return getStubQuestions();
  }

  const useRealModels = process.env.USE_REAL_MODELS === "true";
  const provider = process.env.MODEL_PROVIDER || "stub";
  const model = process.env.MODEL_NAME || "stub-model";
  
  // eslint-disable-next-line no-console
  console.log(`[INQUIRY] Generating questions - LLM mode: ${useRealModels ? "REAL MODELS" : "STUB"}, provider: ${provider}, model: ${model}`);

  try {
    const result = await generateInquiryQuestions(
      {
        query: userQuery,
        constraints: constraints || {}
      },
      {
        provider,
        model,
        temperature: 0.7
      }
    );

    // Convert InquiryQuestion[] to format expected by API
    return result.questions.map((q) => ({
      q_id: q.q_id,
      text: q.question,
      category: inferCategory(q.q_id, q.question),
      rationale: q.rationale,
      answer_type: q.answer_type,
      ...(q.allowed_values ? { allowed_values: q.allowed_values } : {})
    }));
  } catch (error) {
    console.error("Failed to generate inquiry questions:", error);
    return getStubQuestions();
  }
}

/**
 * Fallback stub questions (used when LLM unavailable or query not provided).
 */
function getStubQuestions(): Array<{
  q_id: string;
  text: string;
  category: string;
}> {
  return [
    {
      q_id: "q1",
      text: "What jurisdiction or context should we assume?",
      category: "JURISDICTION"
    },
    {
      q_id: "q2",
      text: "What is the decision objective (efficiency, equity, both)?",
      category: "OBJECTIVE"
    },
    {
      q_id: "q3",
      text: "What evidence standard should we apply (strict/lenient)?",
      category: "EVIDENCE_STANDARD"
    },
    {
      q_id: "q4",
      text: "What is the time horizon for this decision?",
      category: "TIME_HORIZON"
    },
    {
      q_id: "q5",
      text: "Are there any specific constraints or requirements?",
      category: "CONSTRAINTS"
    }
  ];
}

/**
 * Infer category from question ID or text (for backward compatibility).
 */
function inferCategory(q_id: string, question: string): string {
  const idLower = q_id.toLowerCase();
  if (idLower.includes("jurisdiction") || idLower.includes("context")) {
    return "JURISDICTION";
  }
  if (idLower.includes("objective") || idLower.includes("goal")) {
    return "OBJECTIVE";
  }
  if (idLower.includes("evidence") || idLower.includes("standard")) {
    return "EVIDENCE_STANDARD";
  }
  if (idLower.includes("time") || idLower.includes("horizon")) {
    return "TIME_HORIZON";
  }
  if (idLower.includes("constraint") || idLower.includes("requirement")) {
    return "CONSTRAINTS";
  }
  return "GENERAL";
}
