/**
 * Ed25519 signature verification utilities.
 */

import { jcs } from "@trident/canonical";
import { ed25519Verify } from "@trident/canonical";
import type { CommitmentRecord, SignedTreeHead } from "./types.js";

/**
 * Verify publisher signature on commitment record.
 * Signature is over JCS(commitment_record) using the included pubkey.
 */
export function verifyPublisherSignature(
  commitmentRecord: CommitmentRecord
): boolean {
  // Extract pubkey and signature
  const pubkey = commitmentRecord.publisher.pubkey_ed25519;
  const signature = commitmentRecord.publisher.sig_ed25519;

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
  const message = Buffer.from(canonical, "utf8");

  return ed25519Verify(message, signature, pubkey);
}

/**
 * Verify ledger signature on Signed Tree Head (STH).
 * Signature is over JCS(sth) using the included ledger pubkey.
 */
export function verifySTHSignature(sth: SignedTreeHead): boolean {
  // Extract pubkey and signature
  const pubkey = sth.pubkey_ed25519;
  const signature = sth.signature;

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
  const message = Buffer.from(canonical, "utf8");

  return ed25519Verify(message, signature, pubkey);
}

