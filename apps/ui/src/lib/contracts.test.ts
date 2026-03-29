import { describe, it, expect } from "vitest";
import {
  getInquiryIncompleteSummary,
  isInquiryAnswerSatisfied,
  assertInquiryComplete,
} from "./contracts";
import type { InquiryQuestion } from "./types";

describe("inquiry contracts", () => {
  it("getInquiryIncompleteSummary lists unanswered required", () => {
    const questions: InquiryQuestion[] = [
      { q_id: "q1", text: "What is your time horizon?", required: true, answer_type: "text" },
      { q_id: "q2", text: "Pick objective", required: true, answer_type: "choice", allowed_values: ["a", "b"] },
    ];
    const summary = getInquiryIncompleteSummary(questions, { q1: "", q2: "" });
    expect(summary).toMatch(/2 required/);
    expect(summary).toMatch(/time horizon/i);
    expect(summary).toMatch(/objective|Pick/i);
  });

  it("isInquiryAnswerSatisfied handles multi_choice", () => {
    const q: InquiryQuestion = { q_id: "m", text: "x", answer_type: "multi_choice", allowed_values: ["a", "b"] };
    expect(isInquiryAnswerSatisfied(q, "")).toBe(false);
    expect(isInquiryAnswerSatisfied(q, "a||b")).toBe(true);
  });

  it("isInquiryAnswerSatisfied handles choice_with_detail", () => {
    const q: InquiryQuestion = {
      q_id: "c",
      text: "x",
      answer_type: "choice_with_detail",
      allowed_values: ["opt1"],
    };
    expect(isInquiryAnswerSatisfied(q, '{"c":"","d":""}')).toBe(false);
    expect(isInquiryAnswerSatisfied(q, JSON.stringify({ c: "opt1", d: "" }))).toBe(true);
  });

  it("isInquiryAnswerSatisfied requires detail when 'other' is selected", () => {
    const q: InquiryQuestion = {
      q_id: "c2",
      text: "x",
      answer_type: "choice_with_detail",
      allowed_values: ["opt1", "Other (type your own)"],
    };
    expect(isInquiryAnswerSatisfied(q, JSON.stringify({ c: "Other (type your own)", d: "" }))).toBe(false);
    expect(isInquiryAnswerSatisfied(q, JSON.stringify({ c: "Other (type your own)", d: "custom answer" }))).toBe(true);
  });

  it("assertInquiryComplete passes when all required satisfied", () => {
    const questions: InquiryQuestion[] = [
      { q_id: "q1", text: "Q1?", required: true, answer_type: "text" },
    ];
    expect(() => assertInquiryComplete(questions, { q1: "ok" })).not.toThrow();
  });
});
