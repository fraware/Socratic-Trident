/**
 * Socratic Trident Product Contracts
 * Runtime assertions to enforce the three non-negotiable product guarantees
 * 
 * 1. Ask-before-answer: Users must complete inquiry gate before debate runs
 * 2. Default dissent: Every query produces ≥2 opposed positions
 * 3. Verifiable receipts: Every debate returns cryptographically verifiable artifacts
 */

import type {
  InquiryQuestion,
  InquiryAnswer,
  Position,
  ResponseBundle,
  CommitReceipt,
} from "./types";

// ============================================
// Contract Error Types
// ============================================

export class ContractViolationError extends Error {
  constructor(
    public readonly contract: "INQUIRY_GATE" | "DEFAULT_DISSENT" | "VERIFIABLE_RECEIPT",
    message: string
  ) {
    super(`[${contract}] ${message}`);
    this.name = "ContractViolationError";
  }
}

// ============================================
// Contract #1: Ask-Before-Answer (Inquiry Gate)
// ============================================

/**
 * Normalize a question to extract its ID
 */
function getQuestionId(q: InquiryQuestion): string {
  return q.id || q.q_id || "";
}

/** Body text as shown in API responses (uses `text` from inquiry.ts). */
export function getInquiryQuestionBodyText(q: InquiryQuestion): string {
  const t = q.prompt || q.question || (typeof q.text === "string" ? q.text : "");
  return (t || "").trim() || "this question";
}

function getAnswerTypeRaw(q: InquiryQuestion): string {
  const t = q.answer_type;
  return typeof t === "string" ? t : "text";
}

function isOtherChoice(value: string): boolean {
  return /\bother\b|\bcustom\b|something else/i.test(value);
}

/** Whether the stored answer string satisfies the question type (required path). */
export function isInquiryAnswerSatisfied(q: InquiryQuestion, raw: string | undefined): boolean {
  const v = (raw ?? "").trim();
  if (!v) return false;
  const at = getAnswerTypeRaw(q);
  if (at === "multi_choice") {
    return v.split("||").some((s) => s.trim().length > 0);
  }
  if (at === "choice_with_detail") {
    try {
      const o = JSON.parse(v) as { c?: unknown; d?: unknown };
      if (!(typeof o.c === "string" && o.c.trim().length > 0)) return false;
      if (isOtherChoice(o.c)) {
        return typeof o.d === "string" && o.d.trim().length > 0;
      }
      return true;
    } catch {
      return false;
    }
  }
  if (at === "number") {
    return !Number.isNaN(Number(v));
  }
  if (at === "date") {
    return v.length >= 4;
  }
  if (at === "likert_5") {
    return /^[1-5]$/.test(v) || v.length > 0;
  }
  return true;
}

/**
 * Check if a question is required
 */
function isRequired(q: InquiryQuestion): boolean {
  return q.required !== false;
}

/**
 * Assert that all required inquiry questions have been answered
 * @throws ContractViolationError if required questions are unanswered
 */
export function assertInquiryComplete(
  questions: InquiryQuestion[],
  answers: Record<string, string> | InquiryAnswer[]
): void {
  // Normalize answers to a lookup map
  const answerMap: Record<string, string> = Array.isArray(answers)
    ? answers.reduce((acc, a) => ({ ...acc, [a.q_id]: a.answer }), {})
    : answers;

  const requiredQuestions = questions.filter(isRequired);
  const unanswered = requiredQuestions.filter((q) => {
    const id = getQuestionId(q);
    if (!id) return true;
    return !isInquiryAnswerSatisfied(q, answerMap[id]);
  });

  if (unanswered.length > 0) {
    const ids = unanswered.map(getQuestionId).join(", ");
    throw new ContractViolationError(
      "INQUIRY_GATE",
      `${unanswered.length} required question(s) unanswered: [${ids}]`
    );
  }
}

/** User-facing summary for toasts (short labels for unanswered required questions). */
export function getInquiryIncompleteSummary(
  questions: InquiryQuestion[],
  answers: Record<string, string> | InquiryAnswer[]
): string {
  const answerMap: Record<string, string> = Array.isArray(answers)
    ? answers.reduce((acc, a) => ({ ...acc, [a.q_id]: a.answer }), {})
    : answers;

  const requiredQuestions = questions.filter(isRequired);
  const unanswered = requiredQuestions.filter((q) => {
    const id = getQuestionId(q);
    if (!id) return true;
    return !isInquiryAnswerSatisfied(q, answerMap[id]);
  });

  if (unanswered.length === 0) return "";

  const labels = unanswered.map((q) => {
    const body = getInquiryQuestionBodyText(q);
    const short = body.length > 48 ? `${body.slice(0, 45)}…` : body;
    return short;
  });

  const n = unanswered.length;
  const list =
    labels.length <= 2
      ? labels.join(" and ")
      : `${labels.slice(0, 2).join(", ")} and ${n - 2} more`;

  return `${n} required ${n === 1 ? "answer" : "answers"} left — ${list}`;
}

/**
 * Check if inquiry is complete without throwing
 */
