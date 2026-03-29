/**
 * Inquiry question generator using LLM with schema-constrained outputs.
 */

import {
  createProviderInstance,
  DEFAULT_MODEL_PROVIDER,
  resolveDefaultModelName
} from "@trident/model-providers";

export interface InquiryQuestion {
  q_id: string;
  question: string;
  rationale: string;
  answer_type:
    | "choice"
    | "multi_choice"
    | "number"
    | "date"
    | "likert_5"
    | "choice_with_detail";
  allowed_values?: string[]; // For choice/multi_choice/likert/detail types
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

const GENERIC_QUESTION_PATTERNS = [
  /\bany (specific )?constraints\b/i,
  /\bwhat is the time horizon\b/i,
  /\bwhat evidence standard\b/i,
  /\bwhat jurisdiction\b/i,
  /\bwhat context\b/i
];

const STOPWORDS = new Set([
  "the", "a", "an", "is", "are", "be", "to", "of", "and", "or", "for", "in", "on", "with",
  "should", "would", "could", "can", "we", "you", "your", "this", "that", "it", "as", "by",
  "from", "at", "about", "what", "which", "how", "why", "when", "where", "who", "do", "does",
  "did", "if", "than", "then", "into", "over", "under", "between"
]);

function tokenize(s: string): string[] {
  return s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4 && !STOPWORDS.has(t));
}

function inferDomain(query: string): "transport" | "healthcare" | "energy" | "education" | "finance" | "general" {
  const q = query.toLowerCase();
  if (/\b(car|cars|traffic|transit|bus|rail|road|congestion|vehicle|manhattan|commute)\b/.test(q)) {
    return "transport";
  }
  if (/\b(hospital|clinical|patient|triage|emergency|doctor|nurse|health|medical)\b/.test(q)) {
    return "healthcare";
  }
  if (/\b(solar|battery|grid|electric|emission|energy|power|renewable|fossil)\b/.test(q)) {
    return "energy";
  }
  if (/\b(school|student|teacher|curriculum|homework|classroom|assessment|education)\b/.test(q)) {
    return "education";
  }
  if (/\b(cost|budget|roi|price|fund|funding|subsidy|tax|revenue|finance)\b/.test(q)) {
    return "finance";
  }
  return "general";
}

function domainCrux(domain: ReturnType<typeof inferDomain>): {
  outcomeQuestion: string;
  outcomeOptions: string[];
  riskQuestion: string;
  riskOptions: string[];
} {
  switch (domain) {
    case "transport":
      return {
        outcomeQuestion: "Which transport outcome should dominate the decision metric?",
        outcomeOptions: ["travel_time_reduction", "throughput_reliability", "emissions_reduction", "equity_of_access", "balanced"],
        riskQuestion: "Which transport failure mode would invalidate the recommendation fastest?",
        riskOptions: ["spillover congestion", "ridership displacement", "enforcement failure", "equity backlash", "Other (type your own)"]
      };
    case "healthcare":
      return {
        outcomeQuestion: "Which clinical outcome should dominate decision quality?",
        outcomeOptions: ["patient_safety", "triage_accuracy", "time_to_treatment", "staff_burden", "balanced"],
        riskQuestion: "Which clinical failure signal should trigger immediate rollback?",
        riskOptions: ["unsafe triage errors", "delayed critical care", "clinician override surge", "regulatory non-compliance", "Other (type your own)"]
      };
    case "energy":
      return {
        outcomeQuestion: "Which energy-system outcome should dominate the choice?",
        outcomeOptions: ["grid_reliability", "total_cost", "emissions_reduction", "deployment_speed", "balanced"],
        riskQuestion: "Which energy risk should force plan revision first?",
        riskOptions: ["grid instability", "capex overrun", "supply chain delays", "policy reversal", "Other (type your own)"]
      };
    case "education":
      return {
        outcomeQuestion: "Which learning outcome should dominate the decision?",
        outcomeOptions: ["mastery_gain", "equity_gap_reduction", "engagement", "teacher_workload", "balanced"],
        riskQuestion: "Which education failure signal should trigger immediate adjustment?",
        riskOptions: ["learning-loss spike", "equity gap widening", "teacher overload", "implementation non-adoption", "Other (type your own)"]
      };
    case "finance":
      return {
        outcomeQuestion: "Which financial objective should dominate the recommendation?",
        outcomeOptions: ["risk_adjusted_return", "budget_predictability", "cashflow_stability", "downside_protection", "balanced"],
        riskQuestion: "Which financial failure signal should trigger an immediate pivot?",
        riskOptions: ["burn-rate overshoot", "return shortfall", "liquidity squeeze", "compliance breach", "Other (type your own)"]
      };
    default:
      return {
        outcomeQuestion: "Which decision outcome should dominate trade-offs?",
        outcomeOptions: ["effectiveness", "equity", "cost", "feasibility", "balanced"],
        riskQuestion: "Which failure signal should force an immediate recommendation change?",
        riskOptions: ["outcome misses target", "cost overrun", "adoption failure", "compliance risk", "Other (type your own)"]
      };
  }
}

