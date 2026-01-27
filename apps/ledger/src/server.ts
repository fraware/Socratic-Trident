/**
 * Fastify server for the transparency log ledger.
 */

// Ensure NODE_ENV defaults to development for local dev
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = "development";
}

import Fastify, { type FastifyRequest, type FastifyReply } from "fastify";
import cors from "@fastify/cors";
import { createStorage, type LogStorage } from "./storage.js";
import {
  generateSTH,
  generateInclusionProof,
  generateConsistencyProof,
  getLedgerKeyPair
} from "./ledger.js";
import { validateCommitmentRecord } from "./validation.js";
import type { CommitmentRecord, SignedTreeHead, InclusionProof } from "@trident/verifier/src/types.js";
import type { ConsistencyProof } from "./ledger.js";
import { getAllowedOrigins } from "./config.js";
import { requestIdHook, logRequestStart, logRequestEnd } from "./logging.js";

const fastify = Fastify({
  logger: true
});

// Add request ID hook for structured logging
fastify.addHook("onRequest", requestIdHook);
fastify.addHook("onRequest", async (request) => {
  const startTime = Date.now();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (request as any).startTime = startTime;
  logRequestStart(fastify.log, request);
});

fastify.addHook("onResponse", async (request, reply) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const startTime = (request as any).startTime as number | undefined;
  if (startTime) {
    logRequestEnd(fastify.log, request, reply, startTime);
  }
});

// Initialize storage
const storage: LogStorage = createStorage(
  process.env.LEDGER_LOG_PATH || undefined
);

// Get ledger key pair
// eslint-disable-next-line no-console
console.log("Initializing ledger key pair...");
const ledgerKeys = getLedgerKeyPair();
// eslint-disable-next-line no-console
// Never log actual key values - only confirm initialization
console.log("Ledger key pair initialized (keys loaded from environment)");

/**
 * POST /v1/append
 * Append a commitment record to the log and return STH + inclusion proof.
 */
fastify.post<{ Body: { commitment_record: CommitmentRecord } }>(
  "/v1/append",
  async (request, reply) => {
    const { commitment_record } = request.body;

    // Validate commitment record
    const validation = validateCommitmentRecord(commitment_record);
    if (!validation.valid) {
      return reply.code(400).send({
        error: "Invalid commitment_record",
        details: validation.errors
      });
    }

    // Append to log
    storage.append(commitment_record);

    // Read all records to compute STH and proof
    const allRecords = storage.readAll();
    const newRecordIndex = allRecords.length - 1;

    // Generate STH (ledgerKeys already set at module level)
    const sth = generateSTH(allRecords, ledgerKeys.publicKey, ledgerKeys.secretKey);

    // Generate inclusion proof for the newly appended record
    const inclusionProof = generateInclusionProof(allRecords, newRecordIndex);

    return reply.code(200).send({
      sth,
      inclusion_proof: inclusionProof
    });
  }
);

/**
 * GET /v1/sth
 * Get the latest Signed Tree Head.
 */
fastify.get("/v1/sth", async (request, reply) => {
  const allRecords = storage.readAll();

  if (allRecords.length === 0) {
    return reply.code(404).send({
      error: "Log is empty"
    });
  }

  const sth = generateSTH(allRecords, ledgerKeys.publicKey, ledgerKeys.secretKey);
  return reply.code(200).send(sth);
});

/**
 * GET /v1/record/:commit_id
 * Get a commitment record by commit_id.
 */
fastify.get<{ Params: { commit_id: string } }>(
  "/v1/record/:commit_id",
  async (request, reply) => {
    const { commit_id } = request.params;

    const record = storage.getByCommitId(commit_id);

    if (!record) {
      return reply.code(404).send({
        error: "Record not found",
        commit_id
      });
    }

    return reply.code(200).send(record);
  }
);

/**
 * GET /v1/consistency?from=4&to=8
 * Get consistency proof for power-of-two case.
 */
fastify.get<{ Querystring: { from?: string; to?: string } }>(
  "/v1/consistency",
  async (request, reply) => {
    const fromStr = request.query.from;
    const toStr = request.query.to;

    if (!fromStr || !toStr) {
      return reply.code(400).send({
        error: "Missing required query parameters: from and to"
      });
    }

    const fromSize = parseInt(fromStr, 10);
    const toSize = parseInt(toStr, 10);

    if (isNaN(fromSize) || isNaN(toSize) || fromSize < 1 || toSize < fromSize) {
      return reply.code(400).send({
        error: "Invalid from/to parameters: must be positive integers with to >= from"
      });
    }

    const allRecords = storage.readAll();

    if (toSize > allRecords.length) {
      return reply.code(400).send({
        error: `Requested tree size ${toSize} exceeds current log size ${allRecords.length}`
      });
    }

    try {
      const proof = generateConsistencyProof(allRecords, fromSize, toSize);
      return reply.code(200).send(proof);
    } catch (error) {
      const err = error as Error;
      return reply.code(400).send({
        error: err.message
      });
    }
  }
);

/**
 * Health check endpoint.
 */
fastify.get("/health", async () => {
  return { status: "ok" };
});

export async function start() {
  try {
    // Validate environment variables BEFORE binding ports
    // This ensures fast failure with aggregated error messages
    const { validateEnvOrThrow } = await import("@trident/common");
    const { LEDGER_ENV_SCHEMA } = await import("./env-schema.js");
    validateEnvOrThrow(LEDGER_ENV_SCHEMA);

    // eslint-disable-next-line no-console
    console.log("Registering CORS...");
    // Register CORS plugin
    await fastify.register(cors, {
      origin: getAllowedOrigins(),
      credentials: true,
      methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Request-ID"],
      exposedHeaders: ["X-Request-ID"]
    });

    const port = Number(process.env.PORT ?? process.env.LEDGER_PORT ?? 4001);
    await fastify.listen({ port, host: "0.0.0.0" });
    // eslint-disable-next-line no-console
    console.log(`Ledger listening on http://localhost:${port}`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
}

// Start server when run directly
// eslint-disable-next-line no-console
console.log("Starting ledger server...");
void start();
