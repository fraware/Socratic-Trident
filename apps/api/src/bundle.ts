/**
 * Bundle assembly and commitment computation.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { recomputeBundleCommitment, formatHashString } from "@trident/verifier";
import { DEFAULT_MODEL_PROVIDER, resolveDefaultModelName } from "@trident/model-providers";
import { runDebate, type DebateError, type DebateInput } from "@trident/debate-engine";
import { metricsStore } from "./metrics.js";
import { buildEvidencePack, flattenEvidencePack, type EvidencePack, type EvidenceRef } from "@trident/evidence-pack";
import { judgeDebateOutput, type JudgeInput, type JudgeResult } from "@trident/judge";
import type { Bundle } from "@trident/verifier";

/**
 * Same shape as debate-engine `summarizePositionFailures` (kept local so API dev works when
 * `packages/debate-engine/dist` is missing or stale — `main` points at dist).
 */
function summarizePositionFailuresFromTrace(
  trace: NonNullable<DebateError["trace"]>,
  max = 12
): Array<{ class: string; stage: string; stance?: string; message_key: string }> {
  const rows = trace.position_failures ?? [];
  return rows.slice(-max).map((e) => ({
    class: String(e.class),
    stage: e.stage,
    ...(e.stance !== undefined ? { stance: String(e.stance) } : {}),
    message_key: e.message_key
  }));
}

/** Contract shape for a single vulnerability (bundle schema). */
interface VulnerabilityItem {
  severity: string;
  text: string;
  what_would_change_mind: string;
}

/** Engine shape: object with string arrays. */
interface EngineVulnerabilities {
  best_counterarguments?: string[];
  disconfirming_evidence_needed?: string[];
  known_failure_modes?: string[];
}

function envFlag(name: string, defaultValue: boolean): boolean {
  const raw = process.env[name];
  if (!raw) {
    return defaultValue;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on") {
    return true;
  }
  if (normalized === "0" || normalized === "false" || normalized === "no" || normalized === "off") {
    return false;
  }
  return defaultValue;
}

/**
 * Normalize position.vulnerabilities to bundle contract shape.
 * Contract expects an array of { severity, text, what_would_change_mind }.
 * Engine returns { best_counterarguments, disconfirming_evidence_needed, known_failure_modes }.
 */
function normalizeVulnerabilities(vuln: unknown): VulnerabilityItem[] {
  if (Array.isArray(vuln)) {
    return vuln.map((v): VulnerabilityItem => {
      if (typeof v === "string") {
        return { severity: "medium", text: v, what_would_change_mind: "" };
      }
      if (v != null && typeof v === "object" && "text" in v && typeof (v as VulnerabilityItem).text === "string") {
        const item = v as VulnerabilityItem;
        return {
          severity: typeof item.severity === "string" ? item.severity : "medium",
          text: item.text,
          what_would_change_mind: typeof item.what_would_change_mind === "string" ? item.what_would_change_mind : ""
        };
      }
      return { severity: "medium", text: String(v), what_would_change_mind: "" };
    });
  }
  if (!vuln || typeof vuln !== "object") return [];
  const o = vuln as EngineVulnerabilities;
  const out: VulnerabilityItem[] = [];
  for (const t of o.best_counterarguments ?? []) {
    out.push({ severity: "high", text: t, what_would_change_mind: "" });
  }
  for (const t of o.disconfirming_evidence_needed ?? []) {
    out.push({ severity: "medium", text: `Disconfirming evidence needed: ${t}`, what_would_change_mind: t });
  }
  for (const t of o.known_failure_modes ?? []) {
    out.push({ severity: "medium", text: t, what_would_change_mind: "" });
  }
  return out;
}

/** Map engine evidence refs to judge input (exactOptionalPropertyTypes-safe). */
function evidenceRefForJudge(e: EvidenceRef): JudgeInput["evidence_pack"]["provided"][number] {
  const base = {
    evidence_id: e.evidence_id,
    provenance: { source: e.provenance.source }
  };
  if (e.retrieved_at != null && e.retrieved_at !== "") {
    return { ...base, retrieved_at: e.retrieved_at };
  }
  return base;
}

/**
 * Load debate output from fixture.
 */