function hasQueryGrounding(question: string, query: string): boolean {
  const qTokens = new Set(tokenize(query));
  if (qTokens.size === 0) return true;
  const questionTokens = tokenize(question);
  let overlap = 0;
  for (const t of questionTokens) {
    if (qTokens.has(t)) overlap += 1;
  }
  return overlap >= 1;
}

function hasRationaleGrounding(rationale: string, query: string): boolean {
  // Rationale is often more abstract than question text, so require either:
  // - token grounding in query terms, or
  // - explicit quote/anchor to the user prompt fragment.
  if (hasQueryGrounding(rationale, query)) return true;
  const focus = query.trim().slice(0, 120).toLowerCase();
  return focus.length > 0 && rationale.toLowerCase().includes(focus);
}

function enforcePromptRelevance(questions: InquiryQuestion[], query: string): InquiryQuestion[] {
  const focus = query.trim().slice(0, 120) || "this decision";
  return questions.map((q, idx) => {
    const questionGrounded = hasQueryGrounding(q.question, query);
    const rationaleGrounded = hasRationaleGrounding(q.rationale, query);
    const normalizedQuestion = q.question.trim().replace(/\?*$/, "");
    const nextQuestion = questionGrounded
      ? q.question
      : `For "${focus}", ${normalizedQuestion}?`;
    const nextRationale = rationaleGrounded
      ? q.rationale
      : `This is explicitly tied to "${focus}" and clarifies a decision-critical variable for the user's original prompt.`;
    return {
      ...q,
      q_id: q.q_id || `q_relevance_${idx + 1}`,
      question: nextQuestion,
      rationale: nextRationale,
      answer_type: q.answer_type || "choice_with_detail",
      allowed_values:
        q.allowed_values && q.allowed_values.length >= 2
          ? q.allowed_values
          : ["Option A", "Option B", "Other (type your own)"]
    };
  });
}

function isQuestionSharp(question: InquiryQuestion, query: string): boolean {
  const text = (question.question || "").trim();
  if (text.length < 16) return false;
  if (GENERIC_QUESTION_PATTERNS.some((p) => p.test(text))) return false;
  if (!hasQueryGrounding(text, query)) return false;
  return true;
}

function parseJsonPayload(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    // continue
  }
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced?.[1]) {
    return JSON.parse(fenced[1]);
  }
  const firstObject = raw.indexOf("{");
  const lastObject = raw.lastIndexOf("}");
  if (firstObject >= 0 && lastObject > firstObject) {
    return JSON.parse(raw.slice(firstObject, lastObject + 1));
  }
  throw new Error("Inquiry model returned non-JSON output");
}

function extractQuestionsFromText(raw: string): InquiryQuestion[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const candidates = lines
    .map((line) => line.replace(/^[-*]\s+/, "").replace(/^\d+[).\s]+/, "").trim())
    .filter((line) => line.includes("?"));

  return candidates.map((question, index) => ({
    q_id: `q_generated_${index + 1}`,
    question,
    rationale: `This clarifies assumptions and constraints around: ${question.replace(/\?+$/, "")}.`,
    answer_type: "choice_with_detail",
    allowed_values: ["Option A", "Option B", "Not sure yet", "Other (type your own)"]
  }));
}

/**
 * JSON schema for inquiry questions output.
 */
