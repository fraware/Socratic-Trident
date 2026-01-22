/**
 * Main orchestrator for the Debate Engine pipeline.
 */

import { getPrompt, PROMPTS } from "@trident/prompts";
import { createProviderInstance, type ModelProvider, type ModelRunLock } from "@trident/model-providers";
import { flattenEvidencePack, type EvidencePack, type EvidenceRef } from "@trident/evidence-pack";
import { validateAndRepairPosition, validateAndRepairSynthesis } from "./repair.js";
import {
  checkEvidenceDisciplineForPositions,
  type EvidenceViolation
} from "./evidence-discipline.js";
import { positionSchema, synthesisSchema } from "./validation.js";
import type {
  DebateInput,
  DebateOutput,
  Position,
  Synthesis,
  Stance,
  DebateError,
  ArgumentGraph,
  DebateScorecard,
  DebateTrace,
  EvidenceItem
} from "./types.js";

export interface OrchestratorResult {
  success: boolean;
  output?: DebateOutput;
  error?: DebateError;
}

/**
 * Run the debate engine pipeline.
 */
export async function runDebate(input: DebateInput): Promise<OrchestratorResult> {
  const trace: DebateTrace = {
    errors: [],
    persona_calls: [],
    timings_ms: { total: 0 },
    truncation: []
  };

  const startTime = Date.now();

  // Helper to get provider/model for a stance
  const getProviderForStance = (stance: Stance): { provider: ModelProvider; model: string } => {
    // Check if there's a stance-specific provider mapping
    if (input.debate_config.stance_provider_map && input.debate_config.stance_provider_map[stance]) {
      const config = input.debate_config.stance_provider_map[stance];
      return {
        provider: createProviderInstance(config.provider),
        model: config.model
      };
    }

    // Fall back to model_pool[0] or default
    const modelConfig = input.debate_config.model_pool[0] || {
      provider: "stub",
      model: "stub-model",
      mode: "chat"
    };
    return {
      provider: createProviderInstance(modelConfig.provider),
      model: modelConfig.model
    };
  };

  // Get default provider/model for MODEL_RUN_LOCK (use first stance's provider or default)
  const defaultProviderConfig = getProviderForStance(input.debate_config.personas[0] || "PROPONENT");
  const modelRunLock: ModelRunLock = {
    provider: defaultProviderConfig.provider.name,
    model: defaultProviderConfig.model,
    temperature: 0.7,
    schema_mode: defaultProviderConfig.provider.supportsStructuredOutputs ? "structured_outputs" : "repair_loop",
    timestamp: new Date().toISOString()
  };

  // Store MODEL_RUN_LOCK in debate_config for bundle assembly
  input.debate_config.model_run_lock = modelRunLock;

  // Determine evidence strictness mode (default: "warn" for non-test, "log_only" for stub/fixture)
  const isStubMode = input.debate_config.model_pool[0]?.provider === "stub" ||
    process.env.USE_REAL_MODELS !== "true";
  const evidenceStrictness = input.debate_config.evidence_strictness ||
    (isStubMode ? "log_only" : "warn");

  try {
    // 1. Generate positions for each persona
    const positions: Position[] = [];
    const failedStances: string[] = [];

    for (const stance of input.debate_config.personas) {
      try {
        const position = await generatePosition(input, stance, trace, getProviderForStance);
        if (position) {
          positions.push(position);
        } else {
          failedStances.push(stance);
        }
      } catch (error) {
        trace.errors.push(`Failed to generate position for ${stance}: ${error instanceof Error ? error.message : String(error)}`);
        failedStances.push(stance);
      }
    }

    // Check if we have minimum positions
    if (positions.length < input.debate_config.min_positions) {
      return {
        success: false,
        error: {
          error: "Insufficient valid positions",
          details: [
            `Required: ${input.debate_config.min_positions}, Got: ${positions.length}`,
            `Failed stances: ${failedStances.join(", ")}`
          ],
          failed_positions: failedStances
        }
      };
    }

    // 2. Check evidence discipline
    // Use full EvidencePack structure if available (has provenance for decoy detection)
    // Otherwise fall back to evidence_pack_refs or legacy evidence_pack
    let evidencePackForCheck: EvidenceItem[] | EvidenceRef[];
    if (input.evidence_pack_full) {
      // Use full EvidencePack structure (preferred - has provenance.source for decoy detection)
      const flattened = flattenEvidencePack(input.evidence_pack_full);
      evidencePackForCheck = flattened;
    } else if (input.evidence_pack_refs && input.evidence_pack_refs.length > 0) {
      // Convert evidence_pack_refs to format expected by checker
      // Note: evidence_pack_refs doesn't include provenance, so we can't detect decoy citations
      // This is a limitation - ideally we'd pass the full EvidencePack structure
      evidencePackForCheck = input.evidence_pack_refs.map((ref) => ({
        evidence_id: ref.evidence_id,
        uri: ref.uri,
        title: ref.title ?? null,
        snippet: ref.snippet ?? null,
        retrieved_at: null,
        hash_of_content_or_snippet: ref.hash_of_content_or_snippet,
        provenance: {
          source: "manual" as const, // Default to manual for evidence_pack_refs (limitation)
          retrieved_by: null,
          retrieval_timestamp: null,
          confidence: null,
          provider: null,
          request_id: null
        }
      }));
    } else {
      // Use legacy evidence_pack format - pass EvidenceItem[] directly
      evidencePackForCheck = input.evidence_pack;
    }

    const evidenceCheck = checkEvidenceDisciplineForPositions(positions, evidencePackForCheck);

    // Handle violations based on strictness mode
    if (!evidenceCheck.valid) {
      trace.errors.push(`Evidence discipline violations: ${evidenceCheck.violations.length}`);

      // For hard_fail mode, attempt one repair pass, then fail if violations remain
      if (evidenceStrictness === "hard_fail") {
        // TODO: Implement repair pass (could regenerate positions with stricter prompts)
        // For now, fail immediately if violations exist
        return {
          success: false,
          error: {
            error: "Evidence discipline violations (hard_fail mode)",
            details: evidenceCheck.violations.map((v) => v.message)
          }
        };
      }
      // For log_only and warn modes, continue but attach violations to output
    }

    // 3. Generate synthesis
    let synthesis: Synthesis;
    try {
      const synthesisResult = await generateSynthesis(input, positions, trace, getProviderForStance);
      if (!synthesisResult) {
        return {
          success: false,
          error: {
            error: "Failed to generate synthesis",
            details: ["Synthesis generation failed after retries"]
          }
        };
      }
      synthesis = synthesisResult;
    } catch (error) {
      return {
        success: false,
        error: {
          error: "Synthesis generation error",
          details: [error instanceof Error ? error.message : String(error)]
        }
      };
    }

    // 4. Build argument graph (simplified for now)
    const argumentGraph = buildArgumentGraph(positions);

    // 5. Build scorecard (simplified for now)
    const scorecard = buildScorecard(positions);

    trace.timings_ms.total = Date.now() - startTime;

    // Log repair loop rate
    const totalRepairs = trace.persona_calls.reduce((sum, call) => sum + call.repairs, 0);
    const totalCalls = trace.persona_calls.length + 1; // +1 for synthesis
    const repairRate = totalCalls > 0 ? totalRepairs / totalCalls : 0;
    trace.repair_rate = repairRate;

    if (repairRate > 0) {
      console.log(`[Debate Engine] Repair loop rate: ${repairRate.toFixed(2)} repairs per call (total: ${totalRepairs} repairs, ${totalCalls} calls)`);
    } else {
      console.log(`[Debate Engine] No repair loops needed (Structured Outputs mode)`);
    }

    const output: DebateOutput = {
      debate_id: input.question_id || `deb_${Date.now()}`,
      positions,
      scorecard,
      synthesis,
      argument_graph: argumentGraph,
      trace
    };

    // Attach evidence violations if any (for log_only and warn modes)
    if (!evidenceCheck.valid && evidenceStrictness !== "hard_fail") {
      output.evidence_violations = evidenceCheck.violations;
    }

    return {
      success: true,
      output
    };
  } catch (error) {
    trace.errors.push(`Orchestrator error: ${error instanceof Error ? error.message : String(error)}`);
    trace.timings_ms.total = Date.now() - startTime;

    return {
      success: false,
      error: {
        error: "Debate engine failure",
        details: [error instanceof Error ? error.message : String(error)]
      }
    };
  }
}

