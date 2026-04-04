/**
 * Model call interface (stubbed for now).
 */

export interface ModelCallOptions {
  provider: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
}

export interface ModelResponse {
  content: string;
  latency_ms: number;
  provider: string;
  model: string;
}

/**
 * Legacy stub used only when schema repair runs without a `modelProvider`
 * (e.g. unit tests). Production repair paths use `RepairModelOptions.modelProvider`.
 */
export async function callModel(options: ModelCallOptions): Promise<ModelResponse> {
  const startTime = Date.now();

  // Stub: return mock JSON based on stance
  // In production, this would call the actual model API
  const mockResponse = generateMockResponse(options);

  const latency_ms = Date.now() - startTime;

  return {
    content: mockResponse,
    latency_ms,
    provider: options.provider,
    model: options.model
  };
}

/**
 * Generate mock response for testing.
 */
function generateMockResponse(options: ModelCallOptions): string {
  // Extract stance from user prompt if present
  const stanceMatch = options.userPrompt.match(/stance[:\s]+"?(\w+)"?/i) ||
    options.userPrompt.match(/PROPONENT|DEVILS_ADVOCATE/i);
  const stance = stanceMatch ? (stanceMatch[1] || stanceMatch[0]) : "PROPONENT";

  // Return mock JSON based on stance
  if (stance.includes("PROPONENT") || stance === "PROPONENT") {
    return JSON.stringify({
      stance_id: "stance_PROPONENT_001",
      stance: "PROPONENT",
      model_ref: {
        provider: options.provider,
        model: options.model
      },
      thesis: "Mock proponent thesis: The proposed action is justified based on available evidence.",
      steelman: {
        argument_md: "Mock argument supporting the thesis.",
        key_claims: [
          {
            claim_id: "c_001",
            text: "Mock factual claim",
            type: "factual",
            strength: "medium",
            supported_by: [],
            attacked_by: [],
            assumptions: ["Mock assumption"],
            uncertainty_note: "Mock uncertainty note"
          }
        ],
        best_supporting_evidence: []
      },
      vulnerabilities: {
        best_counterarguments: [
          "Mock counterargument one with enough characters.",
          "Mock counterargument two with enough characters."
        ],
        disconfirming_evidence_needed: ["Mock evidence"],
        known_failure_modes: ["Mock failure mode"]
      },
      evidence: [],
      confidence: {
        overall: 3,
        calibration_note: "Mock calibration note"
      },
      safety: {
        policy_flags: []
      }
    });
  } else {
    return JSON.stringify({
      stance_id: "stance_DEVILS_ADVOCATE_001",
      stance: "DEVILS_ADVOCATE",
      model_ref: {
        provider: options.provider,
        model: options.model
      },
      thesis: "Mock devil's advocate thesis: The proposed action has significant risks.",
      steelman: {
        argument_md: "Mock argument against the thesis.",
        key_claims: [
          {
            claim_id: "c_002",
            text: "Mock counterclaim",
            type: "factual",
            strength: "medium",
            supported_by: [],
            attacked_by: [],
            assumptions: ["Mock assumption"],
            uncertainty_note: "Mock uncertainty note"
          }
        ],
        best_supporting_evidence: []
      },
      vulnerabilities: {
        best_counterarguments: [
          "Mock devil counterargument one with enough characters.",
          "Mock devil counterargument two with enough characters."
        ],
        disconfirming_evidence_needed: ["Mock evidence"],
        known_failure_modes: ["Mock failure mode"]
      },
      evidence: [],
      confidence: {
        overall: 3,
        calibration_note: "Mock calibration note"
      },
      safety: {
        policy_flags: []
      }
    });
  }
}

/**
 * Parse JSON from model response, handling markdown code blocks.
 */
export function parseModelResponse(response: string): unknown {
  // Try to extract JSON from markdown code blocks
  const jsonMatch = response.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/);
  if (jsonMatch && jsonMatch[1]) {
    return JSON.parse(jsonMatch[1]);
  }

  // Try to find JSON object directly
  const jsonObjectMatch = response.match(/\{[\s\S]*\}/);
  if (jsonObjectMatch && jsonObjectMatch[0]) {
    return JSON.parse(jsonObjectMatch[0]);
  }

  throw new Error("No valid JSON found in model response");
}
