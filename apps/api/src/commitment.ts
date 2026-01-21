/**
 * Commitment record creation and ledger submission.
 */

import { jcs, ed25519Sign, ed25519GenerateKeyPair } from "@trident/canonical";
import type { CommitmentRecord } from "@trident/verifier/src/types.js";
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
  commitId: string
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
    visibility: "public_full"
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

/**
 * Submit commitment record to ledger and get receipt.
 */
export async function submitToLedger(
  commitmentRecord: CommitmentRecord,
  ledgerUrl?: string
): Promise<{ sth: unknown; inclusion_proof: unknown }> {
  const url = ledgerUrl || getLedgerBaseUrl();
  const response = await fetch(`${url}/v1/append`, {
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
    throw new Error(`Ledger submission failed: ${response.status} ${error}`);
  }

  return (await response.json()) as { sth: unknown; inclusion_proof: unknown };
}