const INQUIRY_SCHEMA = {
  type: "object",
  properties: {
    questions: {
      type: "array",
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
            enum: [
              "choice",
              "multi_choice",
              "number",
              "date",
              "likert_5",
              "choice_with_detail"
            ]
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
      q_id: "q_constraints",
      question: "Are there any specific constraints or requirements?",
      rationale: "Identifying constraints helps narrow the solution space.",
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

function buildDeterministicInquiryQuestions(query: string): InquiryQuestion[] {
  const focus = query.trim().slice(0, 120);
  const domain = inferDomain(query);
  const crux = domainCrux(domain);
  return [
    {
      q_id: "q_scope",
      question: `What exact scope should "${focus}" cover (geography, population, and policy boundary)?`,
      rationale: "Defines decision boundaries so arguments compare the same intervention space.",
      answer_type: "choice_with_detail",
      allowed_values: [
        "National population",
        "Specific region / city",
        "Target subgroup only",
        "Broad + subgroup comparison",
        "Other (type your own)"
      ]
    },
    {
      q_id: "q_objective_tradeoff",
      question: `For "${focus}", ${crux.outcomeQuestion}`,
      rationale: "Makes trade-offs explicit so scoring and synthesis are aligned with user intent.",
      answer_type: "choice",
      allowed_values: crux.outcomeOptions
    },
    {
      q_id: "q_time_horizon",
      question: `For "${focus}", which decision horizon drives success criteria most (immediate, 1-3 years, 5+ years)?`,
      rationale: "Time horizon changes which evidence and risks dominate the recommendation.",
      answer_type: "choice",
      allowed_values: ["immediate", "1_3_years", "5_plus_years", "mixed"]
    },
    {
      q_id: "q_constraints",
      question: `Which non-negotiable constraints for "${focus}" should eliminate options upfront (budget, legal limits, operational capacity, timeline)?`,
      rationale: "Constraints reduce infeasible options and improve actionability of outputs.",
      answer_type: "choice_with_detail",
      allowed_values: [
        "Budget cap is strict",
        "Legal compliance is strict",
        "Operational capacity is limited",
        "Timeline is strict",
        "No hard constraints",
        "Other (type your own)"
      ]
    },
    {
      q_id: "q_evidence_threshold",
      question: `For "${focus}", what evidence threshold is required before recommending action?`,
      rationale: "Sets rigor expectations so uncertainty and confidence are calibrated consistently.",
      answer_type: "choice",
      allowed_values: ["high", "moderate", "exploratory"]
    },
    {
      q_id: "q_domain_risk_signal",
      question: `For "${focus}", ${crux.riskQuestion}`,
      rationale: "Pins down concrete invalidation triggers so the recommendation can be monitored and reversed when needed.",
      answer_type: "choice_with_detail",
      allowed_values: crux.riskOptions
    },
    {
      q_id: "q_hot_take_flip",
      question: `Hot take stress test for "${focus}": which single assumption, if proven false in 90 days, should force an immediate recommendation flip?`,
      rationale: "Creates adversarial pressure by forcing a falsifiable flip condition tied to the user's actual decision.",
      answer_type: "choice_with_detail",
      allowed_values: [
        "Demand is overestimated",
        "Costs are underestimated",
        "Operational feasibility is overestimated",
        "Policy/legal feasibility is overestimated",
        "Other (type your own)"
      ]
    }
  ];
}

function buildSharpInquiryRules(minQuestions: number, maxQuestions: number, focusAreas: string[]): string {
  const focusLine =
    focusAreas.length > 0
      ? `- Prioritize these focus areas when they fit the claim: ${focusAreas.join(", ")}.`
      : `- If the user named focus areas elsewhere, respect them; otherwise infer cruxes from the claim only.`;

  return [
    "Relevance contract (non-negotiable):",
    `- Produce exactly ${minQuestions}-${maxQuestions} questions.`,
    "- Each question MUST tie directly to the user's claim: reuse their terms, actors, mechanism, scope, or outcome where natural.",
    "- Ask about cruxes that would change the debate outcome (hidden assumptions, missing definitions, counterfactuals, trade-offs, evidence gaps).",
    "- Be sharp and concrete: prefer 'Under X budget cap you implied, which trade-off wins?' over 'Are there constraints?'.",
    "- No boilerplate inventory: do NOT ask generic jurisdiction/time-horizon/evidence-standard questions unless the claim actually depends on that gap.",
    "- Questions must be mutually non-redundant; each rationale must cite why this gap matters for THIS claim.",
    "- Each rationale MUST name which debate artifact this informs (e.g. term definitions, evidence bar / rigor, cruxes in synthesis, time horizon for claims, argument graph scope).",
    focusLine,
    '- Avoid free-form-only questions; prefer "choice", "multi_choice", "likert_5", "number", "date", or "choice_with_detail".',
    '- If customization may be needed, use "choice_with_detail" and include "Other (type your own)" in allowed_values.',
    '- Use "likert_5" for confidence or strength (allowed_values: five short labels low→high, or empty for numeric 1–5 in UI).',
    '- Use "choice_with_detail" when the user should pick a primary option then optionally elaborate (allowed_values = chip options, including "Other (type your own)").',
    '- For choice/multi_choice/choice_with_detail, set allowed_values to short, explicit options grounded in the claim.',
    "- Include at least one contrarian stress-test question (a 'hot take') that pressure-tests the user's current framing, but keep it decision-relevant and concrete.",
    '- For multi_choice answers, the client stores selections joined with "||".',
    '- For choice_with_detail, the client stores JSON {"c":"chosen","d":"optional detail"}.',
    '- q_id must match pattern ^q_[a-z0-9_]+$ (e.g. q_scope_city, q_budget_cap).'
  ].join("\n");
}

/** Higher-leverage topics first so partial abandonment still helps the model. */
function sortInquiryQuestionsByLeverage(questions: InquiryQuestion[]): InquiryQuestion[] {
  const hints = [
    "q_scope",
    "q_hot_take",
    "q_stake",
    "q_definition",
    "q_key",
    "q_objective",
    "q_tradeoff",
    "q_success",
    "q_horizon",
    "q_time",
    "q_evidence",
    "q_constraint",
    "q_budget"
  ];
  const rank = (q_id: string): number => {
    const id = q_id.toLowerCase();
    for (let i = 0; i < hints.length; i++) {
      const h = hints[i];
      if (h !== undefined && (id.startsWith(h) || id.includes(h))) return i;
    }
    return hints.length + 1;
  };
  return [...questions].sort((a, b) => rank(a.q_id) - rank(b.q_id));
}

function applyQuestionConstraints(
  questions: InquiryQuestion[],
  minQuestions: number,
  maxQuestions: number
): InquiryQuestion[] {
  const sorted = sortInquiryQuestionsByLeverage(questions);
  const capped = sorted.slice(0, maxQuestions);
  if (capped.length >= minQuestions) {
    return capped;
  }
  const expanded = [...capped];
  let idx = 1;
  while (expanded.length < minQuestions) {
    expanded.push({
      q_id: `q_followup_${idx}`,
      question: `For "${questions[0]?.question ?? "this decision"}", which additional risk or constraint #${idx} could flip the recommendation?`,
      rationale: "Additional constraints can materially change argument quality and decision relevance.",
      answer_type: "choice_with_detail",
      allowed_values: [
        "Cost risk",
        "Legal risk",
        "Operational risk",
        "Reputation / adoption risk",
        "Other (type your own)"
      ]
    });
    idx += 1;
  }
  return sortInquiryQuestionsByLeverage(expanded).slice(0, maxQuestions);
}

function capQuestionsNoSynthetic(questions: InquiryQuestion[], maxQuestions: number): InquiryQuestion[] {
  return sortInquiryQuestionsByLeverage(questions).slice(0, maxQuestions);
}

function parseOptionalPositiveInt(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.floor(n);
}

function buildHotTakeFromQuery(query: string): InquiryQuestion {
  const focus = query.trim().slice(0, 120) || "this decision";
  return {
    q_id: "q_hot_take_flip",
    question: `Hot take stress test for "${focus}": what concrete failure signal would make your current preferred option look obviously wrong?`,
    rationale: "Forces a falsifiable disconfirmation criterion, improving debate sharpness and reducing vague consensus answers.",
    answer_type: "choice_with_detail",
    allowed_values: [
      "Primary KPI misses by >20%",
      "Costs overrun by >30%",
      "Adoption stays below threshold",
      "Regulatory/legal blocker appears",
      "Other (type your own)"
    ]
  };
}

function ensureHotTakePresence(
  questions: InquiryQuestion[],
  query: string,
  maxQuestions: number,
  allowSynthetic: boolean
): InquiryQuestion[] {
  const isHotTake = (q: InquiryQuestion): boolean =>
    /hot take|stress test|contrarian|flip/i.test(q.question);
  const sorted = sortInquiryQuestionsByLeverage(questions);
  const existingHotTake = sorted.find(isHotTake);
  if (existingHotTake) {
    const sliced = sorted.slice(0, maxQuestions);
    if (sliced.some(isHotTake)) {
      return sliced;
    }
    if (sliced.length === 0) {
      return [existingHotTake];
    }
    sliced[sliced.length - 1] = existingHotTake;
    return sliced;
  }
  if (!allowSynthetic) {
    return sorted.slice(0, maxQuestions);
  }
  const hotTake = buildHotTakeFromQuery(query);
  const base = sorted.slice(0, Math.max(0, maxQuestions - 1));
  return sortInquiryQuestionsByLeverage([...base, hotTake]).slice(0, maxQuestions);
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
    timeoutMs?: number;
  }
): Promise<InquiryGeneratorResult> {
  const useRealModels = process.env.USE_REAL_MODELS !== "false";
  const minQuestions = input.constraints?.min_questions || 3;
  const maxQuestions = input.constraints?.max_questions || 5;

  if (!useRealModels) {
    // Deterministic fallback must remain query-specific and include a stress-test
    // question so outputs do not collapse into repetitive boilerplate.
    const deterministic = applyQuestionConstraints(
      buildDeterministicInquiryQuestions(input.query),
      minQuestions,
      maxQuestions
    );
    const withHotTake = ensureHotTakePresence(deterministic, input.query, maxQuestions, true);
    const relevant = enforcePromptRelevance(withHotTake, input.query);
    return {
      questions: sortInquiryQuestionsByLeverage(relevant).slice(0, maxQuestions),
      fallback_used: true
    };
  }

  try {
    const providerName =
      options?.provider || process.env.MODEL_PROVIDER || DEFAULT_MODEL_PROVIDER;
    const model =
      options?.model ||
      process.env.INQUIRY_MODEL ||
      process.env.MODEL_NAME ||
      resolveDefaultModelName(providerName);
    const provider = createProviderInstance(providerName);

    const focusAreas = input.constraints?.focus_areas || [];
    const sharpRules = buildSharpInquiryRules(minQuestions, maxQuestions, focusAreas);
    const claim = input.query.trim();

    const systemPrompt = `You are Socratic Trident's inquiry generator. Your only job is to produce clarifying questions that make the user's claim evaluable in debate.

${sharpRules}

Use appropriate answer types: "choice", "multi_choice", "number", "date", "likert_5", "choice_with_detail".
Avoid free-form-only inputs; prefer bounded options and include "Other (type your own)" when customization is needed.
Every item MUST include allowed_values as an array (for number/date use []; for likert_5 use five labels or []).

Output MUST be valid JSON matching the provided schema.`;

    const userPrompt = `User claim (verbatim):
"""${claim}"""

${sharpRules}

Generate ${minQuestions}-${maxQuestions} questions. Each question text should be readable without the wrapper but clearly anchored in this claim.`;

    const schemaInstruction = `Return ONLY JSON matching this schema: ${JSON.stringify(INQUIRY_SCHEMA)}`;
    const primeSystemPrompt =
      "You generate sharp, claim-specific inquiry questions. Output JSON only, no prose outside JSON.";
    const primeUserPrompt = [
      `USER_CLAIM: """${claim}"""`,
      `COUNTS: min=${minQuestions} max=${maxQuestions}`,
      focusAreas.length > 0 ? `FOCUS: ${focusAreas.join(", ")}` : "FOCUS: (infer from claim)",
      "",
      sharpRules,
      "",
      'Return JSON: {"questions":[{"q_id":"q_snake_case","question":"...","rationale":"...","answer_type":"choice|multi_choice|number|date|likert_5|choice_with_detail","allowed_values":[]}]}'
    ].join("\n");
    const requestedTimeout = options?.timeoutMs ?? Number(process.env.INQUIRY_TIMEOUT_MS || "60000");
    // Prime + slow models need large ceilings; actual wall time is bounded by the caller's timeoutMs / INQUIRY_BUDGET_MS.
    const maxInquiryMs = provider.name === "prime_intellect" ? 900000 : 45000;
    const boundedTimeout = Math.max(8000, Math.min(requestedTimeout, maxInquiryMs));
    const configuredMaxTokens = parseOptionalPositiveInt(process.env.INQUIRY_MAX_TOKENS);
    const request = {
      system: provider.name === "prime_intellect" ? primeSystemPrompt : `${systemPrompt}\n\n${schemaInstruction}`,
      user: provider.name === "prime_intellect" ? primeUserPrompt : userPrompt,
      schema: INQUIRY_SCHEMA as Record<string, unknown>,
      model,
      temperature: options?.temperature ?? 0.35,
      timeout_ms: boundedTimeout
    } as const;
    const response = await provider.generateJSON(
      configuredMaxTokens
        ? { ...request, max_tokens: configuredMaxTokens }
        : request
    );

    const payload = response.json;
    const result =
      payload && typeof payload === "object"
        ? (payload as { questions?: InquiryQuestion[] })
        : {};
    let questions: InquiryQuestion[] = Array.isArray(result.questions) ? result.questions : [];

    // Normalize count instead of hard-failing to deterministic fallback.
    if (questions.length > maxQuestions) {
      questions = questions.slice(0, maxQuestions);
    }

    const allowedAnswerTypes = new Set([
      "choice",
      "multi_choice",
      "number",
      "date",
      "likert_5",
      "choice_with_detail"
    ]);

    const focus = input.query.trim().slice(0, 120) || "this decision";
    const normalized: InquiryQuestion[] = [];
    for (let idx = 0; idx < questions.length; idx++) {
      const q = questions[idx];
      if (!q) {
        continue;
      }
      const candidateQuestion =
        (typeof q.question === "string" && q.question.trim()) ||
        // Tolerate accidental schema drift from compatible providers.
        (typeof (q as unknown as { text?: unknown }).text === "string" &&
          (q as unknown as { text: string }).text.trim()) ||
        "";
      if (!candidateQuestion) {
        continue;
      }
      const at = allowedAnswerTypes.has(q.answer_type) ? q.answer_type : "choice_with_detail";
      const values = Array.isArray(q.allowed_values) ? q.allowed_values : [];
      const includeOther = values.some((v) => /other|custom|something else/i.test(v));
      const normalizedValues =
        at === "choice" || at === "multi_choice" || at === "choice_with_detail"
          ? values.length >= 2
            ? (includeOther ? values : [...values, "Other (type your own)"])
            : ["Option A", "Option B", "Other (type your own)"]
          : values;
      normalized.push({
        q_id:
          typeof q.q_id === "string" && /^q_[a-z0-9_]+$/i.test(q.q_id)
            ? q.q_id.toLowerCase()
            : `q_generated_${idx + 1}`,
        question: candidateQuestion,
        rationale:
          typeof q.rationale === "string" && q.rationale.trim().length > 0
            ? q.rationale
            : `This clarifies a decision-critical variable for "${focus}".`,
        answer_type: at,
        allowed_values: normalizedValues
      });
    }

    const sharpFiltered = normalized.filter((q) => isQuestionSharp(q, input.query));
    const candidatePool =
      sharpFiltered.length > 0 ? sharpFiltered : normalized;
    if (candidatePool.length === 0) {
      throw new Error("Inquiry model returned no usable questions");
    }

    const constrained = capQuestionsNoSynthetic(candidatePool, maxQuestions);
    const withHotTake = ensureHotTakePresence(constrained, input.query, maxQuestions, false);
    const relevant = enforcePromptRelevance(withHotTake, input.query);
    const ordered = sortInquiryQuestionsByLeverage(relevant).slice(0, maxQuestions);

    return {
      questions: ordered,
      fallback_used: false
    };
  } catch (error) {
    console.error("Failed to generate inquiry questions with LLM:", error);
    const fallbackRelevant = enforcePromptRelevance(
      applyQuestionConstraints(buildDeterministicInquiryQuestions(input.query), minQuestions, maxQuestions),
      input.query
    );
    return {
      questions: sortInquiryQuestionsByLeverage(fallbackRelevant).slice(0, maxQuestions),
      fallback_used: true
    };
  }
}
