/**
 * Fastify server for the API orchestrator.
 */

import { bootstrapEnvFromDotenv } from "./bootstrap-env.js";
bootstrapEnvFromDotenv();

import Fastify, { type FastifyError } from "fastify";
import cors from "@fastify/cors";
import {
  createSession,
  getSession,
  updateSession,
  disconnectPrisma,
  getPrismaClient,
  createRevision
} from "@trident/db";
import jsonpatch from "fast-json-patch";
import { generateQuestions } from "./inquiry.js";
import { assembleBundle, computeBundleCommitment, generateDebateOutput } from "./bundle.js";
import type { DebateInput } from "@trident/debate-engine";
import type { EvidencePack } from "@trident/evidence-pack";
import type { JudgeResult } from "@trident/judge";
import { createCommitmentRecord, submitToLedger } from "./commitment.js";
import type { Bundle, Receipt } from "@trident/verifier";
import { getAllowedOrigins, initConfig } from "./config.js";
import { requestIdHook, logRequestStart, logRequestEnd, getRequestId } from "./logging.js";
import { metricsStore } from "./metrics.js";
import { rateLimitMiddleware } from "./rate-limit.js";
import { authMiddleware } from "./auth.js";
import { validateEnvOrThrow } from "@trident/common";
import { API_ENV_SCHEMA } from "./env-schema.js";
import {
  createIdleDebateRunStatus,
  getDebateRunStatus,
  markDebateRunCompleted,
  markDebateRunFailed,
  markDebateStageEnd,
  markDebateStageError,
  markDebateStageStart,
  startDebateRunStatus
} from "./debate-status.js";
import { DEFAULT_MODEL_PROVIDER, resolveDefaultModelName } from "@trident/model-providers";
import { registerObservabilitySinks } from "./observability-bootstrap.js";
import { evaluateOperationalAlerts } from "./alert-evaluator.js";
import { inferHttpRouteKey } from "./route-metrics.js";

/** Strip commitment + revision for RFC6902 lineage diff (revision carries the patch list). */
function bundleForLineageDiff(b: Record<string, unknown>): Record<string, unknown> {
  const o = JSON.parse(JSON.stringify(b)) as Record<string, unknown>;
  delete o.commitment;
  delete o.revision;
  return o;
}

/** Avoid `[object Object]` when handlers throw structured plain objects (e.g. INSUFFICIENT_POSITIONS). */
function formatCaughtErrorForLog(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (error && typeof error === "object") {
    const o = error as Record<string, unknown>;
    if (typeof o.message === "string" && o.message.trim()) {
      return o.message;
    }
    try {
      return JSON.stringify(error);
    } catch {
      if (typeof o.code === "string") {
        return o.code;
      }
    }
  }
  return String(error);
}

// Initialize and validate configuration
 
console.log("[SERVER] Module loaded, initializing config...");
initConfig();
registerObservabilitySinks();

console.log("[SERVER] Config initialized, about to call start()...");

const fastify = Fastify({
  logger: true
});

function logDebateStage(
  logger: {
    info: (_obj: unknown) => void;
    warn?: (_obj: unknown) => void;
    error?: (_obj: unknown) => void;
  } | undefined,
  level: "info" | "warn" | "error",
  payload: Record<string, unknown>
): void {
  if (!logger || typeof logger.info !== "function") return;
  if (level === "warn" && typeof logger.warn === "function") {
    logger.warn(payload);
    return;
  }
  if (level === "error" && typeof logger.error === "function") {
    logger.error(payload);
    return;
  }
  logger.info(payload);
}

function observabilityModelFields(): { model_provider: string; model_name: string } {
  const model_provider = process.env.MODEL_PROVIDER || DEFAULT_MODEL_PROVIDER;
  return {
    model_provider,
    model_name: process.env.MODEL_NAME || resolveDefaultModelName(model_provider)
  };
}

function debateOpsLog(
  logger: Parameters<typeof logDebateStage>[0],
  level: Parameters<typeof logDebateStage>[1],
  sessionId: string,
  payload: Record<string, unknown>
): void {
  logDebateStage(logger, level, {
    ...observabilityModelFields(),
    session_id: sessionId,
    ...payload
  });
}

// Configure Fastify to allow empty JSON bodies (for optional body endpoints)
// Remove default JSON parser and add custom one that handles empty bodies
fastify.removeContentTypeParser("application/json");
fastify.addContentTypeParser("application/json", { parseAs: "string" }, (req, body, done) => {
  try {
    // Allow empty body - return empty object
    if (!body || body === "" || body === null || body === undefined) {
      done(null, {});
      return;
    }
    const json = JSON.parse(body as string);
    done(null, json);
  } catch (err) {
    done(err as Error, undefined);
  }
});

// Add request ID hook
fastify.addHook("onRequest", requestIdHook);
fastify.addHook("onRequest", async (request, reply) => {
  const startTime = Date.now();
   
  (request as any).startTime = startTime;
  
  // Only log if logger is available
  if (fastify.log && typeof fastify.log.info === "function") {
    logRequestStart(fastify.log, request);
  }

  // Add rate limiting
  await rateLimitMiddleware(request, reply);

  // Add auth (after rate limiting)
  await authMiddleware(request, reply);
});

fastify.addHook("onResponse", async (request, reply) => {
  const startTime = (request as { startTime?: number }).startTime;
  if (startTime) {
    if (fastify.log && typeof fastify.log.info === "function") {
      logRequestEnd(fastify.log, request, reply, startTime);
    }

    const duration = Date.now() - startTime;
    const pathOnly = request.url.split("?")[0] ?? request.url;
    const routeKey = inferHttpRouteKey(pathOnly);
    metricsStore.recordHttpResponse(routeKey, reply.statusCode);
    metricsStore.recordLatency(duration);
    evaluateOperationalAlerts(fastify.log);
  }
});

