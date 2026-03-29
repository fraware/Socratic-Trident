/**
 * Inquiry (clarifying questions) logic.
 */

import { DEFAULT_MODEL_PROVIDER, resolveDefaultModelName } from "@trident/model-providers";
import { generateInquiryQuestions } from "@trident/debate-engine";

type InquiryLogger = {
  info: (_obj: unknown) => void;
  warn?: (_obj: unknown) => void;
  error?: (_obj: unknown) => void;
};

function logInquiryStage(
  logger: InquiryLogger | undefined,
  level: "info" | "warn" | "error",
  payload: Record<string, unknown>
): void {
  if (!logger || typeof logger.info !== "function") {
    return;
  }
  if (level === "warn" && typeof logger.warn === "function") {
    logger.warn(payload);
    return;
  }
  if (level === "error" && typeof logger.error === "function") {
    logger.error(payload);
    return;
  }
  logger.info(payload);
}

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
  },
  stageMeta?: {
    requestId?: string;
    logger?: InquiryLogger;
  }
): Promise<Array<{
  q_id: string;
  text: string;
  category?: string;
  rationale?: string;
  answer_type?: string;
  allowed_values?: string[];
}>> {
  const startedAt = Date.now();
  const requestId = stageMeta?.requestId ?? "unknown_request_id";

  // If no query provided, use stub fallback
  if (!userQuery) {
    const fallbackQuestions = getStubQuestions();
    logInquiryStage(stageMeta?.logger, "warn", {
      event: "inquiry.question_gen.fallback",
      request_id: requestId,
      stage: "question_gen",
      reason: "missing_user_query",
      fallback_used: true,
      question_count: fallbackQuestions.length,
      duration_ms: Date.now() - startedAt
    });
    return getStubQuestions();
  }

  const useRealModels = process.env.USE_REAL_MODELS !== "false";
  const provider = process.env.MODEL_PROVIDER || DEFAULT_MODEL_PROVIDER;
  const model = resolveDefaultModelName(provider);
  const inquiryBudgetMs = Math.max(8000, Number(process.env.INQUIRY_BUDGET_MS || "480000"));
  const effectiveConstraints = {
    min_questions: Math.max(3, Math.min(constraints?.min_questions ?? 3, 5)),
    max_questions: Math.max(3, Math.min(constraints?.max_questions ?? 5, 5)),
    focus_areas: constraints?.focus_areas ?? []
  };
  
   
  logInquiryStage(stageMeta?.logger, "info", {
    event: "inquiry.question_gen.start",
    request_id: requestId,
    stage: "question_gen",
    llm_mode: useRealModels ? "real_models" : "stub",
    provider,
    model,
    inquiry_budget_ms: inquiryBudgetMs,
    constraints: effectiveConstraints
  });

  try {
    let result = await generateInquiryQuestions(
      {
        query: userQuery,
        constraints: effectiveConstraints
      },
      {
        provider,
        model,
        temperature: 0.2,
        timeoutMs: inquiryBudgetMs
      }
    );

    // Prime Intellect often hits the first latency budget; retry once with the same key and a longer timeout
    // (see INQUIRY_PRIME_RETRY_BUDGET_MS) before deterministic fallback. Optional cross-provider fallback only
    // when INQUIRY_ALLOW_PROVIDER_FALLBACK=true and keys are configured.
    if (result.fallback_used && provider === "prime_intellect") {
      const retryCap = Math.max(
        60000,
        Number(process.env.INQUIRY_PRIME_RETRY_CAP_MS || "900000")
      );
      const primeRetryBudgetMs = Math.min(
        retryCap,
        Math.max(
          inquiryBudgetMs,
          Number(process.env.INQUIRY_PRIME_RETRY_BUDGET_MS || "480000")
        )
      );

      logInquiryStage(stageMeta?.logger, "warn", {
        event: "inquiry.question_gen.retry",
        request_id: requestId,
        stage: "question_gen",
        reason: "prime_intellect_fallback_retry_same_provider",
        original_provider: provider,
        retry_provider: provider,
        retry_budget_ms: primeRetryBudgetMs
      });

      const primeRetryResult = await generateInquiryQuestions(
        {
          query: userQuery,
          constraints: effectiveConstraints
        },
        {
          provider,
          model,
          temperature: 0.2,
          timeoutMs: primeRetryBudgetMs
        }
      );

      if (!primeRetryResult.fallback_used) {
        result = primeRetryResult;
      } else if (process.env.INQUIRY_ALLOW_PROVIDER_FALLBACK === "true") {
        const retryProviders: string[] = [];
        if (process.env.ANTHROPIC_API_KEY) retryProviders.push("anthropic");
        if (process.env.OPENAI_API_KEY) retryProviders.push("openai");

        for (const retryProvider of retryProviders) {
          logInquiryStage(stageMeta?.logger, "warn", {
            event: "inquiry.question_gen.retry",
            request_id: requestId,
            stage: "question_gen",
            reason: "prime_intellect_fallback_retry_alt_provider",
            original_provider: provider,
            retry_provider: retryProvider
          });

          const retryModel = process.env.INQUIRY_MODEL || resolveDefaultModelName(retryProvider);
          const retryTimeoutMs = Math.max(10000, Math.min(45000, inquiryBudgetMs + 5000));

          const retryResult = await generateInquiryQuestions(
            {
              query: userQuery,
              constraints: effectiveConstraints
            },
            {
              provider: retryProvider,
              model: retryModel,
              temperature: 0.2,
              timeoutMs: retryTimeoutMs
            }
          );

          if (!retryResult.fallback_used) {
            result = retryResult;
            break;
          }
        }
      }
    }

    if (result.fallback_used) {
      logInquiryStage(stageMeta?.logger, "warn", {
        event: "inquiry.question_gen.fallback",
        request_id: requestId,
        stage: "question_gen",
        reason: "generator_returned_fallback",
        fallback_used: true,
        question_count: result.questions.length
      });
    }

    // Convert InquiryQuestion[] to format expected by API
    const mapped = result.questions.map((q) => ({
      q_id: q.q_id,
      text: q.question,
      category: inferCategory(q.q_id, q.question),
      rationale: q.rationale,
      answer_type: q.answer_type,
      ...(q.allowed_values ? { allowed_values: q.allowed_values } : {})
    }));
    logInquiryStage(stageMeta?.logger, "info", {
      event: "inquiry.question_gen.end",
      request_id: requestId,
      stage: "question_gen",
      fallback_used: result.fallback_used,
      question_count: mapped.length,
      duration_ms: Date.now() - startedAt
    });
    return mapped;
  } catch (error) {
    logInquiryStage(stageMeta?.logger, "error", {
      event: "inquiry.question_gen.error",
      request_id: requestId,
      stage: "question_gen",
      duration_ms: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error)
    });
    throw error instanceof Error ? error : new Error(String(error));
  }
}

