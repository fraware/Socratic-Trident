/**
 * Commitment record creation and ledger submission.
 */

import { jcs, ed25519Sign, ed25519GenerateKeyPair } from "@trident/canonical";
import type { CommitmentRecord } from "@trident/verifier";
import { getLedgerBaseUrl } from "./config.js";

// Cache for publisher key pair (deterministic in dev/test)
let cachedPublisherKeyPair: ReturnType<typeof ed25519GenerateKeyPair> | null = null;

/**
 * Get or generate publisher key pair.
 */
function getPublisherKeyPair(): ReturnType<typeof ed25519GenerateKeyPair> {
  if (!cachedPublisherKeyPair) {
    cachedPublisherKeyPair = ed25519GenerateKeyPair();
  }
  return cachedPublisherKeyPair;
}

/**
 * Create a commitment record for a bundle.
 */
export function createCommitmentRecord(
  bundleHash: string,
  merkleRoot: string,
  commitId: string,
  metadata?: {
    debate_id?: string;
    request_id?: string;
    ingestion_source?: string;
  }
): CommitmentRecord {
  const keyPair = getPublisherKeyPair();
  const now = new Date().toISOString();

  // Create commitment record (without signature first)
  const commitmentRecord: Omit<CommitmentRecord, "publisher"> & {
    publisher: Omit<CommitmentRecord["publisher"], "sig_ed25519">;
  } = {
    bundle_hash: bundleHash,
    commit_id: commitId,
    commit_version: "log.v1",
    dataset_tag: null,
    merkle_root: merkleRoot,
    prev_bundle_hash: null,
    publisher: {
      pubkey_ed25519: keyPair.publicKeyB64u,
      publisher_id: "socratic-trident-api"
    },
    submitted_at: now,
    visibility: "public_full",
    ...(metadata?.debate_id ? { debate_id: metadata.debate_id } : {}),
    ...(metadata?.request_id ? { request_id: metadata.request_id } : {}),
    ...(metadata?.ingestion_source ? { ingestion_source: metadata.ingestion_source } : {}),
  };

  // Sign the commitment record (canonicalize with signature set to null)
  const recordForSigning = { ...commitmentRecord, publisher: { ...commitmentRecord.publisher, sig_ed25519: null } };
  const canonicalRecord = jcs(recordForSigning);
  const message = Buffer.from(canonicalRecord, "utf8");
  const signature = ed25519Sign(message, keyPair.secretKeyB64u);

  // Return complete commitment record with signature
  return {
    ...commitmentRecord,
    publisher: {
      ...commitmentRecord.publisher,
      sig_ed25519: signature
    }
  };
}

const LEDGER_APPEND_RETRIES = 3;
const LEDGER_APPEND_BASE_DELAY_MS = 400;

/**
 * Submit commitment record to ledger and get receipt.
 * Retries transient network failures (ledger still starting, TCP reset, etc.).
 */
export async function submitToLedger(
  commitmentRecord: CommitmentRecord,
  ledgerUrl?: string
): Promise<{ sth: unknown; inclusion_proof: unknown }> {
  const base = ledgerUrl || getLedgerBaseUrl();
  const appendUrl = `${base.replace(/\/$/, "")}/v1/append`;

  let lastError: Error | undefined;

  for (let attempt = 0; attempt < LEDGER_APPEND_RETRIES; attempt++) {
    try {
      const response = await fetch(appendUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          commitment_record: commitmentRecord
        })
      });

      if (!response.ok) {
        const error = await response.text();
        throw new Error(`Ledger HTTP ${response.status}: ${error || response.statusText}`);
      }

      return (await response.json()) as { sth: unknown; inclusion_proof: unknown };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastError = err instanceof Error ? err : new Error(msg);
      if (attempt < LEDGER_APPEND_RETRIES - 1) {
        const delay = LEDGER_APPEND_BASE_DELAY_MS * (attempt + 1);
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }

  const hint =
    `Cannot reach ledger at ${appendUrl}. ` +
    `Start it in another terminal: pnpm --filter @trident/ledger dev (listens on ${base}).`;
  throw new Error(lastError ? `${lastError.message}. ${hint}` : hint);
}
