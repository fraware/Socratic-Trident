# API Orchestrator

A minimal orchestrator service that creates sessions, handles inquiry questions/answers, runs debates, and returns verifiable artifacts (bundle + receipt).

## Purpose

Document the API’s externally visible contract and the core request/response workflow (Session → Inquiry → Debate → Bundle + Receipt), without duplicating runbook-level operational procedures.

## Audience

- Developers integrating against or modifying the API
- Operators debugging or validating a pilot deployment

## Last reviewed

2026-03-29

## Related

- `docs/RUNBOOK.md` (canonical operational workflows and commands)
- `packages/spec/openapi.yaml` (API OpenAPI source of truth)
- `packages/spec/ui-contract/openapi.yaml` (UI-focused OpenAPI artifact)
- `docs/API_OBSERVABILITY.md` (logs/metrics/readiness)

## Overview

The API orchestrator coordinates the Socratic Trident workflow:

1. **Session Creation**: Create a new session for a user query
2. **Inquiry**: Generate clarifying questions (LLM-generated contextual questions) and collect answers
3. **Debate**: Run debate using debate-engine or fixture mode and assemble response bundle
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

Generate 3-7 clarifying questions. By default the API uses real-model generation (`USE_REAL_MODELS=true` unless explicitly set to `false`). If disabled, it uses stub questions.

**Optional request body:**

```json
{
  "constraints": {
    "min_questions": 3,
    "max_questions": 7,
    "focus_areas": ["jurisdiction", "time_horizon"]
  }
}
```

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

**Optional request body:**

```json
{
  "debate_config": {
    "evidence_strictness": "warn",
    "synthesis_style": "crux_focused",
    "min_positions": 2,
    "target_positions": 2
  },
  "retrieval_config": {
    "max_retrieved": 10,
    "domain_allowlist": ["example.com"],
    "min_confidence": 0.7,
    "recency_days": 30
  }
}
```

**Response:**

```json
{
  "bundle": {
    "bundle_id": "rb_00000001",
    "bundle_version": "rb.v1",
    "meta": {
      "api_version": "1.0.0",
      "schemas_version": "rb.v1,receipt.v1"
    },
    "commitment": {
      "bundle_hash": "sha256:...",
      "merkle_root": "sha256:..."
    },
    "debate": {
      "debate_output": {
        "positions": [...],
        "synthesis": {...}
      },
      "debate_config": {
        "evidence_strictness": "warn",
        "synthesis_style": "crux_focused"
      }
    },
    "evidence_context": {
      "pack": {
        "provided": [],
        "retrieved": [],
        "decoy": []
      }
    },
    "revision": {...},
    "display": {
      "what_user_saw": {
        "settings": {...},
        "warnings": []
      }
    }
  },
  "receipt": {
    "receipt_version": "receipt.v1",
    "bundle_hash": "sha256:...",
    "commit_id": "cmt_00000001",
    "commitment_record": {...},
    "inclusion_proof": {...},
    "merkle_root": "sha256:...",
    "sth": {...}
  }
}
```

**Response Headers:**

```
X-API-Version: 1.0.0
X-Schemas-Version: rb.v1,receipt.v1
X-Request-ID: a1b2c3d4e5f6g7h8
```

### GET /v1/sessions/:id

Get session details.

**Response:**

```json
{
  "session_id": "sess_00000001",
  "created_at": "2026-01-15T00:00:00Z",
  "query": {...},
  "inquiry": {...},
  "has_bundle": true,
  "has_receipt": true
}
```

### GET /health

Health check endpoint (always accessible, no authentication required).

**Response:**

```json
{
  "status": "ok",
  "timestamp": "2026-01-15T00:00:00Z"
}
```

### GET /metrics

Metrics endpoint (always accessible, no authentication required). Returns Prometheus-format metrics or JSON.

**Response (Prometheus format):**

```
# HELP debate_run_count Total number of debate runs
# TYPE debate_run_count counter
debate_run_count 42

# HELP debate_fail_422_count Total number of 422 failures
# TYPE debate_fail_422_count counter
debate_fail_422_count 2

# HELP avg_latency_ms Average request latency in milliseconds
# TYPE avg_latency_ms gauge
avg_latency_ms 1250.5
```

## Configuration

### Environment Variables

**Required:**

- `DATABASE_URL`: PostgreSQL connection string (required for persistent sessions). Host port depends on how you run Postgres (e.g. `127.0.0.1:5433` for root `docker-compose.yml`, `127.0.0.1:55432` for `pnpm verify:local`); see [DATABASE_SETUP.md](../../DATABASE_SETUP.md).
- `TRIDENT_LEDGER_BASE_URL`: Ledger service URL (default: `http://localhost:4001`)

**Optional:**