export function isInquiryComplete(
  questions: InquiryQuestion[],
  answers: Record<string, string> | InquiryAnswer[]
): boolean {
  try {
    assertInquiryComplete(questions, answers);
    return true;
  } catch {
    return false;
  }
}

/**
 * Get count of unanswered required questions
 */
export function getUnansweredCount(
  questions: InquiryQuestion[],
  answers: Record<string, string> | InquiryAnswer[]
): { answered: number; required: number; total: number } {
  const answerMap: Record<string, string> = Array.isArray(answers)
    ? answers.reduce((acc, a) => ({ ...acc, [a.q_id]: a.answer }), {})
    : answers;

  const requiredQuestions = questions.filter(isRequired);
  const answered = requiredQuestions.filter((q) => {
    const id = getQuestionId(q);
    return id && isInquiryAnswerSatisfied(q, answerMap[id]);
  }).length;

  return {
    answered,
    required: requiredQuestions.length,
    total: questions.length,
  };
}

// ============================================
// Contract #2: Default Dissent (≥2 Positions)
// ============================================

/**
 * Minimum number of positions required for a valid debate
 */
export const MIN_POSITIONS = 2;

/**
 * Assert that the debate output contains at least 2 opposing positions
 * @throws ContractViolationError if fewer than 2 positions are present
 */
export function assertDefaultDissent(positions: Position[] | undefined): void {
  if (!positions || !Array.isArray(positions)) {
    throw new ContractViolationError(
      "DEFAULT_DISSENT",
      "No positions array in debate output"
    );
  }

  if (positions.length < MIN_POSITIONS) {
    throw new ContractViolationError(
      "DEFAULT_DISSENT",
      `Debate must contain at least ${MIN_POSITIONS} positions, got ${positions.length}`
    );
  }

  // Check for stance diversity (at least 2 different stances)
  const stances = new Set(positions.map((p) => p.stance?.toLowerCase()));
  if (stances.size < 2) {
    throw new ContractViolationError(
      "DEFAULT_DISSENT",
      `Positions must represent at least 2 different stances, got ${stances.size}`
    );
  }
}

/**
 * Check if default dissent is satisfied without throwing
 */
export function hasDefaultDissent(positions: Position[] | undefined): boolean {
  try {
    assertDefaultDissent(positions);
    return true;
  } catch {
    return false;
  }
}

// ============================================
// Contract #3: Verifiable Receipts
// ============================================

/**
 * Assert that the debate response contains valid bundle and receipt
 * @throws ContractViolationError if artifacts are missing or malformed
 */
export function assertVerifiableReceipt(
  bundle: ResponseBundle | undefined | null,
  receipt: CommitReceipt | undefined | null
): void {
  if (!bundle) {
    throw new ContractViolationError(
      "VERIFIABLE_RECEIPT",
      "Missing response bundle"
    );
  }

  if (!receipt) {
    throw new ContractViolationError(
      "VERIFIABLE_RECEIPT",
      "Missing commit receipt"
    );
  }

  // Verify required receipt fields
  if (!receipt.commit_id) {
    throw new ContractViolationError(
      "VERIFIABLE_RECEIPT",
      "Receipt missing commit_id"
    );
  }

  // Verify bundle has session reference
  if (!bundle.session_id) {
    throw new ContractViolationError(
      "VERIFIABLE_RECEIPT",
      "Bundle missing session_id"
    );
  }

  // If bundle has commitment, verify hash exists
  if (bundle.commitment && !bundle.commitment.bundle_hash) {
    throw new ContractViolationError(
      "VERIFIABLE_RECEIPT",
      "Bundle commitment missing bundle_hash"
    );
  }
}

/**
 * Check if response has verifiable receipt without throwing
 */
export function hasVerifiableReceipt(
  bundle: ResponseBundle | undefined | null,
  receipt: CommitReceipt | undefined | null
): boolean {
  try {
    assertVerifiableReceipt(bundle, receipt);
    return true;
  } catch {
    return false;
  }
}

// ============================================
// Combined Contract Validation
// ============================================

export interface ContractValidationResult {
  valid: boolean;
  violations: ContractViolationError[];
}

/**
 * Validate all contracts for a complete debate response.
 * 
 * Note: This function only validates the three core contracts:
 * 1. Inquiry Gate (checked separately during inquiry flow)
 * 2. Default Dissent (≥2 positions)
 * 3. Verifiable Receipt (bundle + receipt)
 * 
 * Optional fields like tournament and rounds are NOT validated here.
 * UI components degrade gracefully when these fields are missing.
 */
export function validateDebateContracts(
  bundle: ResponseBundle | undefined | null,
  receipt: CommitReceipt | undefined | null
): ContractValidationResult {
  const violations: ContractViolationError[] = [];

  // Check verifiable receipt
  try {
    assertVerifiableReceipt(bundle, receipt);
  } catch (e) {
    if (e instanceof ContractViolationError) {
      violations.push(e);
    }
  }

  // Check default dissent
  if (bundle) {
    const positions =
      bundle.debate?.debate_output?.positions || bundle.positions;
    try {
      assertDefaultDissent(positions);
    } catch (e) {
      if (e instanceof ContractViolationError) {
        violations.push(e);
      }
    }
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}