export function loadDebateOutputFixture(): unknown {
  // Load from conformance bundle minimal vector
  const fixturePath = join(
    process.cwd(),
    "../../packages/verifier/test/vectors/conformance_bundle_rb_v1_minimal_0001.json"
  );
  const bundle = JSON.parse(readFileSync(fixturePath, "utf8"));
  return bundle.debate?.debate_output || null;
}

/**
 * Generate debate output using debate-engine.
 * Feature flag: set USE_DEBATE_ENGINE=true to use debate-engine instead of fixture.
 */
export interface DebateOutputWithConfig {
  debateOutput: unknown;
  debateConfig: DebateInput["debate_config"];
  evidencePack: EvidencePack;
  judgeResult?: JudgeResult;
}

export async function generateDebateOutput(
  userQuery: string,
  clarifications: {
    jurisdiction?: string | null;
    time_horizon?: string | null;
    audience?: string | null;
    constraints?: string[];
    definitions?: Array<{ term: string; definition: string }>;
  },
  inquiryAnswers: Array<{ q_id: string; answer: string; source: string }>,
  evidencePackInput?: {
    provided?: Array<{ uri: string; title?: string; snippet?: string }>;
    constraints?: {
      max_provided?: number;
      max_retrieved?: number;
      max_decoy?: number;
      domain_allowlist?: string[];
      min_confidence?: number;
      recency_days?: number;
    };
    retrieval_config?: {
      max_evidence_items?: number;
      min_provider_diversity?: number;
    };
  },
  ablationConfig?: {
    num_stances?: number;
    evidence_strictness?: boolean | "log_only" | "warn" | "hard_fail";
    inquiry_gate?: boolean;
    synthesis_style?: "minimal" | "detailed" | "crux_focused";
    fast_mode?: boolean;
    stance_provider_map?: Record<string, { provider: string; model: string }>;
  },
  /** Session inquiry questions (with `text`) paired with answers for debate prompts. */
  inquiryQuestions?: Array<{ q_id: string; text: string; category?: string }>
): Promise<DebateOutputWithConfig> {
  // Build evidence pack first (needed in both fixture and debate-engine modes)
  const evidencePack = await buildEvidencePack({
    query: userQuery,
    constraints: evidencePackInput?.constraints || {
      max_provided: 10,
      max_retrieved: 0, // Disable search retrieval by default
      max_decoy: 0
    },
    ...(evidencePackInput?.retrieval_config !== undefined ? { retrieval_config: evidencePackInput.retrieval_config } : {}),
    provided: evidencePackInput?.provided || []
  });

  const useDebateEngine = process.env.USE_DEBATE_ENGINE === "true";
  const useRealModels = process.env.USE_REAL_MODELS !== "false";
  const provider = process.env.MODEL_PROVIDER || DEFAULT_MODEL_PROVIDER;
  const fastMode = ablationConfig?.fast_mode ?? (process.env.FAST_MODE === "true");

  if (!useDebateEngine) {
    // Use fixture mode (default)
     
    console.log("[BUNDLE] Using fixture mode (USE_DEBATE_ENGINE=false)");
    const fixturePath = join(
      process.cwd(),
      "../../packages/verifier/test/vectors/conformance_bundle_rb_v1_minimal_0001.json"
    );
    const template = JSON.parse(readFileSync(fixturePath, "utf8"));
    return {
      debateOutput: template.debate?.debate_output || null,
      debateConfig: template.debate?.debate_config || {},
      evidencePack: template.evidence_context?.pack || evidencePack
    };
  }

   
  console.log(`[BUNDLE] Using debate engine mode (USE_DEBATE_ENGINE=true)`);
   
  console.log(`[BUNDLE] LLM mode: ${useRealModels ? "REAL MODELS" : "STUB MODE"} (USE_REAL_MODELS=${process.env.USE_REAL_MODELS || "false"})`);
   
  console.log(
    `[BUNDLE] Model provider: ${provider}, model: ${resolveDefaultModelName(provider)}, fast_mode=${fastMode}`
  );

  // Flatten evidence pack for debate engine (convert EvidenceRef[] to format expected by debate engine)
  const evidencePackRefs = flattenEvidencePack(evidencePack).map((ref) => ({
    evidence_id: ref.evidence_id,
    uri: ref.uri,
    title: ref.title ?? null,
    snippet: ref.snippet ?? null,
    hash_of_content_or_snippet: ref.hash_of_content_or_snippet
  }));

  // Determine personas based on num_stances from ablation config
  // Default: 2 positions (PROPONENT, DEVILS_ADVOCATE) for default dissent
  const numStances = Math.max(2, Math.min(5, ablationConfig?.num_stances ?? (fastMode ? 2 : 2)));
  const extendedPersonas = ["PROPONENT", "DEVILS_ADVOCATE", "CAUSAL_ANALYST", "ALTERNATIVE_FRAMING", "RISK_ASSESSOR"];
  const personas = extendedPersonas.slice(0, Math.max(2, Math.min(5, numStances))) as DebateInput["debate_config"]["personas"];

  // Set evidence_strictness from ablation config if provided
  // Map boolean to strictness mode for backward compatibility
  let evidenceStrictness: "log_only" | "warn" | "hard_fail" | undefined;
  if (ablationConfig?.evidence_strictness !== undefined) {
    if (typeof ablationConfig.evidence_strictness === "boolean") {
      // Legacy boolean format: true = warn, false = log_only
      evidenceStrictness = ablationConfig.evidence_strictness ? "warn" : "log_only";
    } else if (typeof ablationConfig.evidence_strictness === "string") {
      // New string format: "log_only" | "warn" | "hard_fail"
      evidenceStrictness = ablationConfig.evidence_strictness;
    }
  }

  // Default evidence_strictness: "warn" for non-stub mode, "log_only" for stub mode
  const isStubMode = process.env.USE_REAL_MODELS === "false";
  if (evidenceStrictness === undefined) {
    evidenceStrictness = isStubMode ? "log_only" : "warn";
  }

  const inquiry_qa: Array<{ question: string; answer: string }> = [];
  if (inquiryQuestions && inquiryQuestions.length > 0 && inquiryAnswers.length > 0) {
    for (const q of inquiryQuestions) {
      const ans = inquiryAnswers.find((a) => a.q_id === q.q_id);
      const raw = typeof ans?.answer === "string" ? ans.answer.trim() : "";
      if (!raw || raw === "SKIPPED_BY_USER") continue;
      const qt = typeof q.text === "string" ? q.text : "";
      if (qt) {
        inquiry_qa.push({ question: qt, answer: raw });
      }
    }
  }

  // Use debate-engine
  const debateInput: DebateInput = {
    user_query: userQuery,
    clarifications: {
      jurisdiction: clarifications.jurisdiction || null,
      time_horizon: clarifications.time_horizon || null,
      audience: clarifications.audience || null,
      constraints: clarifications.constraints || [],
      definitions: clarifications.definitions || [],
      user_stance: null,
      unknowns_acknowledged: []
    },
    ...(inquiry_qa.length > 0 ? { inquiry_qa } : {}),
    debate_config: {
      min_positions: numStances,
      target_positions: numStances,
      personas,
      rounds: { max_rounds: fastMode ? 1 : 1 },
      model_pool: [
        {
          provider,
          model: resolveDefaultModelName(provider),
          mode: "chat"
        }
      ],
      // Use stance_provider_map from config if provided
      ...(ablationConfig?.stance_provider_map ? { stance_provider_map: ablationConfig.stance_provider_map } : {}),
      time_budget_ms: fastMode
        ? 4800
        : Number(
            process.env.DEBATE_TIME_BUDGET_MS ||
              (provider === "prime_intellect"
                ? String(
                    Math.max(
                      1_800_000,
                      numStances * 550_000 + 450_000
                    )
                  )
                : "60000")
          ),
      evidence_strictness: evidenceStrictness,
      ...(ablationConfig?.synthesis_style ? { synthesis_style: ablationConfig.synthesis_style } : {})
    },
    evidence_pack: [], // Legacy: kept empty, use evidence_pack_refs instead
    evidence_pack_refs: evidencePackRefs,
    evidence_pack_full: evidencePack // Pass full EvidencePack structure for proper decoy detection
  };
  (debateInput.debate_config as Record<string, unknown>).fast_mode = fastMode;

  const result = await runDebate(debateInput);

  // Handle hard_fail mode: return error with stable error shape
  if (!result.success) {
    const error = result.error;
    try {
      console.error("[BUNDLE] Debate engine failed (json):", JSON.stringify(error, null, 2));
    } catch {
      console.error("[BUNDLE] Debate engine failed:", error);
    }
    if (error?.details && Array.isArray(error.details)) {
      console.error("[BUNDLE] Error details:", error.details.join("; "));
    }
    if (error?.failed_positions && Array.isArray(error.failed_positions)) {
      console.error("[BUNDLE] Failed positions:", error.failed_positions.join(", "));
    }

    if (error?.error === "Insufficient valid positions") {
      const debErr = error as DebateError;
      for (const ev of debErr.trace?.position_failures ?? []) {
        metricsStore.recordDebatePositionFailureClass(ev.class);
      }
      metricsStore.recordSemanticError("INSUFFICIENT_POSITIONS");
      const traceSummary =
        debErr.trace_summary ??
        (debErr.trace ? summarizePositionFailuresFromTrace(debErr.trace) : []);
      throw {
        code: "INSUFFICIENT_POSITIONS" as const,
        message:
          "The model did not return enough valid stance outputs. Retry the debate run or adjust time budget / provider settings.",
        details: debErr.details ?? [],
        failed_positions: debErr.failed_positions ?? [],
        trace_summary: traceSummary
      };
    }

    // Check if this is an evidence discipline hard_fail error by checking error message
    if (error?.error && typeof error.error === "string" && error.error.includes("Evidence discipline violations")) {
      const rawViolations =
        Array.isArray((error as { violations?: unknown }).violations)
          ? ((error as { violations?: Array<Record<string, unknown>> }).violations ?? [])
          : [];
      const violations = rawViolations
        .map((v) => {
          const type = typeof v.type === "string" ? v.type : "";
          if (type !== "missing_citation" && type !== "unknown_evidence_id" && type !== "decoy_citation") {
            return null;
          }
          if (
            typeof v.stance_id !== "string" ||
            typeof v.claim_id !== "string" ||
            typeof v.claim_text !== "string" ||
            typeof v.message !== "string"
          ) {
            return null;
          }
          return {
            type,
            stance_id: v.stance_id,
            claim_id: v.claim_id,
            claim_text: v.claim_text,
            ...(typeof v.evidence_id === "string" ? { evidence_id: v.evidence_id } : {}),
            message: v.message
          };
        })
        .filter((v): v is {
          type: "missing_citation" | "unknown_evidence_id" | "decoy_citation";
          stance_id: string;
          claim_id: string;
          claim_text: string;
          evidence_id?: string;
          message: string;
        } => v !== null);
      throw {
        code: "EVIDENCE_STRICT_FAIL",
        violations,
        message: error.error,
        details: error.details || []
      };
    }
    
    // Provide more detailed error message
    const errorMessage = error?.error || "Unknown error";
    const errorDetails = error?.details ? ` Details: ${Array.isArray(error.details) ? error.details.join("; ") : String(error.details)}` : "";
    throw new Error(`Debate engine failed: ${errorMessage}${errorDetails}`);
  }

  if (!result.output) {
    throw new Error(`Debate engine failed: No output generated`);
  }

  // Ensure we pass a plain, serializable object with explicit positions (engine may return
  // object with getters or non-enumerable properties that get lost across module boundary)
  const rawOutput = result.output as unknown as Record<string, unknown>;
  const positionsArray = Array.isArray(rawOutput.positions) ? rawOutput.positions : [];
  const debateOutputForReturn: Record<string, unknown> = { ...rawOutput, positions: positionsArray };
  if (positionsArray.length < 2) {
    console.error("[BUNDLE] Debate engine returned output with fewer than 2 positions:", positionsArray.length, "keys in output:", Object.keys(rawOutput));
  }

  // MODEL_RUN_LOCK is stored in debate_config.model_run_lock by runDebate
  // Judge the debate output
  let judgeResult: JudgeResult | undefined;
  try {
    judgeResult = await judgeDebateOutput(
      {
        debate_output: debateOutputForReturn,
        evidence_pack: {
          provided: evidencePack.provided.map(evidenceRefForJudge),
          retrieved: evidencePack.retrieved.map(evidenceRefForJudge),
          decoy: evidencePack.decoy.map(evidenceRefForJudge)
        },
        inquiry: {
          questions: [], // Inquiry questions not available in debate engine context
          answers: [] // Inquiry answers not available in debate engine context
        }
      },
      {
        useLLM: envFlag("JUDGE_USE_LLM", process.env.USE_REAL_MODELS !== "false"),
        modelProvider: process.env.MODEL_PROVIDER || DEFAULT_MODEL_PROVIDER,
        model: resolveDefaultModelName(process.env.MODEL_PROVIDER || DEFAULT_MODEL_PROVIDER)
      }
    );
  } catch (error) {
    // Log but don't fail if judging fails
    console.error("Judge evaluation failed:", error);
  }

  const returnValue: DebateOutputWithConfig = {
    debateOutput: debateOutputForReturn,
    debateConfig: debateInput.debate_config, // Includes model_run_lock
    evidencePack
  };

  if (judgeResult) {
    returnValue.judgeResult = judgeResult;
  }

  return returnValue;
}

