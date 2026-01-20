/**
 * Fastify server for the API orchestrator.
 */

import Fastify, { type FastifyRequest, type FastifyReply } from "fastify";
import { createSession, getSession, updateSession } from "./sessions.js";
import { generateQuestions } from "./inquiry.js";
import { assembleBundle, computeBundleCommitment, generateDebateOutput, type DebateOutputWithConfig } from "./bundle.js";
import type { DebateInput } from "@trident/debate-engine";
import type { EvidencePack } from "@trident/evidence-pack";
import type { JudgeResult } from "@trident/judge";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createCommitmentRecord, submitToLedger } from "./commitment.js";
import type { Bundle, Receipt } from "@trident/verifier/src/types.js";

const fastify = Fastify({
  logger: true
});

/**
 * POST /v1/sessions
 * Create a new session.
 */
fastify.post<{ Body: { query?: string } }>("/v1/sessions", async (request, reply) => {
  const session = createSession();

  if (request.body?.query) {
    updateSession(session.id, {
      query: {
        user_query: request.body.query,
        context: {}
      }
    });
  }

  return reply.code(201).send({
    session_id: session.id,
    created_at: session.createdAt
  });
});

/**
 * POST /v1/sessions/:id/inquiry/questions
 * Return 3-6 clarifying questions (stub).
 */
fastify.post<{ Params: { id: string } }>(
  "/v1/sessions/:id/inquiry/questions",
  async (request, reply) => {
    const { id } = request.params;
    const session = getSession(id);

    if (!session) {
      return reply.code(404).send({
        error: "Session not found",
        session_id: id
      });
    }

    const questions = generateQuestions();

    // Store questions in session
    updateSession(id, {
      inquiry: {
        questions,
        gate: {
          passed: false,
          required: true,
          failure_reason: null
        }
      }
    });

    return reply.code(200).send({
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
  const session = getSession(id);

  if (!session) {
    return reply.code(404).send({
      error: "Session not found",
      session_id: id
    });
  }

  if (!session.inquiry?.questions) {
    return reply.code(400).send({
      error: "Questions not generated for this session. Call /inquiry/questions first."
    });
  }

  const { answers } = request.body;

  // Validate answers match questions
  const questionIds = new Set(session.inquiry.questions.map((q) => q.q_id));
  const answerIds = new Set(answers.map((a) => a.q_id));

  if (answerIds.size !== questionIds.size || ![...answerIds].every((id) => questionIds.has(id))) {
    return reply.code(400).send({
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

  return reply.code(200).send({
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
 */
fastify.post<{
  Params: { id: string };
  Body?: {
    evidence_pack?: {
      provided?: Array<{ uri: string; title?: string; snippet?: string }>;
      constraints?: { max_provided?: number; max_retrieved?: number; max_decoy?: number };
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
    const { id } = request.params;
    const session = getSession(id);

    if (!session) {
      return reply.code(404).send({
        error: "Session not found",
        session_id: id
      });
    }

    if (!session.query?.user_query) {
      return reply.code(400).send({
        error: "Query not set for this session"
      });
    }

    // Extract ablation config from request body (if provided)
    const ablationConfig = request.body?.ablation;
    
    // Check inquiry gate: if ablation config disables it, allow proceeding without inquiry
    const inquiryGateEnabled = ablationConfig?.inquiry_gate !== false; // Default to true if not specified
    
    if (inquiryGateEnabled && (!session.inquiry?.answers || !session.inquiry.gate?.passed)) {
      return reply.code(400).send({
        error: "Inquiry gate not passed. Submit answers first."
      });
    }
    const evidencePackInput = request.body?.evidence_pack;

    // Generate debate output (fixture mode or debate-engine mode)
    let debateOutput: unknown;
    let debateConfig: DebateInput["debate_config"] | undefined;
    let evidencePack: EvidencePack | undefined;
    let judgeResult: JudgeResult | undefined;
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
        session.inquiry.answers,
        {
          provided: evidencePackInput?.provided || [],
          constraints: evidencePackInput?.constraints || {
            max_provided: 10,
            max_retrieved: 0, // Disable search retrieval for now
            max_decoy: 0
          }
        },
        ablationConfig // Pass ablation config to debate engine
      );

      debateOutput = debateResult.debateOutput;
      debateConfig = debateResult.debateConfig as DebateInput["debate_config"] & { model_run_lock?: unknown };
      evidencePack = debateResult.evidencePack;
      judgeResult = debateResult.judgeResult;

      if (!debateOutput) {
        return reply.code(500).send({
          error: "Failed to generate debate output"
        });
      }
    } catch (error) {
      return reply.code(500).send({
        error: "Failed to generate debate output",
        details: error instanceof Error ? error.message : String(error)
      });
    }

    // Assemble bundle
    const bundle = await assembleBundle(
      id,
      session.query.user_query,
      session.inquiry.questions || [],
      session.inquiry.answers,
      debateOutput,
      debateConfig,
      evidencePack,
      judgeResult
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
      return reply.code(503).send({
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

    return reply.code(200).send({
      bundle,
      receipt
    });
  }
);

/**
 * GET /v1/sessions/:id
 * Get session details.
 */
fastify.get<{ Params: { id: string } }>("/v1/sessions/:id", async (request, reply) => {
  const { id } = request.params;
  const session = getSession(id);

  if (!session) {
    return reply.code(404).send({
      error: "Session not found",
      session_id: id
    });
  }

  return reply.code(200).send({
    session_id: session.id,
    created_at: session.createdAt,
    query: session.query,
    inquiry: session.inquiry,
    has_bundle: !!session.bundle,
    has_receipt: !!session.receipt
  });
});

/**
 * Health check endpoint.
 */
fastify.get("/health", async () => {
  return { status: "ok" };
});

export async function start() {
  try {
    const port = Number(process.env.PORT ?? 4000);
    await fastify.listen({ port, host: "0.0.0.0" });
    // eslint-disable-next-line no-console
    console.log(`API listening on http://localhost:${port}`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void start();
}