/**
 * Ensure unhandled route errors always return JSON with request_id and a usable message
 * (avoids empty bodies / opaque 500s for the UI client).
 */
fastify.setErrorHandler((error: FastifyError, request, reply) => {
  if (reply.sent) {
    return;
  }
  const requestId = getRequestId(request);
  const statusCode = error.statusCode ?? 500;
  fastify.log.error({ err: error, requestId }, error.message);

  if (error.validation) {
    return reply
      .header("X-Request-ID", requestId)
      .header("X-API-Version", "1.0.0")
      .header("X-Schemas-Version", "rb.v1,receipt.v1")
      .code(400)
      .send({
        error: "Bad Request",
        message: error.message,
        request_id: requestId,
        validation: error.validation
      });
  }

  return reply
    .header("X-Request-ID", requestId)
    .header("X-API-Version", "1.0.0")
    .header("X-Schemas-Version", "rb.v1,receipt.v1")
    .code(statusCode)
    .send({
      error: error.name || "Error",
      message: error.message || "An unexpected error occurred",
      request_id: requestId,
      statusCode
    });
});

// Register CORS plugin (will be registered in start function)

/**
 * POST /v1/sessions
 * Create a new session.
 */
fastify.post<{ Body: { query?: string } }>("/v1/sessions", async (request, reply) => {
  try {
    // Handle empty or missing body gracefully
    const body = request.body || {};
    const query = typeof body === "object" && "query" in body ? body.query : undefined;
    
    const session = await createSession(
      query && query.trim()
        ? {
          user_query: query.trim(),
          context: {}
        }
        : undefined
    );

    return reply
      .header("X-API-Version", "1.0.0")
      .header("X-Schemas-Version", "rb.v1,receipt.v1")
      .code(201)
      .send({
        session_id: session.id,
        created_at: session.createdAt
      });
  } catch (error) {
    const requestId = getRequestId(request);
    fastify.log.error({ err: error, requestId }, "Failed to create session");
    const detailText = error instanceof Error ? error.message : String(error);
    return reply
      .header("X-API-Version", "1.0.0")
      .header("X-Schemas-Version", "rb.v1,receipt.v1")
      .header("X-Request-ID", requestId)
      .code(500)
      .send({
        error: "Failed to create session",
        message: detailText,
        details: detailText,
        request_id: requestId
      });
  }
});

/**
 * POST /v1/sessions/:id/inquiry/questions
 * Generate 3-7 contextual clarifying questions.
 * Uses LLM when USE_REAL_MODELS=true, otherwise falls back to stub questions.
 */
fastify.post<{
  Params: { id: string };
  Body?: {
    constraints?: {
      min_questions?: number;
      max_questions?: number;
      focus_areas?: string[];
    };
  };
}>(
  "/v1/sessions/:id/inquiry/questions",
  async (request, reply) => {
    const { id } = request.params;
    const session = await getSession(id);

    if (!session) {
      return reply
        .header("X-API-Version", "1.0.0")
        .header("X-Schemas-Version", "rb.v1,receipt.v1")
        .code(404)
        .send({
          error: "Session not found",
          session_id: id
        });
    }

    if (!session.query?.user_query) {
      return reply
        .header("X-API-Version", "1.0.0")
        .header("X-Schemas-Version", "rb.v1,receipt.v1")
        .code(400)
        .send({
          error: "Query not set for this session"
        });
    }

    const requestId = getRequestId(request);
    const inquiryStart = Date.now();
    request.log.info({
      event: "inquiry.questions.start",
      requestId,
      session_id: id,
      ...observabilityModelFields()
    });

    const questions = await generateQuestions(
      session.query.user_query,
      request.body?.constraints,
      {
        requestId,
        logger: request.log
      }
    );

    const inquiryDuration = Date.now() - inquiryStart;
    metricsStore.recordInquiryQuestions(inquiryDuration);
    request.log.info({
      event: "inquiry.questions.end",
      requestId,
      session_id: id,
      duration_ms: inquiryDuration,
      question_count: Array.isArray(questions) ? questions.length : 0,
      ...observabilityModelFields()
    });

    // Store questions in session
    await updateSession(id, {
      inquiry: {
        questions,
        gate: {
          passed: false,
          required: true,
          failure_reason: null
        }
      }
    });

    return reply
      .header("X-API-Version", "1.0.0")
      .header("X-Schemas-Version", "rb.v1,receipt.v1")
      .code(200)
      .send({
        questions
      });
  }
);

/**
 * POST /v1/sessions/:id/inquiry/answers
 * Store answers and mark inquiry gate as passed.
 */