/**
 * Assemble a ResponseBundle rb.v1 object from session data.
 */
export async function assembleBundle(
  sessionId: string,
  userQuery: string,
  inquiryQuestions: Array<{ q_id: string; text: string; category?: string }>,
  inquiryAnswers: Array<{ q_id: string; answer: string; source: string }>,
  debateOutput: unknown,
  debateConfig?: DebateInput["debate_config"],
  evidencePack?: EvidencePack,
  judgeResult?: JudgeResult,
  userRequestedSettings?: Record<string, unknown>
): Promise<Bundle> {
  // Load fixture bundle as template
  const fixturePath = join(
    process.cwd(),
    "../../packages/verifier/test/vectors/conformance_bundle_rb_v1_minimal_0001.json"
  );
  const template = JSON.parse(readFileSync(fixturePath, "utf8")) as Bundle;

  // Assemble bundle with session-specific data
  const bundle: Bundle = {
    ...template,
    bundle_id: `rb_${sessionId.replace("sess_", "").padStart(8, "0")}`,
    bundle_version: "rb.v1",
    // Add session_id at root level for UI contract compatibility
    session_id: sessionId,
    query: {
      user_query: userQuery,
      ...(template.query && typeof template.query === "object" && "context" in template.query
        ? { context: template.query.context }
        : {})
    },
    inquiry: {
      questions: inquiryQuestions as unknown,
      answers: inquiryAnswers as unknown
    },
    debate: {
      debate_config: {
        ...(template.debate?.debate_config as Record<string, unknown> || {}),
        // Include MODEL_RUN_LOCK from debateConfig if provided (set by debate-engine)
        ...(debateConfig && typeof debateConfig === "object" && "model_run_lock" in debateConfig && debateConfig.model_run_lock
          ? { model_run_lock: (debateConfig as Record<string, unknown>).model_run_lock }
          : {}),
        // Record effective config for reproducibility
        synthesis_style: debateConfig?.synthesis_style,
        evidence_strictness: debateConfig?.evidence_strictness,
        min_positions: debateConfig?.min_positions,
        target_positions: debateConfig?.target_positions,
        personas: debateConfig?.personas,
        rounds: debateConfig?.rounds,
        stance_provider_map: debateConfig?.stance_provider_map,
        model_pool: debateConfig?.model_pool,
        time_budget_ms: debateConfig?.time_budget_ms
      },
      debate_output: (() => {
        const raw = typeof debateOutput === "object" && debateOutput !== null ? (debateOutput as Record<string, unknown>) : {};
        const positions = Array.isArray(raw.positions) ? raw.positions : [];
        const normalizedPositions = positions.map((pos: Record<string, unknown>) => {
          const vuln = pos.vulnerabilities;
          const vulnerabilitiesArray = normalizeVulnerabilities(vuln);
          return { ...pos, vulnerabilities: vulnerabilitiesArray };
        });
        const tournamentRaw =
          raw.tournament && typeof raw.tournament === "object"
            ? (raw.tournament as Record<string, unknown>)
            : null;
        const normalizedTournament =
          tournamentRaw &&
          Array.isArray(tournamentRaw.matches)
            ? {
                ...tournamentRaw,
                matches: tournamentRaw.matches.map((m) => {
                  if (!m || typeof m !== "object") return m;
                  const mm = m as Record<string, unknown>;
                  const round = typeof mm.round === "number" && Number.isFinite(mm.round) ? mm.round : 1;
                  return { ...mm, round };
                })
              }
            : tournamentRaw;
        const decisionSupportRaw =
          raw.decision_support && typeof raw.decision_support === "object"
            ? (raw.decision_support as Record<string, unknown>)
            : null;
        const normalizedDecisionSupport =
          decisionSupportRaw &&
          Array.isArray(decisionSupportRaw.options)
            ? {
                ...decisionSupportRaw,
                options: decisionSupportRaw.options
                  .map((opt) => {
                    if (!opt || typeof opt !== "object") return null;
                    const o = opt as Record<string, unknown>;
                    const ciRaw =
                      o.confidence_interval && typeof o.confidence_interval === "object"
                        ? (o.confidence_interval as Record<string, unknown>)
                        : {};
                    const lowRaw = typeof ciRaw.low === "number" ? ciRaw.low : 0;
                    const highRaw = typeof ciRaw.high === "number" ? ciRaw.high : 1;
                    const low = Math.max(0, Math.min(1, lowRaw));
                    const high = Math.max(low, Math.min(1, highRaw));
                    return {
                      ...o,
                      confidence_interval: { low, high },
                      links:
                        o.links && typeof o.links === "object"
                          ? {
                              claim_ids: Array.isArray((o.links as Record<string, unknown>).claim_ids)
                                ? (o.links as Record<string, unknown>).claim_ids
                                : [],
                              crux_ids: Array.isArray((o.links as Record<string, unknown>).crux_ids)
                                ? (o.links as Record<string, unknown>).crux_ids
                                : [],
                              evidence_ids: Array.isArray((o.links as Record<string, unknown>).evidence_ids)
                                ? (o.links as Record<string, unknown>).evidence_ids
                                : []
                            }
                          : { claim_ids: [], crux_ids: [], evidence_ids: [] }
                    };
                  })
                  .filter((opt) => opt !== null)
              }
            : decisionSupportRaw;
        const diagnosticsRaw =
          raw.claim_evidence_diagnostics && Array.isArray(raw.claim_evidence_diagnostics)
            ? raw.claim_evidence_diagnostics
            : (judgeResult as { claim_evidence_diagnostics?: unknown[] } | undefined)
                ?.claim_evidence_diagnostics;
        const normalizedClaimEvidenceDiagnostics =
          Array.isArray(diagnosticsRaw)
            ? diagnosticsRaw
                .map((item) => {
                  if (!item || typeof item !== "object") return null;
                  const d = item as Record<string, unknown>;
                  const scoreRaw = typeof d.evidence_strength_score === "number" ? d.evidence_strength_score : 0;
                  const score = Math.max(0, Math.min(100, Math.round(scoreRaw)));
                  const gradeRaw = typeof d.grade === "string" ? d.grade.toUpperCase() : "F";
                  const grade = ["A", "B", "C", "D", "F"].includes(gradeRaw) ? gradeRaw : "F";
                  const dimensionsRaw =
                    d.dimensions && typeof d.dimensions === "object"
                      ? (d.dimensions as Record<string, unknown>)
                      : {};
                  return {
                    claim_id:
                      typeof d.claim_id === "string" && d.claim_id.trim().length > 0
                        ? d.claim_id
                        : "unknown_claim",
                    evidence_strength_score: score,
                    grade,
                    dimensions: {
                      source_quality:
                        typeof dimensionsRaw.source_quality === "number"
                          ? Math.max(0, Math.min(100, Math.round(dimensionsRaw.source_quality)))
                          : 0,
                      recency_score:
                        typeof dimensionsRaw.recency_score === "number"
                          ? Math.max(0, Math.min(100, Math.round(dimensionsRaw.recency_score)))
                          : 0,
                      corroboration_count:
                        typeof dimensionsRaw.corroboration_count === "number"
                          ? Math.max(0, Math.round(dimensionsRaw.corroboration_count))
                          : 0,
                      conflict_flags_count:
                        typeof dimensionsRaw.conflict_flags_count === "number"
                          ? Math.max(0, Math.round(dimensionsRaw.conflict_flags_count))
                          : 0,
                      citation_integrity:
                        typeof dimensionsRaw.citation_integrity === "number"
                          ? Math.max(0, Math.min(100, Math.round(dimensionsRaw.citation_integrity)))
                          : 0,
                      coverage:
                        typeof dimensionsRaw.coverage === "number"
                          ? Math.max(0, Math.min(100, Math.round(dimensionsRaw.coverage)))
                          : 0
                    },
                    supporting_evidence_ids: Array.isArray(d.supporting_evidence_ids)
                      ? d.supporting_evidence_ids
                      : [],
                    conflicting_evidence_ids: Array.isArray(d.conflicting_evidence_ids)
                      ? d.conflicting_evidence_ids
                      : [],
                    missing_evidence_notes: Array.isArray(d.missing_evidence_notes)
                      ? d.missing_evidence_notes
                      : []
                  };
                })
                .filter((item) => item !== null)
            : undefined;
        const simulationModelRaw =
          raw.simulation_model && typeof raw.simulation_model === "object"
            ? (raw.simulation_model as Record<string, unknown>)
            : null;
        const normalizedSimulationModel =
          simulationModelRaw
            ? {
                ...simulationModelRaw,
                assumptions: Array.isArray(simulationModelRaw.assumptions)
                  ? simulationModelRaw.assumptions.map((a) => {
                      if (!a || typeof a !== "object") return null;
                      const aa = a as Record<string, unknown>;
                      return {
                        id: typeof aa.id === "string" ? aa.id : "unknown_assumption",
                        label: typeof aa.label === "string" ? aa.label : "Assumption",
                        default_state:
                          aa.default_state === "off" ? "off" : "on",
                        confidence:
                          typeof aa.confidence === "number"
                            ? Math.max(0, Math.min(1, aa.confidence))
                            : 0.5,
                      };
                    }).filter((a) => a !== null)
                  : [],
                cruxes: Array.isArray(simulationModelRaw.cruxes) ? simulationModelRaw.cruxes : [],
                dependency_edges: Array.isArray(simulationModelRaw.dependency_edges)
                  ? simulationModelRaw.dependency_edges.map((e) => {
                      if (!e || typeof e !== "object") return null;
                      const ee = e as Record<string, unknown>;
                      return {
                        from_type: ee.from_type === "crux" ? "crux" : "assumption",
                        from_id: typeof ee.from_id === "string" ? ee.from_id : "unknown_source",
                        to_type:
                          ee.to_type === "claim" || ee.to_type === "decision_option"
                            ? ee.to_type
                            : "ranking",
                        to_id: typeof ee.to_id === "string" ? ee.to_id : "unknown_target",
                        weight:
                          typeof ee.weight === "number"
                            ? Math.max(-1, Math.min(1, ee.weight))
                            : 0,
                      };
                    }).filter((e) => e !== null)
                  : [],
                base_outcomes:
                  simulationModelRaw.base_outcomes && typeof simulationModelRaw.base_outcomes === "object"
                    ? simulationModelRaw.base_outcomes
                    : { option_ordering: [], option_confidence: [] },
                delta_projection: Array.isArray(simulationModelRaw.delta_projection)
                  ? simulationModelRaw.delta_projection
                  : [],
              }
            : null;
        return {
          ...raw,
          ...(normalizedTournament ? { tournament: normalizedTournament } : {}),
          ...(normalizedDecisionSupport ? { decision_support: normalizedDecisionSupport } : {}),
          ...(normalizedClaimEvidenceDiagnostics
            ? { claim_evidence_diagnostics: normalizedClaimEvidenceDiagnostics }
            : {}),
          ...(normalizedSimulationModel ? { simulation_model: normalizedSimulationModel } : {}),
          positions: normalizedPositions
        };
      })()
    },
    revision: {
      parent_bundle_hash: null,
      revision_reason: "initial",
      what_changed: [],
      json_patch_rfc6902: []
    } as unknown,
    evidence_context: {
      pack: evidencePack || ((template.evidence_context as { pack?: EvidencePack })?.pack) || {
        provided: [],
        retrieved: [],
        decoy: []
      }
    } as { pack: EvidencePack },
    // Evaluation scores (non-committed: not part of Merkle tree, for analysis only)
    // See packages/judge/README.md for rationale on why /eval/ is non-committed
    eval: (() => {
      const evalObj: {
        judge_scores?: JudgeResult["scores"];
        judge_metadata?: JudgeResult["judge_metadata"];
        evidence_violations?: Array<{
          type: string;
          stance_id: string;
          claim_id: string;
          claim_text: string;
          evidence_id?: string;
          message: string;
        }>;
      } = {};

      if (judgeResult) {
        evalObj.judge_scores = judgeResult.scores;
        evalObj.judge_metadata = judgeResult.judge_metadata;
      }

      // Attach evidence violations from debate output (for log_only and warn modes)
      const debateOutputObj = debateOutput as { evidence_violations?: typeof evalObj.evidence_violations };
      if (debateOutputObj?.evidence_violations && debateOutputObj.evidence_violations.length > 0) {
        evalObj.evidence_violations = debateOutputObj.evidence_violations;
      }

      return Object.keys(evalObj).length > 0 ? evalObj : undefined;
    })()
  } as Bundle & {
    eval?: {
      judge_scores?: JudgeResult["scores"];
      judge_metadata?: JudgeResult["judge_metadata"];
      evidence_violations?: Array<{
        type: string;
        stance_id: string;
        claim_id: string;
        claim_text: string;
        evidence_id?: string;
        message: string;
      }>;
    };
  };

  // Add additional fields that may exist in template but aren't in Bundle type
  if (template.created_at) {
    (bundle as Record<string, unknown>).created_at = new Date().toISOString();
  }
  if (template.session) {
    (bundle as Record<string, unknown>).session = {
      session_id: sessionId,
      client: {
        app: "web_demo",
        build: "1.0.0"
      },
      user_pseudonymous_id: null
    };
  }
  if (template.inquiry && typeof template.inquiry === "object" && "gate" in template.inquiry) {
    (bundle.inquiry as Record<string, unknown>).gate = {
      passed: true,
      required: true,
      failure_reason: null
    };
  }
  if (template.debate && typeof template.debate === "object" && "execution_trace_redactable" in template.debate) {
    (bundle.debate as Record<string, unknown>).execution_trace_redactable = template.debate.execution_trace_redactable;
  }

  // Initialize display.what_user_saw if needed
  if (!bundle.display) {
    bundle.display = { what_user_saw: {} } as NonNullable<Bundle["display"]>;
  }
  const displayObj = bundle.display as Record<string, unknown>;
  if (!displayObj.what_user_saw) {
    displayObj.what_user_saw = {} as Record<string, unknown>;
  }
  const whatUserSaw = displayObj.what_user_saw as Record<string, unknown>;

  // Add synthesis_style to display.what_user_saw
  if (debateConfig?.synthesis_style) {
    whatUserSaw.synthesis_style = debateConfig.synthesis_style;
  }

  // Record what user requested for reproducibility (mirror user settings)
  if (userRequestedSettings) {
    whatUserSaw.settings = userRequestedSettings;
  }

  // Add warnings to display.what_user_saw for warn mode
  const debateOutputObj = debateOutput as { evidence_violations?: Array<{ message: string }> };
  if (debateOutputObj?.evidence_violations && debateOutputObj.evidence_violations.length > 0) {
    // Check if evidence_strictness is "warn" (violations would be attached but not fail)
    const evidenceStrictness = debateConfig?.evidence_strictness;
    // Default to "warn" if not specified and not stub mode
    const isStubMode = debateConfig?.model_pool?.[0]?.provider === "stub" ||
      process.env.USE_REAL_MODELS === "false";
    const effectiveStrictness = evidenceStrictness || (isStubMode ? "log_only" : "warn");

    if (effectiveStrictness === "warn") {
      // Add warnings array
      const warnings = debateOutputObj.evidence_violations.map((v) => ({
        type: "evidence_violation",
        message: v.message,
        severity: "warning"
      }));
      whatUserSaw.warnings = warnings;
    }
  }

  const outputForDisplay =
    bundle.debate && typeof bundle.debate === "object" && "debate_output" in bundle.debate
      ? (bundle.debate.debate_output as Record<string, unknown>)
      : null;
  const diagnosticsForDisplay = outputForDisplay?.claim_evidence_diagnostics;
  if (Array.isArray(diagnosticsForDisplay) && diagnosticsForDisplay.length > 0) {
    displayObj.expected_claim_evidence_diagnostics = true;
  }
  const scenarioForDisplay = outputForDisplay?.simulation_model;
  if (scenarioForDisplay && typeof scenarioForDisplay === "object") {
    displayObj.expected_scenario_simulator = true;
  }

  return bundle;
}

/**
 * Compute bundle commitment (merkle_root and bundle_hash).
 */
export function computeBundleCommitment(bundle: Bundle): {
  merkleRoot: string;
  bundleHash: string;
} {
  const { merkleRoot, bundleHash: computedBundleHash } = recomputeBundleCommitment(bundle);

  return {
    merkleRoot: formatHashString(merkleRoot),
    bundleHash: formatHashString(computedBundleHash)
  };
}
