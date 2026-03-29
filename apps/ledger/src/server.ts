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
import JSZip from "jszip";
import {
  generateSTH,
  generateInclusionProof,
  generateConsistencyProof,
  getLedgerKeyPair
} from "./ledger.js";
import {
  validateBundleHash,
  validateCommitId,
  validateCommitmentRecord,
  validateRecordsQuery,
} from "./validation.js";
import type { CommitmentRecord, SignedTreeHead, InclusionProof } from "@trident/verifier";
import type { ConsistencyProof } from "./ledger.js";
import { getAllowedOrigins, getTrustPolicy } from "./config.js";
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

function buildTrustStatus(latestSTH: SignedTreeHead | null) {
  const policy = getTrustPolicy();
  const anomalies = storage.summarizeAnomalies(policy.spike_threshold_per_hour, policy.max_gap_hours);
  const reasons: string[] = [];
  let level: "green" | "yellow" | "red" = "green";
  if (!latestSTH) {
    level = "red";
    reasons.push("missing_sth");
  } else {
    const ageMinutes = (Date.now() - Date.parse(latestSTH.timestamp)) / 60000;
    if (ageMinutes > policy.max_sth_age_minutes) {
      level = "yellow";
      reasons.push("stale_sth");
    }
  }
  if (anomalies.duplicate_commit_ids.length > 0 || anomalies.orphaned_patterns.length > 0) {
    level = "red";
    reasons.push("data_anomaly_detected");
  } else if (anomalies.suspicious_spikes.length > 0 || anomalies.inactivity_gaps.length > 0) {
    level = "yellow";
    reasons.push("traffic_pattern_anomaly");
  }
  return { level, reasons, policy, anomalies };
}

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
    const newRecordIndex = await storage.append(commitment_record);
    const allRecords = storage.readAll();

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
 * GET /v1/records
 * List commitment records in reverse append order with cursor pagination.
 */
fastify.get<{
  Querystring: {
    cursor?: string;
    limit?: string;
    from?: string;
    to?: string;
    commit_id?: string;
    bundle_hash?: string;
    visibility?: string;
    publisher_id?: string;
    debate_id?: string;
  };
}>("/v1/records", async (request, reply) => {
  const validation = validateRecordsQuery(request.query);
  if (!validation.valid) {
    return reply.code(400).send({
      error: "Invalid query parameters",
      details: validation.errors,
    });
  }

  const allRecords = storage.readAll();
  const list = storage.listRecords(validation.normalized);

  let latestSTH: SignedTreeHead | null = null;
  if (allRecords.length > 0) {
    latestSTH = generateSTH(allRecords, ledgerKeys.publicKey, ledgerKeys.secretKey);
  }

  return reply.code(200).send({
    items: list.items.map(({ commitment_record, leaf_index }) => ({
      commit_id: commitment_record.commit_id,
      debate_id: commitment_record.debate_id ?? commitment_record.commit_id,
      bundle_hash: commitment_record.bundle_hash,
      merkle_root: commitment_record.merkle_root,
      commit_version: commitment_record.commit_version,
      submitted_at: commitment_record.submitted_at,
      visibility: commitment_record.visibility,
      publisher_id: commitment_record.publisher.publisher_id,
      request_id: commitment_record.request_id ?? null,
      ingestion_source: commitment_record.ingestion_source ?? null,
      leaf_index,
    })),
    page: {
      next_cursor: list.next_cursor,
      has_more: list.has_more,
      limit: validation.normalized.limit,
    },
    latest_sth: latestSTH,
    trust_status: buildTrustStatus(latestSTH),
  });
});

fastify.get("/v1/anomalies", async (_request, reply) => {
  const policy = getTrustPolicy();
  const anomalies = storage.summarizeAnomalies(policy.spike_threshold_per_hour, policy.max_gap_hours);
  return reply.code(200).send({
    policy,
    ...anomalies,
  });
});

fastify.get<{
  Querystring: {
    from?: string;
    to?: string;
    visibility?: string;
    publisher_id?: string;
    debate_id?: string;
  };
}>("/v1/records/grouped", async (request, reply) => {
  const groupedQuery: Parameters<typeof storage.listGroupedRecords>[0] = { limit: 1000000 };
  if (request.query.from) groupedQuery.from = request.query.from;
  if (request.query.to) groupedQuery.to = request.query.to;
  if (request.query.visibility) groupedQuery.visibility = request.query.visibility;
  if (request.query.publisher_id) groupedQuery.publisher_id = request.query.publisher_id;
  if (request.query.debate_id) groupedQuery.debate_id = request.query.debate_id;
  const items = storage.listGroupedRecords(groupedQuery);
  return reply.code(200).send({ items });
});