fastify.post<{
  Params: { id: string };
  Body?: { answers?: Array<{ q_id: string; answer: string }> };
}>("/v1/sessions/:id/inquiry/answers", async (request, reply) => {
  const { id } = request.params;
  const session = await getSession(id);

  if (!session) {
    return reply
      .header("X-API-Version", "1.0.0")
      .header("X-Schemas-Version", "rb.v1,receipt.v1")
      .code(404)
      .send({
        error: "Session not found",
        session_id: id
      });
  }

  if (!session.inquiry?.questions) {
    return reply
      .header("X-API-Version", "1.0.0")
      .header("X-Schemas-Version", "rb.v1,receipt.v1")
      .code(400)
      .send({
        error: "Questions not generated for this session. Call /inquiry/questions first."
      });
  }

  const answers = request.body?.answers ?? [];

  // Validate answers are a subset of known question ids (user may skip some/all).
  const questionIds = new Set(session.inquiry.questions.map((q) => q.q_id));
  const answerIds = new Set(answers.map((a) => a.q_id));

  if (![...answerIds].every((qid) => questionIds.has(qid))) {
    return reply
      .header("X-API-Version", "1.0.0")
      .header("X-Schemas-Version", "rb.v1,receipt.v1")
      .code(400)
      .send({
        error: "Answers contain unknown question ids",
        received_q_ids: [...answerIds]
      });
  }

  // Normalize answers: persist an explicit record for every question, including skipped ones.
  const providedAnswerById = new Map(
    answers.map((a) => [a.q_id, (typeof a.answer === "string" ? a.answer.trim() : "")] as const)
  );
  const answersWithSource = session.inquiry.questions.map((q) => {
    const value = providedAnswerById.get(q.q_id);
    if (typeof value === "string" && value.length > 0) {
      return {
        q_id: q.q_id,
        answer: value,
        source: "user"
      };
    }
    return {
      q_id: q.q_id,
      answer: "SKIPPED_BY_USER",
      source: "skipped"
    };
  });
  const skippedCount = answersWithSource.filter((a) => a.source === "skipped").length;

  // Update session with answers and mark gate as passed
  await updateSession(id, {
    inquiry: {
      ...session.inquiry,
      answers: answersWithSource,
      gate: {
        passed: true,
        required: true,
        failure_reason: skippedCount > 0 ? "inquiry_skipped_by_user" : null
      }
    }
  });

  return reply
    .header("X-API-Version", "1.0.0")
    .header("X-Schemas-Version", "rb.v1,receipt.v1")
    .code(200)
    .send({
      gate: {
        passed: true,
        required: true,
        failure_reason: skippedCount > 0 ? "inquiry_skipped_by_user" : null
      },
      answered_count: answersWithSource.length - skippedCount,
      skipped_count: skippedCount
    });
});

/**
 * GET /v1/sessions/:id/debate/status
 * Returns live status for an in-flight or last completed debate run.
 */
fastify.get<{ Params: { id: string } }>("/v1/sessions/:id/debate/status", async (request, reply) => {
  const { id } = request.params;
  const session = await getSession(id);

  if (!session) {
    return reply
      .header("X-API-Version", "1.0.0")
      .header("X-Schemas-Version", "rb.v1,receipt.v1")
      .code(404)
      .send({
        error: "Session not found",
        session_id: id
      });
  }

  const status = getDebateRunStatus(id);
  const payload = status ?? createIdleDebateRunStatus(id);
  const currentStage =
    payload.stages.find((s) => s.state === "running") ??
    [...payload.stages].reverse().find((s) => s.state === "failed" || s.state === "completed") ??
    null;

  return reply
    .header("X-API-Version", "1.0.0")
    .header("X-Schemas-Version", "rb.v1,receipt.v1")
    .code(200)
    .send({
      ...payload,
      has_bundle: !!session.bundle,
      current_stage: currentStage
    });
});

/**
 * POST /v1/sessions/:id/debate/run
 * Run debate and return verifiable bundle + receipt.
 * 
 * Request body (optional):
 * {
 *   debate_config?: {
 *     evidence_strictness?: "log_only" | "warn" | "hard_fail";
 *     synthesis_style?: "minimal" | "detailed" | "crux_focused";
 *     min_positions?: number;
 *     target_positions?: number;
 *     stance_provider_map?: Record<string, { provider: string; model: string }>;
 *   };
 *   retrieval_config?: {
 *     max_retrieved?: number;
 *     domain_allowlist?: string[];
 *     min_confidence?: number;
 *     recency_days?: number;
 *   };
 *   evidence_pack?: {
 *     provided?: Array<{ uri: string; title?: string; snippet?: string }>;
 *     constraints?: { max_provided?: number; max_retrieved?: number; max_decoy?: number };
 *   };
 *   ablation?: {
 *     num_stances?: number;
 *     evidence_strictness?: boolean;
 *     inquiry_gate?: boolean;
 *     synthesis_style?: "minimal" | "detailed" | "crux_focused";
 *   };
 * }
 * 
 * Note: `ablation` and `evidence_pack.constraints` are deprecated but still supported for backward compatibility.
 * New clients should use `debate_config` and `retrieval_config`.
 */
