/**
 * Inquiry (clarifying questions) logic.
 */

/**
 * Generate 3-6 clarifying questions (stub implementation).
 */
export function generateQuestions(): Array<{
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
