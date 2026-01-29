/**
 * Inquiry question generator using LLM with schema-constrained outputs.
 */

import { createProviderInstance } from "@trident/model-providers";
import type { GenerateJSONOptions } from "@trident/model-providers";

export interface InquiryQuestion {
  q_id: string;
  question: string;
  rationale: string;
  answer_type: "text" | "choice" | "multi_choice" | "number" | "date";
  allowed_values?: string[]; // For choice/multi_choice types
}

export interface InquiryGeneratorInput {
  query: string;
  constraints?: {
    min_questions?: number;
    max_questions?: number;
    focus_areas?: string[];
  };
}

export interface InquiryGeneratorResult {
  questions: InquiryQuestion[];
  fallback_used: boolean;
}

/**
 * JSON schema for inquiry questions output.
 */
const INQUIRY_SCHEMA = {
  type: "object",
  properties: {
    questions: {
      type: "array",
      minItems: 3,
      maxItems: 7,
      items: {
        type: "object",
        properties: {
          q_id: {
            type: "string",
            pattern: "^q_[a-z0-9_]+$"
          },
          question: {
            type: "string",
            minLength: 10,
            maxLength: 200
          },
          rationale: {
            type: "string",
            minLength: 20,
            maxLength: 300
          },
          answer_type: {
            type: "string",
            enum: ["text", "choice", "multi_choice", "number", "date"]
          },
          allowed_values: {
            type: "array",
            items: {
              type: "string"
            },
            minItems: 0
          }
        },
        required: ["q_id", "question", "rationale", "answer_type", "allowed_values"],
        additionalProperties: false
      }
    }
  },
  required: ["questions"],
  additionalProperties: false
};

/**
 * Fallback stub questions (used when LLM unavailable or fails).
 */
function getFallbackQuestions(): InquiryQuestion[] {
  return [
    {
      q_id: "q_jurisdiction",
      question: "What jurisdiction or context should we assume?",
      rationale: "Understanding the legal/political context helps frame the debate appropriately.",
      answer_type: "text"
    },
    {
      q_id: "q_objective",
      question: "What is the decision objective (efficiency, equity, both)?",
      rationale: "Clarifying the primary objective helps prioritize arguments and evidence.",
      answer_type: "choice",
      allowed_values: ["efficiency", "equity", "both", "other"]
    },
    {
      q_id: "q_evidence_standard",
      question: "What evidence standard should we apply (strict/lenient)?",
      rationale: "Determines how rigorously we require evidence citations.",
      answer_type: "choice",
      allowed_values: ["strict", "lenient", "moderate"]
    },
    {
      q_id: "q_time_horizon",
      question: "What is the time horizon for this decision?",
      rationale: "Short-term vs long-term considerations affect policy recommendations.",
      answer_type: "text"
    },
    {
      q_id: "q_constraints",
      question: "Are there any specific constraints or requirements?",
      rationale: "Identifying constraints helps narrow the solution space.",
      answer_type: "text"
    }
  ];
}

/**
 * Generate contextual inquiry questions using LLM.
 */
export async function generateInquiryQuestions(
  input: InquiryGeneratorInput,
  options?: {
    provider?: string;
    model?: string;
    temperature?: number;
  }
): Promise<InquiryGeneratorResult> {
  const useRealModels = process.env.USE_REAL_MODELS === "true";

  if (!useRealModels) {
    // Return fallback questions when real models are disabled
    return {
      questions: getFallbackQuestions(),
      fallback_used: true
    };
  }

  try {
    const providerName = options?.provider || process.env.MODEL_PROVIDER || "openai";
    const model = options?.model || process.env.MODEL_NAME || "gpt-4o-mini";
    const provider = createProviderInstance(providerName);

    const minQuestions = input.constraints?.min_questions || 3;
    const maxQuestions = input.constraints?.max_questions || 7;
    const focusAreas = input.constraints?.focus_areas || [];

    const systemPrompt = `You are Socratic Trident's inquiry generator. Your job is to generate contextual clarifying questions that help frame a debate.

Rules:
- Generate ${minQuestions}-${maxQuestions} questions that are specific to the user's query
- Each question should help clarify assumptions, constraints, or context needed for a rigorous debate
- Questions should be actionable and help narrow the solution space
- Use appropriate answer types: "text" for open-ended, "choice" for single-select, "multi_choice" for multi-select, "number" for quantitative, "date" for temporal
- Provide a clear rationale for why each question matters
- Questions should be mutually non-redundant
${focusAreas.length > 0 ? `- Focus on these areas: ${focusAreas.join(", ")}` : ""}

Output MUST be valid JSON matching the provided schema.`;

    const userPrompt = `Generate clarifying questions for this query:

"${input.query}"

Generate ${minQuestions}-${maxQuestions} contextual questions that will help frame a rigorous debate. Make questions specific to this query, not generic.`;

    const generateOptions: GenerateJSONOptions = {
      system: systemPrompt,
      user: userPrompt,
      schema: INQUIRY_SCHEMA,
      model,
      temperature: options?.temperature ?? 0.7,
      max_tokens: 2000
    };

    const response = await provider.generateJSON(generateOptions);

    if (!response.json || typeof response.json !== "object") {
      throw new Error("Invalid response format from LLM");
    }

    const result = response.json as { questions?: InquiryQuestion[] };

    const questions = Array.isArray(result?.questions) ? result.questions : [];

    // Validate question count
    if (questions.length < minQuestions || questions.length > maxQuestions) {
      console.warn(
        `Generated ${questions.length} questions, expected ${minQuestions}-${maxQuestions}. Using fallback.`
      );
      return {
        questions: getFallbackQuestions(),
        fallback_used: true
      };
    }

    // Validate each question has required fields
    const validQuestions = questions.filter(
      (q) => q.q_id && q.question && q.rationale && q.answer_type
    );

    if (validQuestions.length < minQuestions) {
      console.warn(
        `Only ${validQuestions.length} valid questions generated, expected ${minQuestions}. Using fallback.`
      );
      return {
        questions: getFallbackQuestions(),
        fallback_used: true
      };
    }

    return {
      questions: validQuestions.slice(0, maxQuestions),
      fallback_used: false
    };
  } catch (error) {
    console.error("Failed to generate inquiry questions with LLM:", error);
    console.log("Falling back to stub questions");
    return {
      questions: getFallbackQuestions(),
      fallback_used: true
    };
  }
}
