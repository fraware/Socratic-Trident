/**
 * Main orchestrator for the Debate Engine pipeline.
 */

import { getPrompt, PROMPTS } from "@trident/prompts";
import { createProviderInstance, type ModelProvider, type ModelRunLock } from "@trident/model-providers";
import { flattenEvidencePack, type EvidencePack, type EvidenceRef } from "@trident/evidence-pack";
import { validateAndRepairPosition, validateAndRepairSynthesis } from "./repair.js";
import {
  checkEvidenceDisciplineForPositions,
  checkEvidenceDisciplineForArgumentGraph,
  type EvidenceViolation,
  type EvidenceDisciplineResult,
  type EvidenceDisciplineError
} from "./evidence-discipline.js";
import { positionSchema, synthesisSchema, critiqueSchema, validateCritiqueSchema } from "./validation.js";
import { createRequire } from "node:module";
import { tournamentSelect, type TournamentMethod } from "@trident/judge";

const require = createRequire(import.meta.url);
const fastJsonPatch = require("fast-json-patch") as {
  compare: (tree1: object | unknown[], tree2: object | unknown[], invertible?: boolean) => JsonPatchOperation[];
};
type JsonPatchOperation = { op: string; path?: string; from?: string; value?: unknown };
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
  EvidenceItem,
  Critique,
  DebateRound,
  ClaimNode,
  EvidenceNode,
  CounterclaimNode,
  AssumptionNode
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
    truncation: [] // Will be populated if truncation occurs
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

  // Check if multi-round mode is enabled
  const multiRoundEnabled = process.env.DEBATE_MULTIROUND === "true";
  const rounds: DebateRound[] = [];
  
  // Get rounds configuration (prefer debate_config.rounds; fall back to legacy fields)
  const roundsConfig = input.debate_config.rounds;
  const maxRounds =
    roundsConfig?.max_rounds ??
    input.debate_config.max_rounds ??
    (multiRoundEnabled ? 2 : 1);
  const stopCondition =
    roundsConfig?.stop_condition ??
    input.debate_config.stop_condition;

  try {
    // 1. Generate positions for each persona (Round 1)
    const positions: Position[] = [];
    const failedStances: string[] = [];
    const round1Outputs: DebateRound["outputs"] = [];

    for (const stance of input.debate_config.personas) {
      // eslint-disable-next-line no-console
      console.log(`[DEBATE_ENGINE] Attempting to generate position for stance: ${stance}`);
      try {
        const position = await generatePosition(input, stance, trace, getProviderForStance);
        if (position) {
          // eslint-disable-next-line no-console
          console.log(`[DEBATE_ENGINE] Successfully generated position for ${stance}`);
          positions.push(position);
          if (multiRoundEnabled) {
            round1Outputs.push({
              stance_id: position.stance_id,
              output_type: "position",
              output: position
            });
          }
        } else {
          // eslint-disable-next-line no-console
          console.warn(`[DEBATE_ENGINE] generatePosition returned null for ${stance}`);
          failedStances.push(stance);
        }
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        const errorStack = error instanceof Error ? error.stack : undefined;
        trace.errors.push(`Failed to generate position for ${stance}: ${errorMsg}`);
        // eslint-disable-next-line no-console
        console.error(`[DEBATE_ENGINE] Position generation threw exception for ${stance}:`, errorMsg);
        if (errorStack) {
          // eslint-disable-next-line no-console
          console.error(`[DEBATE_ENGINE] Stack trace:`, errorStack);
        }
        failedStances.push(stance);
      }
    }

    // Record Round 1 if multi-round enabled
    if (multiRoundEnabled && round1Outputs.length > 0) {
      rounds.push({
        round_number: 1,
        round_type: "position_generation",
        timestamp: new Date().toISOString(),
        model_run_lock: modelRunLock,
        prompt_version: "stance-proponent.v1",
        outputs: round1Outputs
      });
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

    // 1.5. Cross-critique round (if multi-round enabled)
    let critiques: Critique[] = [];
    if (multiRoundEnabled && positions.length >= 2) {
      const round15Outputs: DebateRound["outputs"] = [];
      
      for (const criticPosition of positions) {
        // Each position critiques all other positions
        for (const targetPosition of positions) {
          if (criticPosition.stance_id === targetPosition.stance_id) {
            continue; // Skip self-critique
          }

          try {
            const critique = await generateCritique(
              input,
              criticPosition,
              targetPosition,
              trace,
              getProviderForStance
            );
            
            if (critique) {
              critiques.push(critique);
              round15Outputs.push({
                stance_id: critique.critic_stance_id,
                output_type: "critique",
                output: critique
              });

              // Check evidence discipline for critiques
              const critiqueEvidenceCheck = checkEvidenceDisciplineForCritique(
                critique,
                evidencePackForCheck
              );
              if (!critiqueEvidenceCheck.valid) {
                trace.errors.push(
                  `Critique evidence violations: ${critiqueEvidenceCheck.violations.length}`
                );
                if (evidenceStrictness === "hard_fail") {
                  return {
                    success: false,
                    error: {
                      error: "Critique evidence discipline violations (hard_fail mode)",
                      details: critiqueEvidenceCheck.violations.map((v) => v.message)
                    }
                  };
                }
              }
            }
          } catch (error) {
            trace.errors.push(
              `Failed to generate critique from ${criticPosition.stance_id} to ${targetPosition.stance_id}: ${error instanceof Error ? error.message : String(error)}`
            );
          }
        }
      }

      if (round15Outputs.length > 0) {
        rounds.push({
          round_number: 1.5,
          round_type: "critique",
          timestamp: new Date().toISOString(),
          model_run_lock: modelRunLock,
          prompt_version: "critique.v1",
          outputs: round15Outputs
        });
      }
    }

    // 2+. Revision rounds (if multi-round enabled) - iterate until stop condition
    let currentRound = 2;
    let previousPositions: Position[] = positions;
    let revisedPositions: Position[] = positions;
    let totalTokens = 0; // Track token usage for max_tokens stop condition
    
    while (multiRoundEnabled && critiques.length > 0 && currentRound <= maxRounds) {
      const roundOutputs: DebateRound["outputs"] = [];
      revisedPositions = [];

      for (const position of previousPositions) {
        // Get critiques targeting this position
        const positionCritiques = critiques.filter(
          (c) => c.target_stance_id === position.stance_id
        );

        if (positionCritiques.length > 0) {
          try {
            const revised = await generateRevision(
              input,
              position,
              positionCritiques,
              trace,
              getProviderForStance
            );

            if (revised) {
              revisedPositions.push(revised);
              roundOutputs.push({
                stance_id: revised.stance_id,
                output_type: "revision",
                output: revised
              });

              // Check evidence discipline for revised positions
              const revisedEvidenceCheck = checkEvidenceDisciplineForPositions(
                [revised],
                evidencePackForCheck
              );
              if (!revisedEvidenceCheck.valid) {
                trace.errors.push(
                  `Revised position evidence violations: ${revisedEvidenceCheck.violations.length}`
                );
                if (evidenceStrictness === "hard_fail") {
                  return {
                    success: false,
                    error: {
                      error: "Revised position evidence discipline violations (hard_fail mode)",
                      details: revisedEvidenceCheck.violations.map((v) => v.message)
                    }
                  };
                }
              }
            } else {
              // Fallback to original position if revision fails
              revisedPositions.push(position);
            }
          } catch (error) {
            trace.errors.push(
              `Failed to revise position ${position.stance_id}: ${error instanceof Error ? error.message : String(error)}`
            );
            // Fallback to original position
            revisedPositions.push(position);
          }
        } else {
          // No critiques, keep original position
          revisedPositions.push(position);
        }
      }

      if (roundOutputs.length > 0) {
        // Check stop conditions
        let stopReason: DebateRound["stop_reason"] | undefined;
        
        if (currentRound >= maxRounds) {
          stopReason = "max_rounds";
        } else if (stopCondition) {
          if (stopCondition.type === "no_material_changes") {
            // Check if positions have materially changed
            const hasMaterialChanges = checkMaterialChanges(previousPositions, revisedPositions, isStubMode);
            if (!hasMaterialChanges) {
              stopReason = "no_material_changes";
            }
          } else if (stopCondition.type === "convergence_threshold") {
            // Check convergence using similarity metric
            const similarity = computeSimilarity(
              previousPositions,
              revisedPositions,
              stopCondition.similarity_metric || "jaccard",
              isStubMode
            );
            const threshold = stopCondition.threshold ?? 0.95;
            if (similarity >= threshold) {
              stopReason = "convergence_threshold";
            }
          } else if (stopCondition.type === "max_tokens") {
            // Estimate token usage (simplified: count characters / 4)
            const roundTokens = estimateTokens(roundOutputs);
            totalTokens += roundTokens;
            const maxTokens = stopCondition.threshold ?? 100000;
            if (totalTokens >= maxTokens) {
              stopReason = "max_tokens";
            }
          }
        }

        // Record RFC6902 patch between rounds over a well-defined document.
        // Document shape: { positions: { [stance_id]: Position } }
        const prevDoc = buildPositionsDocument(previousPositions);
        const currDoc = buildPositionsDocument(revisedPositions);
        const roundPatches: JsonPatchOperation[] = fastJsonPatch.compare(prevDoc, currDoc) as JsonPatchOperation[];

        rounds.push({
          round_number: currentRound,
          round_type: "revision",
          timestamp: new Date().toISOString(),
          model_run_lock: modelRunLock,
          prompt_version: "revision.v1",
          outputs: roundOutputs,
          // Always include patches for revision rounds (may be empty if no changes).
          patches: roundPatches,
          ...(stopReason !== undefined ? { stop_reason: stopReason } : {})
        });

        // Stop if condition met
        if (stopReason) {
          break;
        }

        // Generate new critiques for next round
        const newCritiques: Critique[] = [];
        const critiqueOutputs: DebateRound["outputs"] = [];
        
        for (const criticPosition of revisedPositions) {
          for (const targetPosition of revisedPositions) {
            if (criticPosition.stance_id === targetPosition.stance_id) {
              continue;
            }

            try {
              const critique = await generateCritique(
                input,
                criticPosition,
                targetPosition,
                trace,
                getProviderForStance
              );
              
              if (critique) {
                newCritiques.push(critique);
                critiqueOutputs.push({
                  stance_id: critique.critic_stance_id,
                  output_type: "critique",
                  output: critique
                });
              }
            } catch (error) {
              trace.errors.push(
                `Failed to generate critique in round ${currentRound}: ${error instanceof Error ? error.message : String(error)}`
              );
            }
          }
        }

        critiques = newCritiques;
        previousPositions = revisedPositions;
        currentRound++;
      } else {
        // No revisions, stop
        break;
      }
    }

    // Use final revised positions for subsequent steps (copy first so we don't clear
    // the same array when revisedPositions === positions, e.g. when multi-round is skipped)
    const finalPositions = [...revisedPositions];
    positions.length = 0;
    positions.push(...finalPositions);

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
    const graphEvidenceCheck = checkEvidenceDisciplineForArgumentGraph(argumentGraph, evidencePackForCheck);

    // 5. Build scorecard (simplified for now)
    const scorecard = buildScorecard(positions);

    // 6. Run tournament selection if we have 2+ positions
    let tournamentResult: DebateOutput["tournament"] | undefined;
    if (positions.length >= 2) {
      const tournamentMethod: TournamentMethod = (input.debate_config as { tournament_method?: TournamentMethod })?.tournament_method || "round_robin_small_n";
      const tournamentK = (input.debate_config as { tournament_k?: number })?.tournament_k;
      
      const tournamentContext: Parameters<typeof tournamentSelect>[3] = {
        query: input.user_query,
        ...(input.evidence_pack_full
          ? {
              evidence_pack: {
                provided: input.evidence_pack_full.provided.map((e) => ({ evidence_id: e.evidence_id, provenance: { source: e.provenance.source } })),
                retrieved: input.evidence_pack_full.retrieved.map((e) => ({ evidence_id: e.evidence_id, provenance: { source: e.provenance.source } })),
                decoy: input.evidence_pack_full.decoy.map((e) => ({ evidence_id: e.evidence_id, provenance: { source: e.provenance.source } }))
              }
            }
          : {}),
        ...(input.clarifications ? { inquiry: { questions: [], answers: [] } } : {})
      };

      try {
        const tournament = await tournamentSelect(
          positions,
          tournamentK,
          tournamentMethod,
          tournamentContext,
          {
            useLLM: process.env.USE_REAL_MODELS === "true"
          }
        );

        // Convert tournament result to DebateOutput format
        tournamentResult = {
          version: "tournament.v1",
          method: tournament.method,
          rankings: tournament.rankings,
          matches: tournament.matches.map((match) => ({
            position_a_id: match.position_a_id,
            position_b_id: match.position_b_id,
            winner: match.winner,
            rationale: match.result.rationale,
            confidence: match.result.confidence,
            judge_metadata: match.result.judge_metadata
          })),
          metadata: tournament.metadata
        };
      } catch (error) {
        trace.errors.push(`Tournament selection failed: ${error instanceof Error ? error.message : String(error)}`);
        // Continue without tournament result
      }
    }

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

    // Attach rounds to trace
    if (multiRoundEnabled && rounds.length > 0) {
      trace.rounds = rounds;
    }

    const output: DebateOutput = {
      debate_id: input.question_id || `deb_${Date.now()}`,
      positions: [...positions],
      scorecard,
      synthesis,
      argument_graph: argumentGraph,
      trace
    };

    // Attach rounds to output (for bundle serialization)
    if (multiRoundEnabled && rounds.length > 0) {
      output.rounds = rounds;
    }

    // Attach evidence violations if any (for log_only and warn modes)
    // Combine position-level and graph-level violations
    const allViolations: EvidenceViolation[] = [];
    if (!evidenceCheck.valid && evidenceStrictness !== "hard_fail") {
      allViolations.push(...evidenceCheck.violations);
    }
    if (!graphEvidenceCheck.valid && evidenceStrictness !== "hard_fail") {
      allViolations.push(...graphEvidenceCheck.violations);
    }
    if (allViolations.length > 0) {
      output.evidence_violations = allViolations;
    }

    // Attach tournament result if available
    if (tournamentResult) {
      output.tournament = tournamentResult;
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
  // eslint-disable-next-line no-console
  console.log(`[DEBATE_ENGINE] Starting position generation for ${stance}`);
  
  let provider: ModelProvider;
  let modelName: string;
  try {
    const providerConfig = getProviderForStance(stance);
    provider = providerConfig.provider;
    modelName = providerConfig.model;
    // eslint-disable-next-line no-console
    console.log(`[DEBATE_ENGINE] Provider initialized: ${provider.name}, model: ${modelName}, supportsStructuredOutputs: ${provider.supportsStructuredOutputs}`);
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    // eslint-disable-next-line no-console
    console.error(`[DEBATE_ENGINE] Failed to get provider for ${stance}:`, errorMsg);
    trace.errors.push(`Failed to get provider for ${stance}: ${errorMsg}`);
    return null;
  }

  // Get appropriate prompt template
  let promptTemplate: string;
  try {
    if (stance === "PROPONENT") {
      promptTemplate = getPrompt("STANCE_PROPONENT");
    } else if (stance === "DEVILS_ADVOCATE") {
      promptTemplate = getPrompt("STANCE_DEVILS_ADVOCATE");
    } else {
      // Use proponent template as fallback
      promptTemplate = getPrompt("STANCE_PROPONENT");
    }
    // eslint-disable-next-line no-console
    console.log(`[DEBATE_ENGINE] Prompt template loaded for ${stance}, length: ${promptTemplate.length}`);
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    // eslint-disable-next-line no-console
    console.error(`[DEBATE_ENGINE] Failed to get prompt template for ${stance}:`, errorMsg);
    trace.errors.push(`Failed to get prompt template for ${stance}: ${errorMsg}`);
    return null;
  }

  // Fill prompt template
  let userPrompt: string;
  try {
    userPrompt = promptTemplate
      .replace("{{USER_QUERY}}", input.user_query)
      .replace("{{CLARIFICATIONS_JSON}}", JSON.stringify(input.clarifications))
      .replace("{{EVIDENCE_POOL_JSON}}", JSON.stringify(input.evidence_pack));
    // eslint-disable-next-line no-console
    console.log(`[DEBATE_ENGINE] Prompt filled for ${stance}, user prompt length: ${userPrompt.length}`);
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    // eslint-disable-next-line no-console
    console.error(`[DEBATE_ENGINE] Failed to fill prompt template for ${stance}:`, errorMsg);
    trace.errors.push(`Failed to fill prompt template for ${stance}: ${errorMsg}`);
    return null;
  }

  const systemPrompt = "You are Socratic Trident. Output valid JSON only.";

  const callStart = Date.now();
  let repairs = 0;

  try {
    let parsed: unknown;

    // Use Structured Outputs if supported, otherwise fall back to repair loop
    if (provider.supportsStructuredOutputs) {
      // eslint-disable-next-line no-console
      console.log(`[DEBATE_ENGINE] Calling ${provider.name} generateJSON for ${stance} with model ${modelName}`);
      let response;
      try {
        response = await provider.generateJSON({
          system: systemPrompt,
          user: userPrompt,
          schema: positionSchema as Record<string, unknown>,
          model: modelName,
          temperature: input.debate_config.model_run_lock?.temperature ?? 0.7
        });
      } catch (providerError) {
        const errorMsg = providerError instanceof Error ? providerError.message : String(providerError);
        const errorStack = providerError instanceof Error ? providerError.stack : undefined;
        // eslint-disable-next-line no-console
        console.error(`[DEBATE_ENGINE] Provider generateJSON failed for ${stance}:`, errorMsg);
        if (errorStack) {
          // eslint-disable-next-line no-console
          console.error(`[DEBATE_ENGINE] Provider error stack:`, errorStack);
        }
        throw providerError; // Re-throw to be caught by outer catch
      }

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
      // eslint-disable-next-line no-console
      console.log(`[DEBATE_ENGINE] Calling ${provider.name} generateText for ${stance} with model ${modelName}`);
      let response;
      try {
        response = await provider.generateText({
          system: systemPrompt,
          user: userPrompt,
          model: modelName,
          temperature: input.debate_config.model_run_lock?.temperature ?? 0.7
        });
      } catch (providerError) {
        const errorMsg = providerError instanceof Error ? providerError.message : String(providerError);
        const errorStack = providerError instanceof Error ? providerError.stack : undefined;
        // eslint-disable-next-line no-console
        console.error(`[DEBATE_ENGINE] Provider generateText failed for ${stance}:`, errorMsg);
        if (errorStack) {
          // eslint-disable-next-line no-console
          console.error(`[DEBATE_ENGINE] Provider error stack:`, errorStack);
        }
        throw providerError; // Re-throw to be caught by outer catch
      }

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
        const repairErrors = repairResult.errors.join(", ");
        trace.errors.push(`Position generation failed for ${stance}: ${repairErrors}`);
        // eslint-disable-next-line no-console
        console.error(`[DEBATE_ENGINE] Position generation failed for ${stance} after repair attempts:`, repairErrors);
        return null;
      }
    }
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    const errorStack = error instanceof Error ? error.stack : undefined;
    trace.errors.push(`Model call failed for ${stance}: ${errorMsg}`);
    // eslint-disable-next-line no-console
    console.error(`[DEBATE_ENGINE] Model call failed for ${stance}:`, errorMsg);
    if (errorStack) {
      // eslint-disable-next-line no-console
      console.error(`[DEBATE_ENGINE] Stack trace:`, errorStack);
    }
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
 * Build argument graph v1 from positions.
 * 
 * Constructs a structured graph with:
 * - Claim nodes (with evidence_ids[] or uncertainty marker)
 * - Evidence nodes
 * - Counterclaim nodes (from vulnerabilities.best_counterarguments)
 * - Assumption nodes (from claim.assumptions)
 * - Edges: supports, attacks, depends_on
 */
function buildArgumentGraph(positions: Position[]): ArgumentGraph {
  const nodes: ArgumentGraph["nodes"] = [];
  const edges: ArgumentGraph["edges"] = [];
  const assumptionIdToNodeId = new Map<string, string>(); // Track assumption nodes by their text

  for (const position of positions) {
    // 1. Add evidence nodes first (needed for referential integrity)
    for (const evidence of position.evidence) {
      const evidenceNode: EvidenceNode = {
        id: `ev_${evidence.evidence_id}`,
        kind: "evidence",
        position_id: position.stance_id,
        evidence_id: evidence.evidence_id,
        uri: evidence.uri,
        title: evidence.title ?? null,
        source_type: evidence.source_type
      };
      nodes.push(evidenceNode);
    }

    // 2. Add assumption nodes (deduplicated by assumption text)
    for (const claim of position.steelman.key_claims) {
      for (const assumptionText of claim.assumptions) {
        const assumptionId = `assumption_${position.stance_id}_${assumptionText.slice(0, 20).replace(/\s+/g, "_")}`;
        if (!assumptionIdToNodeId.has(assumptionText)) {
          const assumptionNode: AssumptionNode = {
            id: assumptionId,
            kind: "assumption",
            position_id: position.stance_id,
            assumption_id: assumptionId,
            assumption_text: assumptionText
          };
          nodes.push(assumptionNode);
          assumptionIdToNodeId.set(assumptionText, assumptionId);
        }
      }
    }

    // 3. Add claim nodes with required fields
    for (const claim of position.steelman.key_claims) {
      const hasUncertaintyMarker = claim.uncertainty_note !== null && claim.uncertainty_note !== undefined && claim.uncertainty_note.trim().length > 0;
      const evidenceIds = claim.supported_by || [];

      const claimNode: ClaimNode = {
        id: claim.claim_id,
        kind: "claim",
        position_id: position.stance_id,
        claim_id: claim.claim_id,
        claim_text: claim.text,
        claim_type: claim.type,
        claim_strength: claim.strength,
        evidence_ids: evidenceIds,
        has_uncertainty_marker: hasUncertaintyMarker,
        uncertainty_note: claim.uncertainty_note ?? null,
        assumptions: claim.assumptions.map((assumptionText) => 
          assumptionIdToNodeId.get(assumptionText) || `assumption_${position.stance_id}_${assumptionText.slice(0, 20).replace(/\s+/g, "_")}`
        )
      };
      nodes.push(claimNode);

      // Add supports edges: evidence -> claim
      for (const evidenceId of evidenceIds) {
        edges.push({
          from: evidenceId, // Evidence node ID matches evidence_id
          to: claim.claim_id,
          kind: "supports"
        });
      }

      // Add depends_on edges: claim -> assumption
      for (const assumptionText of claim.assumptions) {
        const assumptionNodeId = assumptionIdToNodeId.get(assumptionText);
        if (assumptionNodeId) {
          edges.push({
            from: claim.claim_id,
            to: assumptionNodeId,
            kind: "depends_on"
          });
        }
      }

      // Add attacks edges: claim -> other claim (from attacked_by)
      for (const attackedClaimId of claim.attacked_by) {
        edges.push({
          from: claim.claim_id,
          to: attackedClaimId,
          kind: "attacks"
        });
      }
    }

    // 4. Add counterclaim nodes (from vulnerabilities.best_counterarguments)
    for (let i = 0; i < position.vulnerabilities.best_counterarguments.length; i++) {
      const counterargumentText = position.vulnerabilities.best_counterarguments[i];
      const counterclaimId = `counterclaim_${position.stance_id}_${i}`;
      
      // Find which claim this counterargument targets (simplified: target first claim for now)
      // In a more sophisticated version, we could use LLM to match counterarguments to specific claims
      const targetClaimId = position.steelman.key_claims[0]?.claim_id || "";

      const counterclaimNode: CounterclaimNode = {
        id: counterclaimId,
        kind: "counterclaim",
        position_id: position.stance_id,
        counterclaim_id: counterclaimId,
        counterclaim_text: counterargumentText ?? "",
        targets_claim_id: targetClaimId
      };
      nodes.push(counterclaimNode);

      // Add attacks edge: counterclaim -> claim
      if (targetClaimId) {
        edges.push({
          from: counterclaimId,
          to: targetClaimId,
          kind: "attacks"
        });
      }
    }
  }

  return {
    version: "argument_graph.v1",
    nodes,
    edges
  };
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

/**
 * Generate a critique from one position to another.
 */
async function generateCritique(
  input: DebateInput,
  criticPosition: Position,
  targetPosition: Position,
  trace: DebateTrace,
  getProviderForStance: (stance: Stance) => { provider: ModelProvider; model: string }
): Promise<Critique | null> {
  const { provider, model: modelName } = getProviderForStance(criticPosition.stance);

  const promptTemplate = getPrompt("CRITIQUE");

  // Fill prompt template
  const userPrompt = promptTemplate
    .replace("{{USER_QUERY}}", input.user_query)
    .replace("{{CLARIFICATIONS_JSON}}", JSON.stringify(input.clarifications))
    .replace("{{EVIDENCE_POOL_JSON}}", JSON.stringify(input.evidence_pack))
    .replace("{{TARGET_POSITION_JSON}}", JSON.stringify(targetPosition, null, 2))
    .replace("{{YOUR_POSITION_JSON}}", JSON.stringify(criticPosition, null, 2));

  const systemPrompt = "You are Socratic Trident. Output valid JSON only.";

  const callStart = Date.now();
  let repairs = 0;

  try {
    let parsed: unknown;

    if (provider.supportsStructuredOutputs) {
      const response = await provider.generateJSON({
        system: systemPrompt,
        user: userPrompt,
        schema: critiqueSchema as Record<string, unknown>,
        model: modelName,
        temperature: input.debate_config.model_run_lock?.temperature ?? 0.7
      });

      parsed = response.json;
      repairs = response.repairs ?? 0;

      // Validate critique
      const validation = validateCritiqueSchema(parsed);
      if (validation.valid) {
        trace.persona_calls.push({
          stance: criticPosition.stance,
          provider: provider.name,
          model: modelName,
          latency_ms: Date.now() - callStart,
          repairs
        });

        return parsed as Critique;
      } else {
        trace.errors.push(`Critique validation failed: ${validation.errors.join(", ")}`);
        return null;
      }
    } else {
      // Fallback: text generation + parse
      const response = await provider.generateText({
        system: systemPrompt,
        user: userPrompt,
        model: modelName,
        temperature: input.debate_config.model_run_lock?.temperature ?? 0.7
      });

      const jsonMatch = response.text?.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/) ||
        response.text?.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error("No valid JSON found in critique response");
      }
      parsed = JSON.parse(jsonMatch[0] || jsonMatch[1] || "{}");

      const validation = validateCritiqueSchema(parsed);
      if (validation.valid) {
        trace.persona_calls.push({
          stance: criticPosition.stance,
          provider: provider.name,
          model: modelName,
          latency_ms: Date.now() - callStart,
          repairs
        });

        return parsed as Critique;
      } else {
        trace.errors.push(`Critique validation failed: ${validation.errors.join(", ")}`);
        return null;
      }
    }
  } catch (error) {
    trace.errors.push(`Critique generation failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/**
 * Generate a revised position based on critiques.
 */
async function generateRevision(
  input: DebateInput,
  originalPosition: Position,
  critiques: Critique[],
  trace: DebateTrace,
  getProviderForStance: (stance: Stance) => { provider: ModelProvider; model: string }
): Promise<Position | null> {
  const { provider, model: modelName } = getProviderForStance(originalPosition.stance);

  const promptTemplate = getPrompt("REVISION");

  // Fill prompt template
  const userPrompt = promptTemplate
    .replace("{{USER_QUERY}}", input.user_query)
    .replace("{{CLARIFICATIONS_JSON}}", JSON.stringify(input.clarifications))
    .replace("{{EVIDENCE_POOL_JSON}}", JSON.stringify(input.evidence_pack))
    .replace("{{ORIGINAL_POSITION_JSON}}", JSON.stringify(originalPosition, null, 2))
    .replace("{{CRITIQUES_JSON}}", JSON.stringify(critiques, null, 2));

  const systemPrompt = "You are Socratic Trident. Output valid JSON only.";

  const callStart = Date.now();
  let repairs = 0;

  try {
    let parsed: unknown;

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

      // Validate and repair position
      const validation = await validateAndRepairPosition(parsed, {
        provider: provider.name,
        model: modelName,
        systemPrompt,
        userPrompt
      });

      repairs += validation.repairAttempts;

      if (validation.success && validation.result) {
        // Ensure stance_id matches original
        validation.result.stance_id = originalPosition.stance_id;
        validation.result.stance = originalPosition.stance;

        trace.persona_calls.push({
          stance: originalPosition.stance,
          provider: provider.name,
          model: modelName,
          latency_ms: Date.now() - callStart,
          repairs
        });

        return validation.result;
      } else {
        trace.errors.push(`Revision validation failed: ${validation.errors.join(", ")}`);
        return null;
      }
    } else {
      // Fallback: text generation + repair loop
      const response = await provider.generateText({
        system: systemPrompt,
        user: userPrompt,
        model: modelName,
        temperature: input.debate_config.model_run_lock?.temperature ?? 0.7
      });

      const jsonMatch = response.text?.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/) ||
        response.text?.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error("No valid JSON found in revision response");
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
        // Ensure stance_id matches original
        repairResult.result.stance_id = originalPosition.stance_id;
        repairResult.result.stance = originalPosition.stance;

        trace.persona_calls.push({
          stance: originalPosition.stance,
          provider: provider.name,
          model: modelName,
          latency_ms: Date.now() - callStart,
          repairs
        });

        return repairResult.result;
      } else {
        trace.errors.push(`Revision generation failed: ${repairResult.errors.join(", ")}`);
        return null;
      }
    }
  } catch (error) {
    trace.errors.push(`Revision generation failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/**
 * Check evidence discipline for a critique.
 * Critiques that introduce new factual claims must cite evidence or mark uncertainty.
 */
function checkEvidenceDisciplineForCritique(
  critique: Critique,
  evidencePack: EvidenceItem[] | EvidenceRef[]
): EvidenceDisciplineResult {
  const errors: EvidenceDisciplineError[] = [];
  const violations: EvidenceViolation[] = [];

  const evidenceIds = new Set<string>();
  const decoyIds = new Set<string>();

  for (const e of evidencePack) {
    const item = e as { evidence_id: string; provenance?: { source?: string } };
    evidenceIds.add(item.evidence_id);
    if (item.provenance?.source === "decoy") {
      decoyIds.add(item.evidence_id);
    }
  }

  // Check each criticism for evidence citations
  for (const criticism of critique.key_criticisms) {
    // If criticism introduces a factual claim (type: counterexample or weak_reasoning with factual content)
    // it should cite evidence or have uncertainty_note
    const introducesFactualClaim = criticism.type === "counterexample" ||
      (criticism.type === "weak_reasoning" && criticism.text.toLowerCase().includes("fact"));

    if (introducesFactualClaim) {
      const hasEvidence = criticism.evidence_cited.length > 0;
      const hasUncertaintyNote = criticism.uncertainty_note && criticism.uncertainty_note.trim().length > 0;

      if (!hasEvidence && !hasUncertaintyNote) {
        const errorMsg = `Criticism introduces factual claim but lacks evidence citation or uncertainty note`;
        errors.push({
          claim_id: criticism.criticism_id,
          claim_text: criticism.text,
          error: errorMsg
        });
        violations.push({
          type: "missing_citation",
          stance_id: critique.critic_stance_id,
          claim_id: criticism.criticism_id,
          claim_text: criticism.text,
          message: errorMsg
        });
      }
    }

    // Check that cited evidence exists
    for (const evidenceId of criticism.evidence_cited) {
      if (!evidenceIds.has(evidenceId)) {
        const errorMsg = `Unknown evidence_id in critique: ${evidenceId}`;
        errors.push({
          claim_id: criticism.criticism_id,
          claim_text: criticism.text,
          error: errorMsg
        });
        violations.push({
          type: "unknown_evidence_id",
          stance_id: critique.critic_stance_id,
          claim_id: criticism.criticism_id,
          claim_text: criticism.text,
          evidence_id: evidenceId,
          message: errorMsg
        });
      } else if (decoyIds.has(evidenceId)) {
        const errorMsg = `Citation to decoy evidence in critique: ${evidenceId}`;
        errors.push({
          claim_id: criticism.criticism_id,
          claim_text: criticism.text,
          error: errorMsg
        });
        violations.push({
          type: "decoy_citation",
          stance_id: critique.critic_stance_id,
          claim_id: criticism.criticism_id,
          claim_text: criticism.text,
          evidence_id: evidenceId,
          message: errorMsg
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    violations
  };
}

/**
 * Check if positions have materially changed between rounds.
 * Deterministic for stub/heuristic mode.
 */
function checkMaterialChanges(
  previous: Position[],
  current: Position[],
  isStubMode: boolean
): boolean {
  if (previous.length !== current.length) {
    return true;
  }

  // For stub mode, use deterministic comparison
  if (isStubMode) {
    // Compare thesis and key claims deterministically
    for (let i = 0; i < previous.length; i++) {
      const prev = previous[i];
      if (prev === undefined) continue;
      const curr = current.find((p) => p.stance_id === prev.stance_id);
      
      if (!curr) {
        return true; // Position missing
      }

      // Compare thesis
      if (prev.thesis !== curr.thesis) {
        return true;
      }

      // Compare claim counts
      if (prev.steelman.key_claims.length !== curr.steelman.key_claims.length) {
        return true;
      }

      // Compare claim texts
      for (let j = 0; j < prev.steelman.key_claims.length; j++) {
        const prevClaim = prev.steelman.key_claims[j];
        const currClaim = curr.steelman.key_claims[j];
        if (prevClaim === undefined || currClaim === undefined) continue;
        if (prevClaim.text !== currClaim.text) {
          return true;
        }
      }
    }
    
    return false; // No material changes
  }

  // For LLM mode, use more lenient comparison (revision_note indicates change)
  for (const pos of current) {
    if (pos.revision_note && pos.revision_note.trim().length > 0) {
      return true; // Has revision note, assume material change
    }
  }

  return false;
}

/**
 * Compute similarity between position sets.
 * Deterministic for stub/heuristic mode.
 */
function computeSimilarity(
  previous: Position[],
  current: Position[],
  metric: "jaccard" | "cosine" | "edit_distance",
  isStubMode: boolean
): number {
  if (previous.length === 0 || current.length === 0) {
    return 0;
  }

  // For stub mode, use deterministic Jaccard similarity on thesis + claims
  if (isStubMode || metric === "jaccard") {
    const prevSet = new Set<string>();
    const currSet = new Set<string>();

    for (const pos of previous) {
      prevSet.add(pos.thesis);
      for (const claim of pos.steelman.key_claims) {
        prevSet.add(claim.text);
      }
    }

    for (const pos of current) {
      currSet.add(pos.thesis);
      for (const claim of pos.steelman.key_claims) {
        currSet.add(claim.text);
      }
    }

    const intersection = new Set([...prevSet].filter((x) => currSet.has(x)));
    const union = new Set([...prevSet, ...currSet]);

    return union.size > 0 ? intersection.size / union.size : 0;
  }

  // For other metrics, use simplified comparison
  // In production, could use more sophisticated similarity measures
  return checkMaterialChanges(previous, current, isStubMode) ? 0.5 : 0.95;
}

/**
 * Estimate token count for round outputs.
 * Simplified estimation: characters / 4.
 */
function estimateTokens(outputs: DebateRound["outputs"]): number {
  let totalChars = 0;
  for (const output of outputs) {
    totalChars += JSON.stringify(output.output).length;
  }
  return Math.ceil(totalChars / 4);
}

/**
 * Build a canonical "positions document" used for RFC6902 patching between rounds.
 * Keys are inserted in sorted order to make patch generation deterministic.
 */
function buildPositionsDocument(positions: Position[]): { positions: Record<string, Position> } {
  const entries = [...positions]
    .map((p) => [p.stance_id, p] as const)
    .sort((a, b) => a[0].localeCompare(b[0]));
  const positionsById: Record<string, Position> = {};
  for (const [stanceId, pos] of entries) {
    positionsById[stanceId] = pos;
  }
  return { positions: positionsById };
}