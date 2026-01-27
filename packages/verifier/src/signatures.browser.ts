/**
 * Browser-compatible Ed25519 signature verification utilities.
 * 
 * These functions use async browser crypto APIs and produce identical results
 * to the Node.js versions for the same inputs.
 */

import { jcs } from "@trident/canonical/src/jcs.js";
import { ed25519Verify } from "@trident/canonical/src/ed25519.js";
import { stringToUint8Array } from "@trident/canonical/src/buffer-utils.js";
import type { CommitmentRecord, SignedTreeHead } from "./types.js";

/**
 * Verify publisher signature on commitment record (browser-compatible).
 * 
 * Signature is over JCS(commitment_record) using the included pubkey.
 * This produces identical results to the Node.js verifyPublisherSignature() function.
 * 
 * Algorithm (must match Node.js exactly):
 * 1. Extract pubkey and signature from commitment_record.publisher
 * 2. Construct signing record (signature field = null)
 * 3. JCS canonicalize
 * 4. Convert to bytes
 * 5. Ed25519 verify
 * 
 * @param commitmentRecord - Commitment record with publisher signature
 * @returns true if signature is valid, false otherwise
 * @throws {Error} If commitment record structure is invalid
 */
export async function verifyPublisherSignatureBrowser(
  commitmentRecord: CommitmentRecord
): Promise<boolean> {
  // Validate input
  if (!commitmentRecord || typeof commitmentRecord !== "object") {
    throw new Error("Invalid commitment record: must be an object");
  }

  if (!commitmentRecord.publisher) {
    throw new Error("Commitment record missing publisher");
  }

  // Extract pubkey and signature
  const pubkey = commitmentRecord.publisher.pubkey_ed25519;
  const signature = commitmentRecord.publisher.sig_ed25519;

  if (!pubkey || typeof pubkey !== "string") {
    throw new Error("Publisher pubkey_ed25519 is missing or invalid");
  }

  if (!signature || typeof signature !== "string") {
    throw new Error("Publisher sig_ed25519 is missing or invalid");
  }

  // Signature is computed over the commitment record with sig_ed25519 set to null
  const signingRecord = {
    bundle_hash: commitmentRecord.bundle_hash,
    commit_id: commitmentRecord.commit_id,
    commit_version: commitmentRecord.commit_version,
    dataset_tag: commitmentRecord.dataset_tag,
    merkle_root: commitmentRecord.merkle_root,
    prev_bundle_hash: commitmentRecord.prev_bundle_hash,
    publisher: {
      pubkey_ed25519: commitmentRecord.publisher.pubkey_ed25519,
      publisher_id: commitmentRecord.publisher.publisher_id,
      sig_ed25519: null // Signature field set to null during signing
    },
    submitted_at: commitmentRecord.submitted_at,
    visibility: commitmentRecord.visibility
  };

  const canonical = jcs(signingRecord);
  const message = stringToUint8Array(canonical);

  return ed25519Verify(message, signature, pubkey);
}

/**
 * Verify ledger signature on Signed Tree Head (STH) (browser-compatible).
 * 
 * Signature is over JCS(sth) using the included ledger pubkey.
 * This produces identical results to the Node.js verifySTHSignature() function.
 * 
 * Algorithm (must match Node.js exactly):
 * 1. Extract pubkey and signature from sth
 * 2. Construct STH for signing (signature field = null)
 * 3. JCS canonicalize
 * 4. Convert to bytes
 * 5. Ed25519 verify
 * 
 * @param sth - Signed Tree Head with ledger signature
 * @returns true if signature is valid, false otherwise
 * @throws {Error} If STH structure is invalid
 */
export async function verifySTHSignatureBrowser(
  sth: SignedTreeHead
): Promise<boolean> {
  // Validate input
  if (!sth || typeof sth !== "object") {
    throw new Error("Invalid STH: must be an object");
  }

  // Extract pubkey and signature
  const pubkey = sth.pubkey_ed25519;
  const signature = sth.signature;

  if (!pubkey || typeof pubkey !== "string") {
    throw new Error("STH pubkey_ed25519 is missing or invalid");
  }

  if (!signature || typeof signature !== "string") {
    throw new Error("STH signature is missing or invalid");
  }

  // Signature is computed over the STH with signature field set to null
  const sthForSigning = {
    pubkey_ed25519: sth.pubkey_ed25519,
    root_hash: sth.root_hash,
    signature: null, // Signature field set to null during signing
    sth_version: sth.sth_version,
    timestamp: sth.timestamp,
    tree_size: sth.tree_size
  };

  const canonical = jcs(sthForSigning);
  const message = stringToUint8Array(canonical);

  return ed25519Verify(message, signature, pubkey);
}
