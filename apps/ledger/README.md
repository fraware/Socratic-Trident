# Ledger Service

A minimal file-backed transparency log for Socratic Trident.

## Purpose

Describe what the ledger service does, how it is operated, and where the canonical operational workflows and invariants are defined.

## Audience

Engineers and operators running `@trident/ledger` locally, in pilots, or in production-like environments.

## Last reviewed

2026-03-29

## Related

- `docs/RUNBOOK.md` (canonical operational workflows; ports and health checks)
- `docs/DEPLOY_PILOT.md` (single-VM pilot topology)
- `docs/KEY_MANAGEMENT.md` (ledger key lifecycle and formats)
- `packages/spec/invariants.ts` (commitment / Merkle invariants used by tests)

## Overview

The ledger service provides an append-only transparency log that stores commitment records and generates Signed Tree Heads (STH) and inclusion proofs. It implements the transparency log invariants defined in `packages/spec/invariants.ts`.

## Features

- **Append-only log**: Stores commitment records in `data/log.jsonl`
- **STH generation**: Generates Signed Tree Heads with Ed25519 signatures
- **Inclusion proofs**: Generates Merkle inclusion proofs for any committed record
- **Consistency proofs**: Supports power-of-two consistency proofs (e.g., 4 → 8)
- **REST API**: Fastify-based HTTP API

## API Endpoints

### POST /v1/append

Append a commitment record to the log.

**Request body:**

```json
{
  "commitment_record": {
    "bundle_hash": "sha256:...",
    "commit_id": "cmt_00000001",
    "commit_version": "log.v1",
    "merkle_root": "sha256:...",
    "publisher": {
      "pubkey_ed25519": "...",
      "publisher_id": "...",
      "sig_ed25519": "..."
    },
    "submitted_at": "2026-01-15T00:00:00Z",
    "visibility": "public_full"
  }
}
```

**Response:**

```json
{
  "sth": {
    "pubkey_ed25519": "...",
    "root_hash": "sha256:...",
    "signature": "...",
    "sth_version": "sth.v1",
    "timestamp": "2026-01-15T00:00:00Z",
    "tree_size": 1
  },
  "inclusion_proof": {
    "audit_path": [],
    "leaf_hash": "sha256:...",
    "leaf_index": 0,
    "proof_version": "proof.v1",
    "tree_size": 1
  }
}
```

### GET /v1/sth

Get the latest Signed Tree Head.

**Response:**

```json
{
  "pubkey_ed25519": "...",
  "root_hash": "sha256:...",
  "signature": "...",
  "sth_version": "sth.v1",
  "timestamp": "2026-01-15T00:00:00Z",
  "tree_size": 8
}
```

### GET /v1/record/:commit_id

Get a commitment record by commit_id.

**Response:**

```json
{
  "bundle_hash": "sha256:...",
  "commit_id": "cmt_00000001",
  ...
}
```

### GET /v1/records

List commitment records in reverse append order with cursor pagination and optional filters.

**Query parameters:**

- `cursor` (opaque string)
- `limit` (1-100, default 25)
- `from`, `to` (ISO-8601 timestamps)
- `commit_id` (exact match)
- `bundle_hash` (exact `sha256:...` match)

**Response shape:**

```json
{
  "items": [
    {
      "commit_id": "cmt_...",
      "bundle_hash": "sha256:...",
      "merkle_root": "sha256:...",
      "submitted_at": "2026-03-26T00:00:00.000Z",
      "leaf_index": 123
    }
  ],
  "page": {
    "next_cursor": "opaque-or-null",
    "has_more": true,
    "limit": 25
  },
  "latest_sth": { "...": "..." }
}
```

### GET /v1/record/by-bundle-hash/:bundle_hash

Get one or more commitment records that share the same `bundle_hash`.

### GET /v1/proof/inclusion/:commit_id

Get proof package for a single commit:

- `commitment_record`
- `inclusion_proof`
- fresh `sth`

### GET /v1/consistency?from=4&to=8

Get a consistency proof for power-of-two case.

**Response:**

```json
{
  "proof_version": "consistency.v1",
  "from_tree_size": 4,
  "to_tree_size": 8,
  "path": ["sha256:...", "sha256:..."]
}
```

## Configuration

### Environment Variables

- `PORT` or `LEDGER_PORT`: Server port (default: 4001)
- `LEDGER_LOG_PATH`: Path to log file (default: `data/log.jsonl`)
- `LEDGER_PUBKEY_ED25519`: Ledger public key (required in production)
- `LEDGER_SECRETKEY_ED25519`: Ledger secret key (required in production)
- `NODE_ENV`: Set to `test` or `development` to use auto-generated dev keys

## Development

```bash
# Install dependencies
pnpm install

# Run in development mode
pnpm --filter @trident/ledger dev

# Run tests
pnpm --filter @trident/ledger test

# Type check
pnpm --filter @trident/ledger typecheck

# Build
pnpm --filter @trident/ledger build
```

## Testing

The ledger service includes comprehensive tests that verify:

- Storage operations (append, read, get by commit_id)
- Commitment record validation
- STH generation and signing
- Inclusion proof generation
- Consistency proof generation (power-of-two case)
- End-to-end verification with the verifier package

## Integration with Verifier

The ledger generates receipts (STH + inclusion proof) that can be validated by `packages/verifier`. See `test/ledger.test.ts` for examples of end-to-end verification.

## Implementation Notes

- **Simple recomputation**: For v0, the ledger recomputes the Merkle tree on each append. Performance optimizations can be added later.
- **File-backed storage**: Uses JSONL (JSON Lines) format for append-only storage.
- **Deterministic testing**: In test mode, uses a cached dev key pair for deterministic behavior.
