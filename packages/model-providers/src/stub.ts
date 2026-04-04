/**
 * Stub provider for testing (returns mock responses).
 */

import type {
  ModelProvider,
  GenerateJSONOptions,
  GenerateTextOptions,
  ProviderResponse
} from "./types.js";

export class StubProvider implements ModelProvider {
  readonly name = "stub";
  readonly supportsStructuredOutputs = true;

  async generateJSON(options: GenerateJSONOptions): Promise<ProviderResponse> {
    const startTime = Date.now();

    // Generate deterministic mock JSON based on expected schema shape.
    const mockJson = this.generateMockJSON(options.schema, options.user);

    const latency_ms = Date.now() - startTime;

    return {
      json: mockJson,
      raw: { stub: true },
      latency_ms,
      provider: this.name,
      model: options.model,
      repairs: 0
    };
  }

  async generateText(options: GenerateTextOptions): Promise<ProviderResponse> {
    const startTime = Date.now();

    const mockText = "{}";

    const latency_ms = Date.now() - startTime;

    return {
      text: mockText,
      raw: { stub: true },
      latency_ms,
      provider: this.name,
      model: options.model,
      repairs: 0
    };
  }

  private generateMockJSON(schema: Record<string, unknown>, userPrompt: string): unknown {
    const schemaObj = schema as { properties?: Record<string, unknown> };
    const properties = schemaObj.properties || {};

    if ("stance_id" in properties && "steelman" in properties) {
      const stance = userPrompt.includes("DEVILS_ADVOCATE") ? "DEVILS_ADVOCATE" : "PROPONENT";
      return {
        stance_id: `stance_${stance.toLowerCase()}`,
        stance,
        model_ref: { provider: "stub", model: "stub-model", version: null },
        thesis: `Mock thesis for ${stance}`,
        steelman: {
          argument_md:
            "Mock argument body with enough characters for substance validation checks to pass.",
          key_claims: [
            {
              claim_id: `claim_${stance.toLowerCase()}_1`,
              text: "Mock claim with enough text for substance validation.",
              type: "factual",
              strength: "medium",
              supported_by: [],
              attacked_by: [],
              assumptions: ["Mock assumption"],
              uncertainty_note: null
            }
          ],
          best_supporting_evidence: []
        },
        vulnerabilities: {
          best_counterarguments: ["Mock counterargument"],
          disconfirming_evidence_needed: [],
          known_failure_modes: []
        },
        evidence: [],
        confidence: { overall: 3, calibration_note: "Mock confidence" },
        safety: { policy_flags: [] }
      };
    }

    if ("common_ground" in properties && "decision_surface" in properties) {
      return {
        common_ground: ["Mock common ground"],
        cruxes: [
          {
            hinge_id: "hinge_1",
            description: "Mock hinge",
            which_evidence_would_move: [],
            which_assumptions_drive: []
          }
        ],
        recommended_next_questions: ["Mock next question"],
        decision_surface: {
          if_assumption_A_then: "Outcome A",
          if_assumption_not_A_then: "Outcome B"
        },
        minimal_answer: "Mock minimal answer"
      };
    }

    if ("critique_id" in properties && "key_criticisms" in properties) {
      return {
        critique_id: "critique_1",
        critic_stance_id: "PROPONENT",
        target_stance_id: "DEVILS_ADVOCATE",
        summary: "Mock critique",
        key_criticisms: [
          {
            criticism_id: "crit_1",
            text: "Mock criticism",
            type: "weak_reasoning",
            severity: "medium",
            evidence_cited: []
          }
        ],
        suggested_improvements: ["Mock improvement"],
        model_ref: { provider: "stub", model: "stub-model", version: null }
      };
    }

    if ("questions" in properties) {
      return {
        questions: [
          {
            q_id: "q_scope",
            question: "What scope should this analysis use?",
            rationale: "Scope constraints improve relevance and reduce ambiguity in generated outputs.",
            answer_type: "text",
            allowed_values: []
          },
          {
            q_id: "q_tradeoff",
            question: "Which tradeoff matters most for this decision?",
            rationale: "Clarifying priorities helps produce a more decision-useful argument structure.",
            answer_type: "choice",
            allowed_values: ["cost", "speed", "quality", "risk"]
          },
          {
            q_id: "q_horizon",
            question: "What time horizon should be evaluated?",
            rationale: "Time horizon often changes which options are optimal in policy-like decisions.",
            answer_type: "text",
            allowed_values: []
          }
        ]
      };
    }

    if ("winner" in properties && "confidence" in properties) {
      return {
        winner: "a",
        confidence: 0.7,
        rationale: "Mock pairwise result"
      };
    }

    return {};
  }
}
