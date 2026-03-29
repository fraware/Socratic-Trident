/**
 * Tests for inquiry question generator.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { generateInquiryQuestions } from "../src/inquiry-generator.js";
import type { InquiryGeneratorInput } from "../src/inquiry-generator.js";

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

function hasQueryGrounding(question: string, query: string): boolean {
  const qTokens = new Set(tokenize(query));
  if (qTokens.size === 0) return true;
  const questionTokens = tokenize(question);
  return questionTokens.some((t) => qTokens.has(t));
}

function getQuerySignatureTerms(query: string): string[] {
  const genericPolicyWords = new Set([
    "policy", "decision", "recommendation", "approach", "strategy", "program", "public", "good"
  ]);
  const tokens = tokenize(query).filter((t) => !genericPolicyWords.has(t));
  // Favor more specific terms (longer tokens) to reduce false positives.
  return [...new Set(tokens)].sort((a, b) => b.length - a.length).slice(0, 6);
}

function hasStrongGrounding(text: string, query: string): boolean {
  if (hasQueryGrounding(text, query)) return true;
  const lower = text.toLowerCase();
  const signature = getQuerySignatureTerms(query);
  if (signature.length === 0) return false;
  return signature.some((term) => lower.includes(term));
}

describe("inquiry generator", () => {
  const originalUseRealModels = process.env.USE_REAL_MODELS;
  const originalModelProvider = process.env.MODEL_PROVIDER;
  const originalModelName = process.env.MODEL_NAME;

  beforeEach(() => {
    // Reset environment variables
    delete process.env.USE_REAL_MODELS;
    delete process.env.MODEL_PROVIDER;
    delete process.env.MODEL_NAME;
  });

  afterEach(() => {
    // Restore original environment variables
    if (originalUseRealModels !== undefined) {
      process.env.USE_REAL_MODELS = originalUseRealModels;
    }
    if (originalModelProvider !== undefined) {
      process.env.MODEL_PROVIDER = originalModelProvider;
    }
    if (originalModelName !== undefined) {
      process.env.MODEL_NAME = originalModelName;
    }
  });

  describe("fallback behavior", () => {
    it("returns fallback questions when USE_REAL_MODELS is not set", async () => {
      const input: InquiryGeneratorInput = {
        query: "Should government fund X as a public good?"
      };

      const result = await generateInquiryQuestions(input);

      expect(result.fallback_used).toBe(true);
      expect(result.questions.length).toBeGreaterThanOrEqual(3);
      expect(result.questions.length).toBeLessThanOrEqual(5);
      expect(result.questions[0]).toHaveProperty("q_id");
      expect(result.questions[0]).toHaveProperty("question");
      expect(result.questions[0]).toHaveProperty("rationale");
      expect(result.questions[0]).toHaveProperty("answer_type");
    });

    it("returns fallback questions when USE_REAL_MODELS=false", async () => {
      process.env.USE_REAL_MODELS = "false";

      const input: InquiryGeneratorInput = {
        query: "Should government fund X as a public good?"
      };

      const result = await generateInquiryQuestions(input);

      expect(result.fallback_used).toBe(true);
      expect(result.questions.length).toBeGreaterThanOrEqual(3);
    });

    it("returns fallback questions on error", async () => {
      process.env.USE_REAL_MODELS = "true";
      process.env.MODEL_PROVIDER = "invalid-provider";

      const input: InquiryGeneratorInput = {
        query: "Should government fund X as a public good?"
      };

      const result = await generateInquiryQuestions(input);

      expect(result.fallback_used).toBe(true);
      expect(result.questions.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe("schema validation", () => {
    it("fallback questions match schema requirements", async () => {
      const input: InquiryGeneratorInput = {
        query: "Test query"
      };

      const result = await generateInquiryQuestions(input);

      // All questions should have required fields
      for (const question of result.questions) {
        expect(question.q_id).toBeDefined();
        expect(question.q_id).toMatch(/^q_[a-z0-9_]+$/);
        expect(question.question).toBeDefined();
        expect(question.question.length).toBeGreaterThanOrEqual(10);
        expect(question.rationale).toBeDefined();
        expect(question.rationale.length).toBeGreaterThanOrEqual(20);
        expect(question.answer_type).toBeDefined();
        expect(
          [
            "choice",
            "multi_choice",
            "number",
            "date",
            "likert_5",
            "choice_with_detail"
          ]
        ).toContain(question.answer_type);

        // If answer_type is choice or multi_choice, allowed_values should be present
        if (
          question.answer_type === "choice" ||
          question.answer_type === "multi_choice" ||
          question.answer_type === "choice_with_detail"
        ) {
          expect(question.allowed_values).toBeDefined();
          expect(question.allowed_values!.length).toBeGreaterThanOrEqual(2);
        }
      }
    });

    it("fallback questions are option-first (no free-form text type)", async () => {
      const input: InquiryGeneratorInput = {
        query: "Test query"
      };
      const result = await generateInquiryQuestions(input);
      for (const question of result.questions) {
        expect(question.answer_type).not.toBe("text");
      }
    });

    it("respects min_questions constraint", async () => {
      const input: InquiryGeneratorInput = {
        query: "Test query",
        constraints: {
          min_questions: 5
        }
      };

      const result = await generateInquiryQuestions(input);

      // Fallback should have at least 5 questions
      expect(result.questions.length).toBeGreaterThanOrEqual(5);
    });

    it("respects max_questions constraint", async () => {
      const input: InquiryGeneratorInput = {
        query: "Test query",
        constraints: {
          max_questions: 4
        }
      };

      const result = await generateInquiryQuestions(input);

      // Should not exceed max_questions
      expect(result.questions.length).toBeLessThanOrEqual(4);
    });
  });

  describe("question structure", () => {
    it("generates questions with unique q_ids", async () => {
      const input: InquiryGeneratorInput = {
        query: "Test query"
      };

      const result = await generateInquiryQuestions(input);

      const qIds = result.questions.map((q) => q.q_id);
      const uniqueIds = new Set(qIds);
      expect(uniqueIds.size).toBe(qIds.length);
    });

    it("generates questions with non-empty text", async () => {
      const input: InquiryGeneratorInput = {
        query: "Test query"
      };

      const result = await generateInquiryQuestions(input);

      for (const question of result.questions) {
        expect(question.question.trim().length).toBeGreaterThan(0);
        expect(question.rationale.trim().length).toBeGreaterThan(0);
      }
    });
  });

  describe("regression guards for generic/repetitive inquiry output", () => {
    it("fails if distinct prompts produce near-identical question sets", async () => {
      process.env.USE_REAL_MODELS = "false";

      const queryA =
        "Should New York City mandate congestion pricing for private vehicles in Manhattan below 60th Street?";
      const queryB =
        "Should a mid-size hospital replace night-shift triage with an AI-first intake model over the next 12 months?";

      const [resultA, resultB] = await Promise.all([
        generateInquiryQuestions({
          query: queryA,
          constraints: { min_questions: 5, max_questions: 5 }
        }),
        generateInquiryQuestions({
          query: queryB,
          constraints: { min_questions: 5, max_questions: 5 }
        })
      ]);

      const normalize = (s: string): string => s.toLowerCase().replace(/\s+/g, " ").trim();

      const setA = new Set(resultA.questions.map((q) => normalize(q.question)));
      const setB = new Set(resultB.questions.map((q) => normalize(q.question)));
      const intersection = [...setA].filter((q) => setB.has(q)).length;
      const union = new Set([...setA, ...setB]).size;
      const similarity = union > 0 ? intersection / union : 1;

      // Strict guard: if these ever collapse to mostly identical text, fail fast.
      expect(similarity).toBeLessThan(0.7);
    });

    it("keeps a hot-take stress test question in inquiry output", async () => {
      process.env.USE_REAL_MODELS = "false";

      const result = await generateInquiryQuestions({
        query: "Should schools replace homework with project-based assessments in STEM subjects?",
        constraints: { min_questions: 5, max_questions: 5 }
      });

      const hasHotTake = result.questions.some((q) =>
        /hot take|stress test|contrarian|flip/i.test(q.question)
      );

      expect(hasHotTake).toBe(true);
    });

    it("keeps every inquiry question grounded in the user's original prompt", async () => {
      process.env.USE_REAL_MODELS = "false";
      const query =
        "Should Los Angeles phase out gas-powered delivery vans by 2030 and subsidize electric fleet transitions for small businesses?";

      const result = await generateInquiryQuestions({
        query,
        constraints: { min_questions: 5, max_questions: 5 }
      });

      for (const q of result.questions) {
        expect(hasQueryGrounding(q.question, query)).toBe(true);
      }
    });

    it("keeps every rationale strongly grounded in the user's original prompt", async () => {
      process.env.USE_REAL_MODELS = "false";
      const query =
        "Should Barcelona require rooftop solar plus battery storage for all new commercial buildings by 2028?";

      const result = await generateInquiryQuestions({
        query,
        constraints: { min_questions: 5, max_questions: 5 }
      });

      for (const q of result.questions) {
        expect(hasStrongGrounding(q.rationale, query)).toBe(true);
      }
    });
  });
});
