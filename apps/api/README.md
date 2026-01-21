# API Orchestrator

A minimal orchestrator service that creates sessions, handles inquiry questions/answers, runs debates, and returns verifiable artifacts (bundle + receipt).

## Overview

The API orchestrator coordinates the Socratic Trident workflow:

1. **Session Creation**: Create a new session for a user query
2. **Inquiry**: Generate clarifying questions and collect answers
3. **Debate**: Run debate using fixture data and assemble response bundle
4. **Commitment**: Compute bundle commitment (Merkle root + hash) and submit to ledger
5. **Receipt**: Return verifiable bundle + receipt that can be validated by `st-verify`

## API Endpoints

### POST /v1/sessions

Create a new session.

**Request body:**
```json
{
  "query": "Should government fund X as a public good?"
}
```

**Response:**
```json
{
  "session_id": "sess_00000001",
  "created_at": "2026-01-15T00:00:00Z"
}
```

### POST /v1/sessions/:id/inquiry/questions

Generate 3-6 clarifying questions.

**Response:**
```json
{
  "questions": [
    {
      "q_id": "q1",
      "text": "What jurisdiction or context should we assume?",
      "category": "JURISDICTION"
    },
    ...
  ]
}
```

### POST /v1/sessions/:id/inquiry/answers

Submit answers to inquiry questions.

**Request body:**
```json
{
  "answers": [
    {
      "q_id": "q1",
      "answer": "Assume an OECD democracy"
    },
    ...
  ]
}
```

**Response:**
```json
{
  "gate": {
    "passed": true,
    "required": true,
    "failure_reason": null
  }
}
```

### POST /v1/sessions/:id/debate/run

Run debate and return verifiable bundle + receipt.

**Response:**
```json
{
  "bundle": {
    "bundle_id": "rb_00000001",
    "bundle_version": "rb.v1",
    "commitment": {
      "bundle_hash": "sha256:...",
      "merkle_root": "sha256:...",
      "ledger_receipt": { ... }
    },
    ...
  },
  "receipt": {
    "receipt_version": "receipt.v1",
    "bundle_hash": "sha256:...",
    "commitment_record": { ... },
    "inclusion_proof": { ... },
    "sth": { ... }
  }
}
```

### GET /v1/sessions/:id

Get session details.

**Response:**
```json
{
  "session_id": "sess_00000001",
  "created_at": "2026-01-15T00:00:00Z",
  "query": { ... },
  "inquiry": { ... },
  "has_bundle": true,
  "has_receipt": true
}
```

## Configuration

### Environment Variables

- `PORT`: Server port (default: 4000)
- `TRIDENT_LEDGER_BASE_URL`: Ledger service URL (default: `http://localhost:4001`)

## Development

```bash
# Install dependencies
pnpm install

# Run in development mode
pnpm --filter @trident/api dev

# Run tests
pnpm --filter @trident/api test

# Type check
pnpm --filter @trident/api typecheck

# Build
pnpm --filter @trident/api build
```

## End-to-End Demo

To test the full workflow:

1. **Start the ledger service:**
   ```bash
   pnpm --filter @trident/ledger dev
   ```

2. **Start the API service:**
   ```bash
   pnpm --filter @trident/api dev
   ```

3. **Create a session:**
   ```bash
   curl -X POST http://localhost:4000/v1/sessions \
     -H "Content-Type: application/json" \
     -d '{"query": "Should government fund X as a public good?"}'
   ```

4. **Get inquiry questions:**
   ```bash
   curl -X POST http://localhost:4000/v1/sessions/sess_00000001/inquiry/questions
   ```

5. **Submit answers:**
   ```bash
   curl -X POST http://localhost:4000/v1/sessions/sess_00000001/inquiry/answers \
     -H "Content-Type: application/json" \
     -d '{"answers": [{"q_id": "q1", "answer": "OECD democracy"}, ...]}'
   ```

6. **Run debate:**
   ```bash
   curl -X POST http://localhost:4000/v1/sessions/sess_00000001/debate/run
   ```

7. **Verify receipt:**
   ```bash
   # Save bundle and receipt to files
   curl -X POST http://localhost:4000/v1/sessions/sess_00000001/debate/run > response.json
   jq '.bundle' response.json > bundle.json
   jq '.receipt' response.json > receipt.json

   # Verify using st-verify
   pnpm --filter @trident/verifier st-verify receipt --bundle bundle.json --receipt receipt.json
   ```

## Implementation Notes

- **In-memory storage**: Sessions are stored in-memory (TODO: Postgres persistence)
- **Fixture-based debate**: Currently loads debate output from conformance fixture
- **Bundle assembly**: Assembles ResponseBundle rb.v1 with all committed paths
- **Commitment computation**: Uses `packages/canonical` to compute Merkle root and bundle hash
- **Ledger integration**: Submits commitment records to ledger service via HTTP
- **Verifiable artifacts**: Returns bundle + receipt that can be validated by `st-verify`

## Testing

- **Unit tests**: Test individual components (sessions, inquiry, bundle assembly)
- **Integration tests**: Test end-to-end workflow with ledger (requires ledger service running)