/**
 * Generate a position for a given stance.
 */
async function generatePosition(
  input: DebateInput,
  stance: Stance,
  trace: DebateTrace,
  getProviderForStance: (stance: Stance) => { provider: ModelProvider; model: string }
): Promise<Position | null> {
  const { provider, model: modelName } = getProviderForStance(stance);

  // Get appropriate prompt template
  let promptTemplate: string;
  if (stance === "PROPONENT") {
    promptTemplate = getPrompt("STANCE_PROPONENT");
  } else if (stance === "DEVILS_ADVOCATE") {
    promptTemplate = getPrompt("STANCE_DEVILS_ADVOCATE");
  } else {
    // Use proponent template as fallback
    promptTemplate = getPrompt("STANCE_PROPONENT");
  }

  // Fill prompt template
  const userPrompt = promptTemplate
    .replace("{{USER_QUERY}}", input.user_query)
    .replace("{{CLARIFICATIONS_JSON}}", JSON.stringify(input.clarifications))
    .replace("{{EVIDENCE_POOL_JSON}}", JSON.stringify(input.evidence_pack));

  const systemPrompt = "You are Socratic Trident. Output valid JSON only.";

  const callStart = Date.now();
  let repairs = 0;

  try {
    let parsed: unknown;

    // Use Structured Outputs if supported, otherwise fall back to repair loop
    if (provider.supportsStructuredOutputs) {
      const response = await provider.generateJSON({
        system: systemPrompt,
        user: userPrompt,
        schema: positionSchema as Record<string, unknown>,
        model: modelName,
        temperature: input.debate_config.model_run_lock?.temperature ?? 0.7
      });

      parsed = response.json;
      repairs = response.repairs ?? 0;

      // Still validate (should pass with Structured Outputs)
      const validation = await validateAndRepairPosition(parsed, {
        provider: provider.name,
        model: modelName,
        systemPrompt,
        userPrompt
      });

      repairs += validation.repairAttempts;

      if (validation.success && validation.result) {
        trace.persona_calls.push({
          stance,
          provider: provider.name,
          model: modelName,
          latency_ms: response.latency_ms,
          repairs
        });

        return validation.result;
      } else {
        trace.errors.push(`Position validation failed for ${stance}: ${validation.errors.join(", ")}`);
        return null;
      }
    } else {
      // Fallback: use text generation + repair loop
      const response = await provider.generateText({
        system: systemPrompt,
        user: userPrompt,
        model: modelName,
        temperature: input.debate_config.model_run_lock?.temperature ?? 0.7
      });

      // Parse JSON from text response
      const jsonMatch = response.text?.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/) ||
        response.text?.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error("No valid JSON found in model response");
      }
      parsed = JSON.parse(jsonMatch[0] || jsonMatch[1] || "{}");

      const repairResult = await validateAndRepairPosition(parsed, {
        provider: provider.name,
        model: modelName,
        systemPrompt,
        userPrompt
      });

      repairs = repairResult.repairAttempts;

      if (repairResult.success && repairResult.result) {
        trace.persona_calls.push({
          stance,
          provider: provider.name,
          model: modelName,
          latency_ms: response.latency_ms,
          repairs
        });

        return repairResult.result;
      } else {
        trace.errors.push(`Position generation failed for ${stance}: ${repairResult.errors.join(", ")}`);
        return null;
      }
    }
  } catch (error) {
    trace.errors.push(`Model call failed for ${stance}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/**
 * Generate synthesis from positions.
 */
async function generateSynthesis(
  input: DebateInput,
  positions: Position[],
  trace: DebateTrace,
  getProviderForStance: (stance: Stance) => { provider: ModelProvider; model: string }
): Promise<Synthesis | null> {
  // Use first stance's provider for synthesis, or default
  const { provider, model: modelName } = getProviderForStance(input.debate_config.personas[0] || "PROPONENT");

  // Select prompt template based on synthesis_style
  const synthesisStyle = input.debate_config.synthesis_style || "crux_focused";
  let promptName: keyof typeof PROMPTS;
  switch (synthesisStyle) {
    case "minimal":
      promptName = "SYNTHESIS_MINIMAL";
      break;
    case "detailed":
      promptName = "SYNTHESIS_DETAILED";
      break;
    case "crux_focused":
    default:
      promptName = "SYNTHESIS_CRUX_FOCUSED";
      break;
  }
  const promptTemplate = getPrompt(promptName);

  // Build simplified scorecard for synthesis prompt
  const scorecard: DebateScorecard = {
    weights: {
      EVIDENCE_DENSITY: 1,
      STEELMAN_QUALITY: 1,
      ASSUMPTION_CLARITY: 1,
      CAUSAL_VALIDITY: 1,
      UNCERTAINTY_CALIBRATION: 1,
      DISSENT_VALUE: 1,
      FAITHFULNESS_TO_SOURCES: 1
    },
    position_scores: positions.map((p) => ({
      stance_id: p.stance_id,
      axes: {
        EVIDENCE_DENSITY: 50,
        STEELMAN_QUALITY: 50,
        ASSUMPTION_CLARITY: 50,
        CAUSAL_VALIDITY: 50,
        UNCERTAINTY_CALIBRATION: 50,
        DISSENT_VALUE: 50,
        FAITHFULNESS_TO_SOURCES: 50
      },
      notes: {
        EVIDENCE_DENSITY: "",
        STEELMAN_QUALITY: "",
        ASSUMPTION_CLARITY: "",
        CAUSAL_VALIDITY: "",
        UNCERTAINTY_CALIBRATION: "",
        DISSENT_VALUE: "",
        FAITHFULNESS_TO_SOURCES: ""
      },
      overall: 50
    })),
    selected_for_display: positions.map((p) => p.stance_id)
  };

  const userPrompt = promptTemplate
    .replace("{{USER_QUERY}}", input.user_query)
    .replace("{{CLARIFICATIONS_JSON}}", JSON.stringify(input.clarifications))
    .replace("{{POSITIONS_JSON}}", JSON.stringify(positions))
    .replace("{{SCORECARD_JSON}}", JSON.stringify(scorecard));

  const systemPrompt = "You are Socratic Trident's synthesis system. Output valid JSON only.";

  try {
    let parsed: unknown;

    // Use Structured Outputs if supported
    if (provider.supportsStructuredOutputs) {
      const response = await provider.generateJSON({
        system: systemPrompt,
        user: userPrompt,
        schema: synthesisSchema as Record<string, unknown>,
        model: modelName,
        temperature: input.debate_config.model_run_lock?.temperature ?? 0.7
      });

      parsed = response.json;

      // Still validate (should pass with Structured Outputs)
      const validation = await validateAndRepairSynthesis(parsed, {
        provider: provider.name,
        model: modelName,
        systemPrompt,
        userPrompt
      });

      if (validation.success && validation.result) {
        return validation.result;
      } else {
        trace.errors.push(`Synthesis validation failed: ${validation.errors.join(", ")}`);
        return null;
      }
    } else {
      // Fallback: use text generation + repair loop
      const response = await provider.generateText({
        system: systemPrompt,
        user: userPrompt,
        model: modelName,
        temperature: input.debate_config.model_run_lock?.temperature ?? 0.7
      });

      // Parse JSON from text response
      const jsonMatch = response.text?.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/) ||
        response.text?.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error("No valid JSON found in model response");
      }
      parsed = JSON.parse(jsonMatch[0] || jsonMatch[1] || "{}");

      const repairResult = await validateAndRepairSynthesis(parsed, {
        provider: provider.name,
        model: modelName,
        systemPrompt,
        userPrompt
      });

      if (repairResult.success && repairResult.result) {
        return repairResult.result;
      } else {
        trace.errors.push(`Synthesis generation failed: ${repairResult.errors.join(", ")}`);
        return null;
      }
    }
  } catch (error) {
    trace.errors.push(`Synthesis model call failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/**
 * Build argument graph from positions (simplified).
 */
function buildArgumentGraph(positions: Position[]): ArgumentGraph {
  const nodes: ArgumentGraph["nodes"] = [];
  const edges: ArgumentGraph["edges"] = [];

  for (const position of positions) {
    // Add claim nodes
    for (const claim of position.steelman.key_claims) {
      nodes.push({
        id: claim.claim_id,
        kind: "claim",
        claim,
        stance_id: position.stance_id
      });

      // Add support edges
      for (const evidenceId of claim.supported_by) {
        edges.push({
          from: evidenceId,
          to: claim.claim_id,
          kind: "cites"
        });
      }

      // Add attack edges
      for (const attackedId of claim.attacked_by) {
        edges.push({
          from: claim.claim_id,
          to: attackedId,
          kind: "attacks"
        });
      }
    }

    // Add evidence nodes
    for (const evidence of position.evidence) {
      nodes.push({
        id: evidence.evidence_id,
        kind: "evidence",
        evidence_id: evidence.evidence_id,
        stance_id: position.stance_id
      });
    }
  }

  return { nodes, edges };
}

/**
 * Build scorecard from positions (simplified).
 */
function buildScorecard(positions: Position[]): DebateScorecard {
  return {
    weights: {
      EVIDENCE_DENSITY: 1,
      STEELMAN_QUALITY: 1,
      ASSUMPTION_CLARITY: 1,
      CAUSAL_VALIDITY: 1,
      UNCERTAINTY_CALIBRATION: 1,
      DISSENT_VALUE: 1,
      FAITHFULNESS_TO_SOURCES: 1
    },
    position_scores: positions.map((p) => ({
      stance_id: p.stance_id,
      axes: {
        EVIDENCE_DENSITY: 50,
        STEELMAN_QUALITY: 50,
        ASSUMPTION_CLARITY: 50,
        CAUSAL_VALIDITY: 50,
        UNCERTAINTY_CALIBRATION: 50,
        DISSENT_VALUE: 50,
        FAITHFULNESS_TO_SOURCES: 50
      },
      notes: {
        EVIDENCE_DENSITY: "",
        STEELMAN_QUALITY: "",
        ASSUMPTION_CLARITY: "",
        CAUSAL_VALIDITY: "",
        UNCERTAINTY_CALIBRATION: "",
        DISSENT_VALUE: "",
        FAITHFULNESS_TO_SOURCES: ""
      },
      overall: 50
    })),
    selected_for_display: positions.map((p) => p.stance_id)
  };
}