fastify.post<{
  Params: { id: string };
  Body?: {
    debate_config?: {
      evidence_strictness?: "log_only" | "warn" | "hard_fail";
      synthesis_style?: "minimal" | "detailed" | "crux_focused";
      min_positions?: number;
      target_positions?: number;
      fast_mode?: boolean;
      stance_provider_map?: Record<string, { provider: string; model: string }>;
    };
    retrieval_config?: {
      max_retrieved?: number;
      domain_allowlist?: string[];
      min_confidence?: number;
      recency_days?: number;
      max_evidence_items?: number;
      min_provider_diversity?: number;
    };
    evidence_pack?: {
      provided?: Array<{ uri: string; title?: string; snippet?: string }>;
      constraints?: { max_provided?: number; max_retrieved?: number; max_decoy?: number };
      retrieval_config?: { max_evidence_items?: number; min_provider_diversity?: number };
    };
    ablation?: {
      num_stances?: number;
      evidence_strictness?: boolean;
      inquiry_gate?: boolean;
      synthesis_style?: "minimal" | "detailed" | "crux_focused";
    };
  };
}>(
  "/v1/sessions/:id/debate/run",
  async (request, reply) => {
    const debateStartTime = Date.now();
    const requestId = getRequestId(request);
    const { id } = request.params;

    try {
      const session = await getSession(id);

      if (!session) {
        return reply
          .header("X-API-Version", "1.0.0")
          .header("X-Schemas-Version", "rb.v1,receipt.v1")
          .code(404)
          .send({
            error: "Session not found",
            session_id: id
          });
      }

      if (!session.query?.user_query) {
        return reply
          .header("X-API-Version", "1.0.0")
          .header("X-Schemas-Version", "rb.v1,receipt.v1")
          .code(400)
          .send({
            error: "Query not set for this session"
          });
      }

      startDebateRunStatus(id, requestId);

      // Extract config from request body (new structure takes precedence over deprecated ablation)
      const userDebateConfig = request.body?.debate_config;
      const userRetrievalConfig = request.body?.retrieval_config;
      const ablationConfig = request.body?.ablation; // Deprecated but still supported

      // Check inquiry gate: if ablation config disables it, allow proceeding without inquiry
      const inquiryGateEnabled = ablationConfig?.inquiry_gate !== false; // Default to true if not specified

      if (inquiryGateEnabled && (!session.inquiry?.answers || !session.inquiry.gate?.passed)) {
        // Graceful skip path: if questions exist, auto-mark unanswered questions as skipped
        // so users can proceed even when they decline clarifications.
        if (session.inquiry?.questions && session.inquiry.questions.length > 0) {
          const skippedAnswers = session.inquiry.questions.map((q) => ({
            q_id: q.q_id,
            answer: "SKIPPED_BY_USER",
            source: "skipped"
          }));
          await updateSession(id, {
            inquiry: {
              ...session.inquiry,
              answers: skippedAnswers,
              gate: {
                passed: true,
                required: true,
                failure_reason: "inquiry_skipped_by_user"
              }
            }
          });
          session.inquiry.answers = skippedAnswers;
          session.inquiry.gate = {
            passed: true,
            required: true,
            failure_reason: "inquiry_skipped_by_user"
          };
        } else {
          return reply
            .header("X-API-Version", "1.0.0")
            .header("X-Schemas-Version", "rb.v1,receipt.v1")
            .code(400)
            .send({
              error: "Inquiry gate not passed. Submit answers first."
            });
        }
      }
      const evidencePackInput = request.body?.evidence_pack;

      // Merge retrieval config: new structure takes precedence over deprecated evidence_pack.constraints
      const retrievalConfig = {
        max_retrieved: userRetrievalConfig?.max_retrieved ?? evidencePackInput?.constraints?.max_retrieved ?? 0,
        domain_allowlist: userRetrievalConfig?.domain_allowlist ?? [],
        min_confidence: userRetrievalConfig?.min_confidence ?? 0.0,
        recency_days: userRetrievalConfig?.recency_days ?? 30
      };

      // Generate debate output (fixture mode or debate-engine mode)
      let debateOutput: unknown;
      let debateConfig: DebateInput["debate_config"] | undefined;
      let evidencePack: EvidencePack | undefined;
      let judgeResult: JudgeResult | undefined;
      let userRequestedSettings: Record<string, unknown> | undefined;
      try {
        const debateGenerateStart = Date.now();
        markDebateStageStart(id, "debate_generate");
        debateOpsLog(request.log, "info", id, {
          event: "debate.run.stage.start",
          request_id: requestId,
          stage: "debate_generate"
        });
        // Build evidence pack from request body or defaults
        const debateResult = await generateDebateOutput(
          session.query.user_query,
          {
            jurisdiction: null,
            time_horizon: null,
            audience: null,
            constraints: [],
            definitions: []
          },
          session.inquiry?.answers || [],
          {
            provided: evidencePackInput?.provided || [],
            constraints: {
              max_provided: evidencePackInput?.constraints?.max_provided ?? 10,
              max_retrieved: retrievalConfig.max_retrieved,
              max_decoy: evidencePackInput?.constraints?.max_decoy ?? 0,
              domain_allowlist: retrievalConfig.domain_allowlist,
              min_confidence: retrievalConfig.min_confidence,
              recency_days: retrievalConfig.recency_days
            },
            retrieval_config: (() => {
              const max = userRetrievalConfig?.max_evidence_items ?? evidencePackInput?.retrieval_config?.max_evidence_items;
              const min = userRetrievalConfig?.min_provider_diversity ?? evidencePackInput?.retrieval_config?.min_provider_diversity;
              return {
                ...(max !== undefined ? { max_evidence_items: max } : {}),
                ...(min !== undefined ? { min_provider_diversity: min } : {})
              };
            })()
          },
          (() => {
            // Merge new debate_config with deprecated ablation config
            const numStances = userDebateConfig?.min_positions ?? userDebateConfig?.target_positions ?? ablationConfig?.num_stances;
            const evidenceStrictness = userDebateConfig?.evidence_strictness ??
              (ablationConfig?.evidence_strictness !== undefined
                ? (ablationConfig.evidence_strictness ? "warn" : "log_only")
                : undefined);
            const synthesisStyle = userDebateConfig?.synthesis_style ?? ablationConfig?.synthesis_style;
            return {
              ...(numStances !== undefined ? { num_stances: numStances } : {}),
              ...(evidenceStrictness !== undefined ? { evidence_strictness: evidenceStrictness } : {}),
              ...(ablationConfig?.inquiry_gate !== undefined ? { inquiry_gate: ablationConfig.inquiry_gate } : {}),
              ...(synthesisStyle !== undefined ? { synthesis_style: synthesisStyle } : {}),
              ...(userDebateConfig?.fast_mode !== undefined ? { fast_mode: userDebateConfig.fast_mode } : {}),
              ...(userDebateConfig?.stance_provider_map ? { stance_provider_map: userDebateConfig.stance_provider_map } : {})
            };
          })(),
          session.inquiry?.questions
        );
        debateOpsLog(request.log, "info", id, {
          event: "debate.run.stage.end",
          request_id: requestId,
          stage: "debate_generate",
          duration_ms: Date.now() - debateGenerateStart
        });
        markDebateStageEnd(id, "debate_generate");
        metricsStore.recordDebateStageDuration("debate_generate", Date.now() - debateGenerateStart);

        // Record what user requested for reproducibility
        userRequestedSettings = {
          debate_config: userDebateConfig ? {
            evidence_strictness: userDebateConfig.evidence_strictness,
            synthesis_style: userDebateConfig.synthesis_style,
            min_positions: userDebateConfig.min_positions,
            target_positions: userDebateConfig.target_positions,
            fast_mode: userDebateConfig.fast_mode,
            stance_provider_map: userDebateConfig.stance_provider_map
          } : undefined,
          retrieval_config: userRetrievalConfig ? {
            max_retrieved: userRetrievalConfig.max_retrieved,
            domain_allowlist: userRetrievalConfig.domain_allowlist,
            min_confidence: userRetrievalConfig.min_confidence,
            recency_days: userRetrievalConfig.recency_days
          } : undefined
        };

        debateOutput = debateResult.debateOutput;
        debateConfig = debateResult.debateConfig as DebateInput["debate_config"] & { model_run_lock?: unknown };
        evidencePack = debateResult.evidencePack;
        judgeResult = debateResult.judgeResult;

        if (!debateOutput) {
          metricsStore.incrementProviderError();
          metricsStore.recordSemanticError("DEBATE_GENERATION_FAILED");
          markDebateRunFailed(id, "Failed to generate debate output");
          return reply
            .header("X-API-Version", "1.0.0")
            .header("X-Schemas-Version", "rb.v1,receipt.v1")
            .code(500)
            .send({
              error: "Failed to generate debate output"
            });
        }

        const doPositions = (debateOutput as { positions?: unknown[] })?.positions;
        if (!Array.isArray(doPositions) || doPositions.length < 2) {
          metricsStore.incrementProviderError();
          markDebateRunFailed(
            id,
            `Debate must contain at least 2 positions, got ${Array.isArray(doPositions) ? doPositions.length : 0}`
          );
          metricsStore.recordSemanticError("DEFAULT_DISSENT");
          return reply
            .header("X-API-Version", "1.0.0")
            .header("X-Schemas-Version", "rb.v1,receipt.v1")
            .code(500)
            .send({
              error: "Default dissent not satisfied",
              code: "DEFAULT_DISSENT",
              details: `Debate must contain at least 2 positions, got ${Array.isArray(doPositions) ? doPositions.length : 0}`
            });
        }

        const expectedPersonasRaw =
          Array.isArray(debateConfig?.personas) && debateConfig.personas.length >= 2
            ? debateConfig.personas
            : ["PROPONENT", "DEVILS_ADVOCATE"];
        const expectedPersonas = expectedPersonasRaw
          .filter((p): p is string => typeof p === "string" && p.trim().length > 0)
          .map((p) => p.trim().toLowerCase());

        // If model output drifts (duplicate/missing stances), canonically relabel by configured personas.
        // This preserves default-dissent guarantees without introducing placeholders.
        const normalizeOutputStances = (): void => {
          for (let i = 0; i < doPositions.length; i++) {
            const pos = doPositions[i];
            if (!pos || typeof pos !== "object") continue;
            const desired = expectedPersonas[i];
            if (!desired) continue;
            (pos as { stance?: unknown }).stance = desired.toUpperCase();
            (pos as { stance_id?: unknown }).stance_id = `${desired}_position`;
          }
        };

        const computeUniqueStances = (): Set<string> =>
          new Set(
            doPositions
              .map((p) => {
                if (!p || typeof p !== "object") return "";
                const stance = (p as { stance?: unknown }).stance;
                return typeof stance === "string" ? stance.trim().toLowerCase() : "";
              })
              .filter((s) => s.length > 0)
          );

        let uniqueStances = computeUniqueStances();
        if (uniqueStances.size < 2) {
          normalizeOutputStances();
          uniqueStances = computeUniqueStances();
        }

        if (uniqueStances.size < 2) {
          const rawStances = doPositions
            .map((p) => {
              if (!p || typeof p !== "object") return "";
              const stance = (p as { stance?: unknown }).stance;
              return typeof stance === "string" ? stance.trim().toLowerCase() : "";
            })
            .filter((s) => s.length > 0);
          metricsStore.incrementProviderError();
          markDebateRunFailed(
            id,
            `Positions must represent at least 2 different stances, got ${uniqueStances.size}`
          );
          metricsStore.recordSemanticError("DEFAULT_DISSENT");
          return reply
            .header("X-API-Version", "1.0.0")
            .header("X-Schemas-Version", "rb.v1,receipt.v1")
            .code(500)
            .send({
              error: "Default dissent not satisfied",
              code: "DEFAULT_DISSENT",
              details: `Positions must represent at least 2 different stances, got ${uniqueStances.size}; positions=${doPositions.length}; stances=${rawStances.join(",")}`
            });
        }

        // Track successful debate run
        metricsStore.incrementDebateRun();
      } catch (error) {
        const errText = formatCaughtErrorForLog(error);
        markDebateStageError(id, "debate_generate", errText);
        debateOpsLog(request.log, "error", id, {
          event: "debate.run.stage.error",
          request_id: requestId,
          stage: "debate_generate",
          duration_ms: Date.now() - debateStartTime,
          error: errText
        });
        // Handle evidence strictness hard_fail errors (HTTP 422)
        if (error && typeof error === "object" && "code" in error && error.code === "EVIDENCE_STRICT_FAIL") {
          markDebateRunFailed(
            id,
            (error as { message?: string }).message || "Evidence discipline violations"
          );
          metricsStore.incrementDebateFail422();
          metricsStore.recordSemanticError("EVIDENCE_STRICT_FAIL");
          return reply
            .header("X-API-Version", "1.0.0")
            .header("X-Schemas-Version", "rb.v1,receipt.v1")
            .code(422)
            .send({
              code: "EVIDENCE_STRICT_FAIL",
              violations: (error as { violations?: unknown }).violations || [],
              message: (error as { message?: string }).message || "Evidence discipline violations",
              details: (error as { details?: string[] }).details || []
            });
        }

        if (error && typeof error === "object" && "code" in error && error.code === "INSUFFICIENT_POSITIONS") {
          const ins = error as {
            message?: string;
            details?: string[];
            failed_positions?: string[];
            trace_summary?: Array<{ class: string; stage: string; stance?: string; message_key: string }>;
          };
          markDebateRunFailed(
            id,
            ins.message || "Insufficient valid positions from model output; retry may succeed."
          );
          return reply
            .header("X-API-Version", "1.0.0")
            .header("X-Schemas-Version", "rb.v1,receipt.v1")
            .code(424)
            .send({
              error: "Insufficient valid positions",
              code: "INSUFFICIENT_POSITIONS",
              message:
                ins.message ||
                "The model did not return enough valid stance outputs. Retry the debate run or adjust time budget / provider settings.",
              details: ins.details ?? [],
              failed_positions: ins.failed_positions ?? [],
              trace_summary: ins.trace_summary ?? []
            });
        }

        markDebateRunFailed(id, error instanceof Error ? error.message : String(error));
        metricsStore.incrementProviderError();
        metricsStore.recordSemanticError("DEBATE_GENERATION_FAILED");
        return reply
          .header("X-API-Version", "1.0.0")
          .header("X-Schemas-Version", "rb.v1,receipt.v1")
          .code(500)
          .send({
            error: "Failed to generate debate output",
            details: error instanceof Error ? error.message : String(error)
          });
      }

      // Assemble bundle
      const bundleAssembleStart = Date.now();
      markDebateStageStart(id, "bundle_assemble");
      debateOpsLog(request.log, "info", id, {
        event: "debate.run.stage.start",
        request_id: requestId,
        stage: "bundle_assemble"
      });
      const bundle = await assembleBundle(
        id,
        session.query.user_query,
        session.inquiry?.questions || [],
        session.inquiry?.answers || [],
        debateOutput,
        debateConfig,
        evidencePack,
        judgeResult,
        userRequestedSettings
      );
      debateOpsLog(request.log, "info", id, {
        event: "debate.run.stage.end",
        request_id: requestId,
        stage: "bundle_assemble",
        duration_ms: Date.now() - bundleAssembleStart
      });
      markDebateStageEnd(id, "bundle_assemble");
      metricsStore.recordDebateStageDuration("bundle_assemble", Date.now() - bundleAssembleStart);

      const prevBundle = session.bundle;
      const prevHash = prevBundle?.commitment?.bundle_hash;
      const existingArchive = (session.bundlesByHash ?? {}) as Record<string, Bundle>;

      let bundlesByHash: Record<string, Bundle> = { ...existingArchive };
      if (prevHash && prevBundle) {
        bundlesByHash = {
          ...bundlesByHash,
          [prevHash]: JSON.parse(JSON.stringify(prevBundle)) as Bundle
        };
        const parentDoc = bundleForLineageDiff(prevBundle as Record<string, unknown>);
        const childDoc = bundleForLineageDiff(bundle as Record<string, unknown>);
        const patch = jsonpatch.compare(parentDoc, childDoc);
        bundle.revision = {
          parent_bundle_hash: prevHash,
          description: "Re-run debate",
          json_patch_rfc6902: patch
        } as Bundle["revision"];
      }

      // Compute bundle commitment (includes revision / lineage in the Merkle tree)
      const { merkleRoot, bundleHash } = computeBundleCommitment(bundle);

      // Add commitment to bundle
      bundle.commitment = {
        bundle_hash: bundleHash,
        merkle_root: merkleRoot
      };

      // Create commitment record
      const commitId = `cmt_${id.replace("sess_", "").padStart(8, "0")}`;
      const commitmentRecord = createCommitmentRecord(bundleHash, merkleRoot, commitId, {
        debate_id: id,
        request_id: requestId,
        ingestion_source: "api.debate.run",
      });

      // Submit to ledger
      let ledgerResponse;
      const ledgerSubmitStart = Date.now();
      markDebateStageStart(id, "ledger_submit");
      debateOpsLog(request.log, "info", id, {
        event: "debate.run.stage.start",
        request_id: requestId,
        stage: "ledger_submit"
      });
      try {
        ledgerResponse = await submitToLedger(commitmentRecord);
        debateOpsLog(request.log, "info", id, {
          event: "debate.run.stage.end",
          request_id: requestId,
          stage: "ledger_submit",
          duration_ms: Date.now() - ledgerSubmitStart
        });
        markDebateStageEnd(id, "ledger_submit");
        metricsStore.recordDebateStageDuration("ledger_submit", Date.now() - ledgerSubmitStart);
      } catch (error) {
        markDebateStageError(
          id,
          "ledger_submit",
          error instanceof Error ? error.message : String(error)
        );
        markDebateRunFailed(id, error instanceof Error ? error.message : String(error));
        debateOpsLog(request.log, "error", id, {
          event: "debate.run.stage.error",
          request_id: requestId,
          stage: "ledger_submit",
          duration_ms: Date.now() - ledgerSubmitStart,
          error: error instanceof Error ? error.message : String(error)
        });
        metricsStore.recordSemanticError("LEDGER_SUBMIT_FAILED");
        const detail = error instanceof Error ? error.message : String(error);
        return reply
          .header("X-API-Version", "1.0.0")
          .header("X-Schemas-Version", "rb.v1,receipt.v1")
          .code(503)
          .send({
            error: "Failed to submit to ledger",
            message: detail,
            details: detail,
            hint:
              "Ensure the transparency ledger is running (e.g. pnpm --filter @trident/ledger dev) and TRIDENT_LEDGER_BASE_URL matches it."
          });
      }

      // Construct receipt
      const receipt: Receipt = {
        receipt_version: "receipt.v1",
        bundle_hash: bundleHash,
        commit_id: commitId,
        commitment_record: commitmentRecord,
        inclusion_proof: ledgerResponse.inclusion_proof as Receipt["inclusion_proof"],
        merkle_root: merkleRoot,
        sth: ledgerResponse.sth as Receipt["sth"],
        verifier_hints: {
          canonicalization: "RFC8785_JCS",
          hash_alg: "SHA-256",
          ledger_log_hashing: "LOGLEAF_V1/LOGNODE_V1",
          merkle_alg: "MERKLE_V1"
        }
      };

      // Add ledger receipt to bundle commitment before persisting (matches client response)
      if (bundle.commitment) {
        bundle.commitment.ledger_receipt = {
          commit_id: commitId,
          inclusion_proof: receipt.inclusion_proof,
          sth: receipt.sth
        };
      }

      // Add version metadata to bundle
      if (!bundle.meta) {
        (bundle as Record<string, unknown>).meta = {};
      }
      const bundleMeta = bundle.meta as Record<string, unknown>;
      bundleMeta.api_version = "1.0.0";
      bundleMeta.schemas_version = "rb.v1,receipt.v1";

      // Store bundle, receipt, and bundle archive for parent-by-hash API
      markDebateStageStart(id, "persist_session");
      const persistStageStart = Date.now();
      await updateSession(id, {
        bundle,
        receipt,
        debateOutput,
        bundlesByHash
      });

      if (prevHash) {
        try {
          const patch =
            bundle.revision && typeof bundle.revision === "object"
              ? ((bundle.revision as Record<string, unknown>).json_patch_rfc6902 as unknown[])
              : [];
          await createRevision(id, prevHash, bundleHash, Array.isArray(patch) ? patch : []);
        } catch (revErr) {
          fastify.log.warn({ err: revErr }, "createRevision failed (non-fatal)");
        }
      }
      markDebateStageEnd(id, "persist_session");
      metricsStore.recordDebateStageDuration("persist_session", Date.now() - persistStageStart);

      const debateLatency = Date.now() - debateStartTime;
      metricsStore.recordDebateRunWall(debateLatency);
      metricsStore.recordDebateStageDuration("debate_run_wall", debateLatency);
      markDebateRunCompleted(id);

      return reply
        .header("X-API-Version", "1.0.0")
        .header("X-Schemas-Version", "rb.v1,receipt.v1")
        .code(200)
        .send({
          bundle,
          receipt
        });
    } catch (error) {
      markDebateRunFailed(id, error instanceof Error ? error.message : String(error));
      debateOpsLog(request.log, "error", id, {
        event: "debate.run.stage.error",
        request_id: requestId,
        stage: "debate_run_total",
        duration_ms: Date.now() - debateStartTime,
        error: error instanceof Error ? error.message : String(error)
      });
      // Handle any unexpected errors
      return reply
        .header("X-API-Version", "1.0.0")
        .header("X-Schemas-Version", "rb.v1,receipt.v1")
        .code(500)
        .send({
          error: "Internal server error",
          details: error instanceof Error ? error.message : String(error)
        });
    }
  }
);

