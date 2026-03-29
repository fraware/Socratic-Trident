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

  // Signature is computed over the full commitment record with sig_ed25519 set to null.
  // Preserve any optional extension fields to avoid signing/verification drift.
  const signingRecord = {
    ...commitmentRecord,
    publisher: {
      ...commitmentRecord.publisher,
      sig_ed25519: null,
    },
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

