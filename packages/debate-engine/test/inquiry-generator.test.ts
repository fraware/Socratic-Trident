/**
 * Tests for inquiry question generator.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { generateInquiryQuestions } from "../src/inquiry-generator.js";
import type { InquiryGeneratorInput } from "../src/inquiry-generator.js";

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
      expect(result.questions.length).toBeLessThanOrEqual(7);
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
        expect(["text", "choice", "multi_choice", "number", "date"]).toContain(
          question.answer_type
        );

        // If answer_type is choice or multi_choice, allowed_values should be present
        if (question.answer_type === "choice" || question.answer_type === "multi_choice") {
          expect(question.allowed_values).toBeDefined();
          expect(question.allowed_values!.length).toBeGreaterThanOrEqual(2);
        }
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
});