- `PORT`: Server port (default: 4000)
- `USE_DEBATE_ENGINE`: Enable debate-engine mode (default: false, uses fixture mode)
- `USE_REAL_MODELS`: Enable real LLM providers (default: true; set `false` to force stub)
- `OPENAI_API_KEY`: OpenAI API key (required if using OpenAI provider)
- `ANTHROPIC_API_KEY`: Anthropic API key (required if using Anthropic provider)
- `TAVILY_API_KEY`: Tavily Search API key (optional, for evidence retrieval)
- `AUTH_ENABLED`: Enable Bearer token authentication (default: false)
- `AUTH_TOKENS`: Comma-separated list of valid tokens
- `ALLOWED_ORIGINS`: Comma-separated list of CORS allowed origins (required in production)
- `RATE_LIMIT_ENABLED`: Enable rate limiting (default: true)
- `RATE_LIMIT_WINDOW_MS`: Rate limit window in milliseconds (default: 60000)
- `RATE_LIMIT_MAX_REQUESTS`: Max requests per window (default: 100)

**Development:**

- `NODE_ENV=development`: Enables dev keys, disables auth by default

### Feature Flags

**USE_DEBATE_ENGINE:**

- `false` (default): Uses fixture mode, loads debate output from conformance vector
- `true`: Runs full debate-engine pipeline with real or stub models

**USE_REAL_MODELS:**

- `true` (default): Uses real LLM providers (requires API keys)
- `false`: Uses StubProvider for testing without API costs

## Development

```bash
# Install dependencies
pnpm install

# Run in development mode
pnpm --filter @trident/api dev

# Run tests
pnpm --filter @trident/api test

# Run integration tests
pnpm --filter @trident/api test integration

# Type check
pnpm --filter @trident/api typecheck

# Build
pnpm --filter @trident/api build
```

## Integration Tests

Comprehensive integration tests validate runtime behavior:

- **`api-flow.test.ts`**: Full API workflow (session → inquiry → debate)
- **`evidence-strictness.test.ts`**: Evidence strictness modes (log_only, warn, hard_fail)
- **`synthesis-styles.test.ts`**: Synthesis style differences (minimal, detailed, crux_focused)
- **`retrieval.test.ts`**: Evidence retrieval behavior and graceful fallback

See `apps/api/test/integration/README.md` for details.

**Running Integration Tests:**

```bash
# Run all integration tests
pnpm --filter @trident/api test integration

# Run specific test file
pnpm --filter @trident/api test evidence-strictness
```

**Fast Live Mode (recommended for Prime live integration):**

- Start API with `TRIDENT_LIVE_FAST_MODE=1` to keep calls live while reducing latency.
- Optionally set `INTEGRATION_PRIME_MODEL` to a faster Prime model for broad suites.
- Keep a smaller GPT-5 canary subset by running selected tests with your normal model settings.
- Integration tests default to `INTEGRATION_FAST_MODE=true`; set `INTEGRATION_FAST_MODE=false` for exhaustive permutations.

**Prerequisites:**

- API server must be running (tests check availability and skip gracefully if not)
- Uses stub provider by default (no API keys required)

## End-to-End Demo

To test the full workflow:

1. **Start the ledger service:**

   ```bash
   pnpm --filter @trident/ledger dev
   ```

2. **Start the API service:**

   ```bash
   # Set up database
   docker-compose up postgres -d
   pnpm db:migrate

   # Start API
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

- **PostgreSQL persistence**: Sessions are stored in PostgreSQL using Prisma ORM (survives API restarts)
- **Debate modes**: Supports fixture mode (default) and debate-engine mode (with `USE_DEBATE_ENGINE=true`)
- **Bundle assembly**: Assembles ResponseBundle rb.v1 with all committed paths
- **Commitment computation**: Uses `packages/canonical` to compute Merkle root and bundle hash
- **Ledger integration**: Submits commitment records to ledger service via HTTP
- **Verifiable artifacts**: Returns bundle + receipt that can be validated by `st-verify`
- **Structured logging**: All requests logged with unique request IDs
- **Metrics**: Automatic tracking of debate runs, failures, latencies
- **Rate limiting**: Per-IP rate limiting with configurable limits
- **Authentication**: Optional Bearer token authentication for pilot deployments

## Pilot Safety Features

See `apps/api/PILOT_SAFETY.md` for complete documentation on:

- Structured logging with request IDs
- Metrics endpoint (`/metrics`)
- Rate limiting (per-IP, configurable)
- Bearer token authentication
- CORS configuration

## Testing

- **Unit tests**: Test individual components (sessions, inquiry, bundle assembly)
- **Integration tests**: Test end-to-end workflow with ledger (requires ledger service running)
- **Contract tests**: Validate API responses against JSON schemas (in `packages/spec/test/contract.spec.ts`)

## Error Handling

**Evidence Strictness Failures (422):**

```json
{
  "code": "EVIDENCE_STRICT_FAIL",
  "message": "Evidence strictness check failed",
  "violations": [
    {
      "type": "missing_citation",
      "stance_id": "stance_PROPONENT_...",
      "claim_id": "claim_...",
      "message": "Factual claim requires citation or uncertainty note"
    }
  ]
}
```

**Rate Limit (429):**

```json
{
  "code": "RATE_LIMIT_EXCEEDED",
  "message": "Rate limit exceeded",
  "retry_after": 60
}
```

**Authentication Required (401):**

```json
{
  "code": "UNAUTHORIZED",
  "message": "Authentication required"
}
```