fastify.get<{ Querystring: { limit?: string } }>("/v1/sth/history", async (request, reply) => {
  const all = storage.readAll();
  const treeSize = all.length;
  const limit = Math.max(1, Math.min(200, Number.parseInt(request.query.limit || "30", 10)));
  if (treeSize === 0) {
    return reply.code(200).send({ items: [] });
  }
  const start = Math.max(1, treeSize - limit + 1);
  const items: Array<{ tree_size: number; sth: SignedTreeHead }> = [];
  for (let i = start; i <= treeSize; i++) {
    const subset = all.slice(0, i);
    items.push({
      tree_size: i,
      sth: generateSTH(subset, ledgerKeys.publicKey, ledgerKeys.secretKey),
    });
  }
  return reply.code(200).send({ items });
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
 * GET /v1/record/by-bundle-hash/:bundle_hash
 * Get commitment records by bundle hash.
 */
fastify.get<{ Params: { bundle_hash: string } }>(
  "/v1/record/by-bundle-hash/:bundle_hash",
  async (request, reply) => {
    const { bundle_hash } = request.params;
    const validation = validateBundleHash(bundle_hash);
    if (!validation.valid) {
      return reply.code(400).send({
        error: "Invalid bundle_hash",
        details: validation.errors,
      });
    }

    const items = storage.getByBundleHash(bundle_hash);
    if (items.length === 0) {
      return reply.code(404).send({
        error: "Record not found",
        bundle_hash,
      });
    }

    return reply.code(200).send({
      items,
    });
  }
);

/**
 * GET /v1/proof/inclusion/:commit_id
 * Get a commitment record with fresh inclusion proof and current STH.
 */
fastify.get<{ Params: { commit_id: string } }>(
  "/v1/proof/inclusion/:commit_id",
  async (request, reply) => {
    const { commit_id } = request.params;
    const validation = validateCommitId(commit_id);
    if (!validation.valid) {
      return reply.code(400).send({
        error: "Invalid commit_id",
        details: validation.errors,
      });
    }

    const indexedRecord = storage.getByCommitIdWithIndex(commit_id);
    if (!indexedRecord) {
      return reply.code(404).send({
        error: "Record not found",
        commit_id,
      });
    }

    const allRecords = storage.readAll();
    const inclusion_proof: InclusionProof = generateInclusionProof(allRecords, indexedRecord.leaf_index);
    const sth: SignedTreeHead = generateSTH(allRecords, ledgerKeys.publicKey, ledgerKeys.secretKey);

    return reply.code(200).send({
      commitment_record: indexedRecord.commitment_record,
      inclusion_proof,
      sth,
    });
  }
);

fastify.get<{ Params: { commit_id: string } }>(
  "/v1/proof/package/:commit_id",
  async (request, reply) => {
    const { commit_id } = request.params;
    const validation = validateCommitId(commit_id);
    if (!validation.valid) {
      return reply.code(400).send({
        error: "Invalid commit_id",
        details: validation.errors,
      });
    }
    const indexedRecord = storage.getByCommitIdWithIndex(commit_id);
    if (!indexedRecord) {
      return reply.code(404).send({
        error: "Record not found",
        commit_id,
      });
    }
    const allRecords = storage.readAll();
    const inclusion_proof: InclusionProof = generateInclusionProof(allRecords, indexedRecord.leaf_index);
    const sth: SignedTreeHead = generateSTH(allRecords, ledgerKeys.publicKey, ledgerKeys.secretKey);

    const zip = new JSZip();
    zip.file("bundle.json", JSON.stringify({ bundle_hash: indexedRecord.commitment_record.bundle_hash }, null, 2));
    zip.file("receipt.json", JSON.stringify({ commit_id, commitment_record: indexedRecord.commitment_record }, null, 2));
    zip.file("sth.json", JSON.stringify(sth, null, 2));
    zip.file("inclusion.json", JSON.stringify(inclusion_proof, null, 2));
    zip.file(
      "README-verify.txt",
      "Run verifier:\npnpm --filter @trident/verifier st-verify receipt --bundle bundle.json --receipt receipt.json\n"
    );
    const content = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    return reply
      .header("Content-Type", "application/zip")
      .header("Content-Disposition", `attachment; filename=\"proof-package-${commit_id}.zip\"`)
      .send(content);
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

    // Prefer LEDGER_PORT so a monorepo .env with PORT=4000 (API) does not steal the ledger bind.
    // In production, fall back to PORT for PaaS (e.g. Heroku) when LEDGER_PORT is unset.
    const port = Number(
      process.env.LEDGER_PORT ??
        (process.env.NODE_ENV === "production" ? process.env.PORT : undefined) ??
        4001
    );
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