/**
 * GET /health
 * Health check endpoint.
 */
fastify.get("/health", async (request, reply) => {
  try {
    return reply.code(200).send({
      status: "ok",
      timestamp: new Date().toISOString()
    });
  } catch {
    // Fallback if logger is not available
    return reply.code(200).send({
      status: "ok",
      timestamp: new Date().toISOString()
    });
  }
});

/**
 * GET /health/ready
 * Readiness: process can serve traffic only if the database accepts queries (orchestrators use this for rollouts).
 */
fastify.get("/health/ready", async (request, reply) => {
  try {
    const prisma = getPrismaClient();
    await prisma.$queryRawUnsafe("SELECT 1");
    return reply.code(200).send({
      status: "ready",
      database: "ok",
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    request.log.error({ err }, "readiness check failed");
    return reply.code(503).send({
      status: "not_ready",
      database: "error",
      timestamp: new Date().toISOString()
    });
  }
});

/**
 * GET /metrics
 * Metrics endpoint (Prometheus format or JSON).
 */
fastify.get<{ Querystring: { format?: string } }>("/metrics", async (request, reply) => {
  const format = request.query.format || "prometheus";

  if (format === "json") {
    return reply
      .header("Content-Type", "application/json")
      .code(200)
      .send(metricsStore.getMetrics());
  }

  // Default: Prometheus format
  return reply
    .header("Content-Type", "text/plain")
    .code(200)
    .send(metricsStore.getPrometheusMetrics());
});

/**
 * GET /v1/sessions/:id/bundle/by-hash?hash=...
 * Load a bundle snapshot by commitment bundle_hash (current artifact or archived parent).
 */
fastify.get<{
  Params: { id: string };
  Querystring: { hash?: string };
}>("/v1/sessions/:id/bundle/by-hash", async (request, reply) => {
  const { id } = request.params;
  const raw = request.query.hash;
  if (typeof raw !== "string" || !raw.trim()) {
    return reply
      .header("X-API-Version", "1.0.0")
      .header("X-Schemas-Version", "rb.v1,receipt.v1")
      .code(400)
      .send({ error: "Missing required query parameter: hash" });
  }

  const hash = decodeURIComponent(raw.trim());
  const session = await getSession(id);

  if (!session) {
    return reply
      .header("X-API-Version", "1.0.0")
      .header("X-Schemas-Version", "rb.v1,receipt.v1")
      .code(404)
      .send({
        error: "Session not found",
        session_id: id
      });
  }

  const currentHash = session.bundle?.commitment?.bundle_hash;
  if (hash === currentHash && session.bundle) {
    return reply
      .header("X-API-Version", "1.0.0")
      .header("X-Schemas-Version", "rb.v1,receipt.v1")
      .code(200)
      .send({ bundle: session.bundle });
  }

  const archived = session.bundlesByHash?.[hash];
  if (archived) {
    return reply
      .header("X-API-Version", "1.0.0")
      .header("X-Schemas-Version", "rb.v1,receipt.v1")
      .code(200)
      .send({ bundle: archived });
  }

  return reply
    .header("X-API-Version", "1.0.0")
    .header("X-Schemas-Version", "rb.v1,receipt.v1")
    .code(404)
    .send({
      error: "No bundle stored for this hash in this session",
      session_id: id,
      hash
    });
});

/**
 * GET /v1/sessions/:id
 * Get session details.
 */
fastify.get<{ Params: { id: string } }>("/v1/sessions/:id", async (request, reply) => {
  const { id } = request.params;
  const session = await getSession(id);

  if (!session) {
    return reply
      .header("X-API-Version", "1.0.0")
      .header("X-Schemas-Version", "rb.v1,receipt.v1")
      .code(404)
      .send({
        error: "Session not found",
        session_id: id
      });
  }

  return reply
    .header("X-API-Version", "1.0.0")
    .header("X-Schemas-Version", "rb.v1,receipt.v1")
    .code(200)
    .send({
      session_id: session.id,
      created_at: session.createdAt,
      query: session.query,
      inquiry: session.inquiry,
      has_bundle: !!session.bundle,
      has_receipt: !!session.receipt
    });
});

/**
 * PATCH /v1/sessions/:id
 * Update the user query and clear inquiry questions/answers so the client can regenerate.
 */
fastify.patch<{
  Params: { id: string };
  Body: { query?: string };
}>("/v1/sessions/:id", async (request, reply) => {
  const { id } = request.params;
  const session = await getSession(id);

  if (!session) {
    return reply
      .header("X-API-Version", "1.0.0")
      .header("X-Schemas-Version", "rb.v1,receipt.v1")
      .code(404)
      .send({
        error: "Session not found",
        session_id: id
      });
  }

  const nextQuery = request.body?.query?.trim();
  if (!nextQuery) {
    return reply
      .header("X-API-Version", "1.0.0")
      .header("X-Schemas-Version", "rb.v1,receipt.v1")
      .code(400)
      .send({
        error: "query is required and must be non-empty"
      });
  }

  const prevContext =
    session.query && typeof session.query === "object" && "context" in session.query
      ? (session.query as { context?: unknown }).context
      : undefined;

  await updateSession(id, {
    query: {
      user_query: nextQuery,
      ...(prevContext !== undefined ? { context: prevContext } : {})
    },
    inquiry: {
      questions: [],
      answers: []
    }
  });

  const updated = await getSession(id);
  if (!updated) {
    return reply
      .header("X-API-Version", "1.0.0")
      .header("X-Schemas-Version", "rb.v1,receipt.v1")
      .code(500)
      .send({ error: "Failed to reload session" });
  }

  return reply
    .header("X-API-Version", "1.0.0")
    .header("X-Schemas-Version", "rb.v1,receipt.v1")
    .code(200)
    .send({
      session_id: updated.id,
      created_at: updated.createdAt,
      query: updated.query,
      inquiry: updated.inquiry,
      has_bundle: !!updated.bundle,
      has_receipt: !!updated.receipt
    });
});


export async function start() {
   
  console.log("=== API Server Starting ===");
  try {
    // Validate environment variables BEFORE binding ports
    // This ensures fast failure with aggregated error messages
     
    console.log("Validating environment variables...");
    validateEnvOrThrow(API_ENV_SCHEMA);
     
    console.log("Environment validation passed");

    // Register CORS plugin
     
    console.log("Registering CORS...");
    await fastify.register(cors, {
      origin: getAllowedOrigins(),
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-API-Version", "X-Schemas-Version", "X-Request-ID"],
      exposedHeaders: ["X-Request-ID", "X-API-Version", "X-Schemas-Version", "X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset"]
    });

    // Verify database connection
     
    console.log("Connecting to database...");
     
    console.log(`DATABASE_URL: ${process.env.DATABASE_URL ? process.env.DATABASE_URL.replace(/:[^:@]+@/, ':****@') : 'NOT SET'}`);
    const prisma = getPrismaClient();
    await prisma.$connect();
     
    console.log("Database connected successfully");

    const port = Number(process.env.PORT ?? 4000);
    await fastify.listen({ port, host: "0.0.0.0" });
     
    console.log(`API listening on http://localhost:${port}`);

    // Graceful shutdown
    const shutdown = async () => {
       
      console.log("Shutting down...");
      await fastify.close();
      await disconnectPrisma();
      process.exit(0);
    };

    process.on("SIGTERM", shutdown);
    process.on("SIGINT", shutdown);
  } catch (err) {
    const prismaInit = err as { errorCode?: string };
    if (prismaInit?.errorCode === "P1001") {
      const dbUrl = process.env.DATABASE_URL ?? "";
      const onVerifyLocalPort = dbUrl.includes(":55432");
      // eslint-disable-next-line no-console -- startup diagnostics before logger is fully useful
      console.error(
        "[API] Cannot reach PostgreSQL (Prisma P1001). Start Postgres that matches DATABASE_URL (see docs/DATABASE_SETUP.md).\n" +
          (onVerifyLocalPort
            ? "  - Port 55432 (pnpm verify:local / dev:up; password trident_prod): `docker start trident-local-postgres` or `pnpm dev:up` from repo root.\n" +
              "  - Or use compose on 5433 instead: `docker compose up postgres -d` and set\n" +
              "    DATABASE_URL=postgresql://trident:trident_dev@127.0.0.1:5433/trident\n"
            : "  - Root docker-compose.yml (host port 5433): `docker compose up postgres -d` and\n" +
              "    DATABASE_URL=postgresql://trident:trident_dev@127.0.0.1:5433/trident\n" +
              "  - Or verify:local stack (port 55432): `pnpm dev:up` or `docker start trident-local-postgres` with the matching URL.\n")
      );
    }
    fastify.log.error(err);
    await disconnectPrisma();
    process.exit(1);
  }
}

// Start server when run directly (like ledger server)
 
console.log("[SERVER] Calling start() function...");
void start();
