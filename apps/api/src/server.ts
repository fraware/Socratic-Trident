/**
 * Fastify server for the API orchestrator.
 */

// Load environment variables from .env file (if it exists)
// This allows using a .env file in the project root for local development
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// Load environment variables from .env file (if it exists)
// This allows using a .env file in the project root for local development
try {
  // Find project root (where .env file should be)
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const projectRoot = join(currentDir, "../../..");
  const envPath = join(projectRoot, ".env");
  
  if (existsSync(envPath)) {
    try {
      const envContent = readFileSync(envPath, "utf-8");
      const lines = envContent.split("\n");
      let loadedCount = 0;
      
      for (const line of lines) {
        const trimmed = line.trim();
        // Skip comments and empty lines
        if (!trimmed || trimmed.startsWith("#")) continue;
        
        // Parse KEY=VALUE
        const match = trimmed.match(/^([^=]+)=(.*)$/);
        if (match) {
          const key = match[1];
          const valueRaw = match[2];
          if (key === undefined || valueRaw === undefined) continue;
          let value = valueRaw.trim();
          
          // Remove quotes if present
          if ((value.startsWith('"') && value.endsWith('"')) || 
              (value.startsWith("'") && value.endsWith("'"))) {
            value = value.slice(1, -1);
          }
          
          // Only set if not already set (env vars take precedence)
          const keyStr = key.trim();
          if (!process.env[keyStr]) {
            process.env[keyStr] = value;
            loadedCount++;
          }
        }
      }
      
      // Log in dev mode
      if (process.env.NODE_ENV !== "production") {
        // eslint-disable-next-line no-console
        console.log(`[ENV] Loaded ${loadedCount} variables from .env file`);
      }
    } catch (err) {
      // .env file exists but can't be read - log warning
      if (process.env.NODE_ENV !== "production") {
        // eslint-disable-next-line no-console
        console.warn(`[ENV] Warning: Could not read .env file: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
} catch (err) {
  // If file operations fail, continue without .env loading
  // This is fine - environment variables can be set manually
}

// Ensure NODE_ENV defaults to development for local dev
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = "development";
}

import Fastify, { type FastifyRequest, type FastifyReply } from "fastify";
import cors from "@fastify/cors";
import { createSession, getSession, updateSession, disconnectPrisma, getPrismaClient } from "@trident/db";
import { generateQuestions } from "./inquiry.js";
import { assembleBundle, computeBundleCommitment, generateDebateOutput, type DebateOutputWithConfig } from "./bundle.js";
import type { DebateInput } from "@trident/debate-engine";
import type { EvidencePack } from "@trident/evidence-pack";
import type { JudgeResult } from "@trident/judge";
import { createCommitmentRecord, submitToLedger } from "./commitment.js";
import type { Bundle, Receipt } from "@trident/verifier/src/types.js";
import { getAllowedOrigins, initConfig } from "./config.js";
import { requestIdHook, logRequestStart, logRequestEnd, getRequestId } from "./logging.js";
import { metricsStore } from "./metrics.js";
import { rateLimitMiddleware } from "./rate-limit.js";
import { authMiddleware } from "./auth.js";
import { validateEnvOrThrow } from "@trident/common";
import { API_ENV_SCHEMA } from "./env-schema.js";

// Initialize and validate configuration
// eslint-disable-next-line no-console
console.log("[SERVER] Module loaded, initializing config...");
initConfig();
// eslint-disable-next-line no-console
console.log("[SERVER] Config initialized, about to call start()...");

const fastify = Fastify({
  logger: true
});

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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const startTime = (request as any).startTime as number | undefined;
  if (startTime) {
    // Only log if logger is available
    if (fastify.log && typeof fastify.log.info === "function") {
      logRequestEnd(fastify.log, request, reply, startTime);
    }

    // Record latency metric
    const duration = Date.now() - startTime;
    metricsStore.recordLatency(duration);
  }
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
    fastify.log.error(error);
    return reply
      .header("X-API-Version", "1.0.0")
      .header("X-Schemas-Version", "rb.v1,receipt.v1")
      .code(500)
      .send({
        error: "Failed to create session",
        details: error instanceof Error ? error.message : String(error)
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

    // Generate contextual questions using LLM (or fallback)
    const questions = await generateQuestions(
      session.query.user_query,
      request.body?.constraints
    );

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
  Body: { answers: Array<{ q_id: string; answer: string }> };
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

  const { answers } = request.body;

  // Validate answers match questions
  const questionIds = new Set(session.inquiry.questions.map((q) => q.q_id));
  const answerIds = new Set(answers.map((a) => a.q_id));

  if (answerIds.size !== questionIds.size || ![...answerIds].every((id) => questionIds.has(id))) {
    return reply
      .header("X-API-Version", "1.0.0")
      .header("X-Schemas-Version", "rb.v1,receipt.v1")
      .code(400)
      .send({
        error: "Answers do not match questions",
        expected_q_ids: [...questionIds],
        received_q_ids: [...answerIds]
      });
  }

  // Store answers with source
  const answersWithSource = answers.map((a) => ({
    ...a,
    source: "user"
  }));

  // Update session with answers and mark gate as passed
  updateSession(id, {
    inquiry: {
      ...session.inquiry,
      answers: answersWithSource,
      gate: {
        passed: true,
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
      gate: {
        passed: true,
        required: true,
        failure_reason: null
      }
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

    try {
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

      // Extract config from request body (new structure takes precedence over deprecated ablation)
      const userDebateConfig = request.body?.debate_config;
      const userRetrievalConfig = request.body?.retrieval_config;
      const ablationConfig = request.body?.ablation; // Deprecated but still supported

      // Check inquiry gate: if ablation config disables it, allow proceeding without inquiry
      const inquiryGateEnabled = ablationConfig?.inquiry_gate !== false; // Default to true if not specified

      if (inquiryGateEnabled && (!session.inquiry?.answers || !session.inquiry.gate?.passed)) {
        return reply
          .header("X-API-Version", "1.0.0")
          .header("X-Schemas-Version", "rb.v1,receipt.v1")
          .code(400)
          .send({
            error: "Inquiry gate not passed. Submit answers first."
          });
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
              ...(userDebateConfig?.stance_provider_map ? { stance_provider_map: userDebateConfig.stance_provider_map } : {})
            };
          })()
        );

        // Record what user requested for reproducibility
        userRequestedSettings = {
          debate_config: userDebateConfig ? {
            evidence_strictness: userDebateConfig.evidence_strictness,
            synthesis_style: userDebateConfig.synthesis_style,
            min_positions: userDebateConfig.min_positions,
            target_positions: userDebateConfig.target_positions,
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

        // Track successful debate run
        metricsStore.incrementDebateRun();
      } catch (error) {
        // Handle evidence strictness hard_fail errors (HTTP 422)
        if (error && typeof error === "object" && "code" in error && error.code === "EVIDENCE_STRICT_FAIL") {
          metricsStore.incrementDebateFail422();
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

        // Track provider errors
        metricsStore.incrementProviderError();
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

      // Compute bundle commitment
      const { merkleRoot, bundleHash } = computeBundleCommitment(bundle);

      // Add commitment to bundle
      bundle.commitment = {
        bundle_hash: bundleHash,
        merkle_root: merkleRoot
      };

      // Create commitment record
      const commitId = `cmt_${id.replace("sess_", "").padStart(8, "0")}`;
      const commitmentRecord = createCommitmentRecord(bundleHash, merkleRoot, commitId);

      // Submit to ledger
      let ledgerResponse;
      try {
        ledgerResponse = await submitToLedger(commitmentRecord);
      } catch (error) {
        return reply
          .header("X-API-Version", "1.0.0")
          .header("X-Schemas-Version", "rb.v1,receipt.v1")
          .code(503)
          .send({
            error: "Failed to submit to ledger",
            details: error instanceof Error ? error.message : String(error)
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

      // Store bundle and receipt in session
      updateSession(id, {
        bundle,
        receipt,
        debateOutput
      });

      // Add ledger receipt to bundle commitment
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

      // Record debate latency
      const debateLatency = Date.now() - debateStartTime;
      metricsStore.recordLatency(debateLatency);

      return reply
        .header("X-API-Version", "1.0.0")
        .header("X-Schemas-Version", "rb.v1,receipt.v1")
        .code(200)
        .send({
          bundle,
          receipt
        });
    } catch (error) {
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
  } catch (error) {
    // Fallback if logger is not available
    return reply.code(200).send({
      status: "ok",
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


export async function start() {
  // eslint-disable-next-line no-console
  console.log("=== API Server Starting ===");
  try {
    // Validate environment variables BEFORE binding ports
    // This ensures fast failure with aggregated error messages
    // eslint-disable-next-line no-console
    console.log("Validating environment variables...");
    validateEnvOrThrow(API_ENV_SCHEMA);
    // eslint-disable-next-line no-console
    console.log("Environment validation passed");

    // Register CORS plugin
    // eslint-disable-next-line no-console
    console.log("Registering CORS...");
    await fastify.register(cors, {
      origin: getAllowedOrigins(),
      credentials: true,
      methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-API-Version", "X-Schemas-Version", "X-Request-ID"],
      exposedHeaders: ["X-Request-ID", "X-API-Version", "X-Schemas-Version", "X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset"]
    });

    // Verify database connection
    // eslint-disable-next-line no-console
    console.log("Connecting to database...");
    // eslint-disable-next-line no-console
    console.log(`DATABASE_URL: ${process.env.DATABASE_URL ? process.env.DATABASE_URL.replace(/:[^:@]+@/, ':****@') : 'NOT SET'}`);
    const prisma = getPrismaClient();
    await prisma.$connect();
    // eslint-disable-next-line no-console
    console.log("Database connected successfully");

    const port = Number(process.env.PORT ?? 4000);
    await fastify.listen({ port, host: "0.0.0.0" });
    // eslint-disable-next-line no-console
    console.log(`API listening on http://localhost:${port}`);

    // Graceful shutdown
    const shutdown = async () => {
      // eslint-disable-next-line no-console
      console.log("Shutting down...");
      await fastify.close();
      await disconnectPrisma();
      process.exit(0);
    };

    process.on("SIGTERM", shutdown);
    process.on("SIGINT", shutdown);
  } catch (err) {
    fastify.log.error(err);
    await disconnectPrisma();
    process.exit(1);
  }
}

// Start server when run directly (like ledger server)
// eslint-disable-next-line no-console
console.log("[SERVER] Calling start() function...");
void start();