/**
 * Fallback stub questions (used when LLM unavailable or query not provided).
 */
function getStubQuestions(): Array<{
  q_id: string;
  text: string;
  category: string;
  answer_type: string;
  allowed_values: string[];
}> {
  return [
    {
      q_id: "q1",
      text: "What jurisdiction or context should we assume?",
      category: "JURISDICTION",
      answer_type: "choice_with_detail",
      allowed_values: [
        "United States (federal)",
        "European Union",
        "Global / cross-border",
        "No strong preference",
        "Other (type your own)"
      ]
    },
    {
      q_id: "q2",
      text: "What is the decision objective (efficiency, equity, both)?",
      category: "OBJECTIVE",
      answer_type: "choice",
      allowed_values: ["efficiency", "equity", "both", "Other (type your own)"]
    },
    {
      q_id: "q3",
      text: "What evidence standard should we apply (strict/lenient)?",
      category: "EVIDENCE_STANDARD",
      answer_type: "choice",
      allowed_values: ["strict", "moderate", "lenient", "Other (type your own)"]
    },
    {
      q_id: "q4",
      text: "What is the time horizon for this decision?",
      category: "TIME_HORIZON",
      answer_type: "choice_with_detail",
      allowed_values: [
        "Immediate (0-6 months)",
        "Near-term (1-3 years)",
        "Long-term (5+ years)",
        "Mixed horizons",
        "Other (type your own)"
      ]
    },
    {
      q_id: "q5",
      text: "Are there any specific constraints or requirements?",
      category: "CONSTRAINTS",
      answer_type: "choice_with_detail",
      allowed_values: [
        "Budget cap",
        "Legal / regulatory limits",
        "Operational capacity",
        "Timeline pressure",
        "No hard constraints",
        "Other (type your own)"
      ]
    }
  ];
}

/**
 * Infer category from question ID or text (for backward compatibility).
 */
function inferCategory(q_id: string, _question: string): string {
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
