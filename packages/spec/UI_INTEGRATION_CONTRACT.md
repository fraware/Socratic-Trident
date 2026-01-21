# UI Integration Contract

This document defines the stable integration surface between the Socratic Trident backend API and frontend clients (Vite/React apps).

## Overview

The UI integration contract ensures that frontend developers can build clients independently without breaking changes. All artifacts needed for client implementation are provided in `packages/spec/ui-contract/`.

## Endpoints

### 1. Create Session

**Endpoint:** `POST /v1/sessions`

**Request:**
```json
{
  "query": "Should government fund X as a public good?" // optional
}
```

**Response (201):**
```json
{
  "session_id": "sess_0000000001",
  "created_at": "2026-01-15T00:00:00Z"
}
```

**Headers:**
- `X-API-Version: 1.0.0`
- `X-Schemas-Version: rb.v1,receipt.v1`
- `X-Request-ID: <unique-request-id>`

### 2. Generate Inquiry Questions

**Endpoint:** `POST /v1/sessions/{id}/inquiry/questions`

**Request:**
```json
{
  "constraints": { // optional
    "min_questions": 3,
    "max_questions": 7,
    "focus_areas": ["JURISDICTION", "OBJECTIVE"]
  }
}
```

**Response (200):**
```json
{
  "questions": [
    {
      "q_id": "q1",
      "text": "What jurisdiction or context should we assume?",
      "category": "JURISDICTION",
      "rationale": "Clarifies legal and regulatory context",
      "answer_type": "text"
    }
    // ... 3-7 questions total
  ]
}
```

**Headers:**
- `X-API-Version: 1.0.0`
- `X-Schemas-Version: rb.v1,receipt.v1`
- `X-Request-ID: <unique-request-id>`

### 3. Submit Inquiry Answers

**Endpoint:** `POST /v1/sessions/{id}/inquiry/answers`

**Request:**
```json
{
  "answers": [
    {
      "q_id": "q1",
      "answer": "OECD democracy"
    }
    // ... one answer per question
  ]
}
```

**Response (200):**
```json
{
  "gate": {
    "passed": true,
    "required": true,
    "failure_reason": null
  }
}
```

**Headers:**
- `X-API-Version: 1.0.0`
- `X-Schemas-Version: rb.v1,receipt.v1`
- `X-Request-ID: <unique-request-id>`

### 4. Run Debate

**Endpoint:** `POST /v1/sessions/{id}/debate/run`

**Request:**
```json
{
  "debate_config": {
    "evidence_strictness": "warn", // "log_only" | "warn" | "hard_fail"
    "synthesis_style": "crux_focused", // "minimal" | "detailed" | "crux_focused"
    "min_positions": 2,
    "target_positions": 2,
    "stance_provider_map": { // optional
      "PROPONENT": {
        "provider": "openai",
        "model": "gpt-4o-mini"
      }
    }
  },
  "retrieval_config": { // optional
    "max_retrieved": 5,
    "domain_allowlist": ["example.com"],
    "min_confidence": 0.7,
    "recency_days": 30
  }
}
```

**Response (200):**
```json
{
  "bundle": { /* Bundle object */ },
  "receipt": { /* Receipt object */ }
}
```

**Response (422) - Evidence Strict Fail:**
```json
{
  "code": "EVIDENCE_STRICT_FAIL",
  "violations": [
    {
      "type": "missing_citation",
      "stance_id": "stance_PROPONENT_45c90c2568",
      "claim_id": "c_f64551fcd6",
      "claim_text": "X has large positive spillovers",
      "message": "Claim lacks supporting evidence citation"
    }
  ],
  "message": "Evidence discipline violations detected"
}
```

**Headers:**
- `X-API-Version: 1.0.0`
- `X-Schemas-Version: rb.v1,receipt.v1`
- `X-Request-ID: <unique-request-id>`

## Required Headers

All API responses include these headers:

### `X-API-Version`
- **Type:** String
- **Example:** `"1.0.0"`
- **Purpose:** API version that generated the response
- **Usage:** Check for breaking changes; increment on breaking changes

### `X-Schemas-Version`
- **Type:** String (comma-separated)
- **Example:** `"rb.v1,receipt.v1"`
- **Purpose:** Schema versions for bundle and receipt
- **Usage:** Validate bundle/receipt structure; increment on schema changes

### `X-Request-ID`
- **Type:** String (hex)
- **Example:** `"a1b2c3d4e5f6g7h8"`
- **Purpose:** Unique request identifier for tracing
- **Usage:** Include in error reports and logs

## Error Shapes

### 400 Bad Request
```json
{
  "error": "Bad request message",
  "details": "Additional details"
}
```

### 404 Not Found
```json
{
  "error": "Session not found",
  "session_id": "sess_0000000001"
}
```

### 422 Unprocessable Entity (Evidence Strict Fail)
```json
{
  "code": "EVIDENCE_STRICT_FAIL",
  "violations": [
    {
      "type": "missing_citation" | "unknown_evidence_id" | "decoy_citation",
      "stance_id": "string",
      "claim_id": "string",
      "claim_text": "string",
      "evidence_id": "string", // present for unknown_evidence_id and decoy_citation
      "message": "string"
    }
  ],
  "message": "Human-readable error message"
}
```

**When this occurs:**
- `debate_config.evidence_strictness` is set to `"hard_fail"`
- Evidence discipline violations are detected
- Bundle generation is prevented
- UI should display violations and allow user to adjust settings

### 500 Internal Server Error
```json
{
  "error": "Internal server error",
  "details": "Error details"
}
```

### 503 Service Unavailable
```json
{
  "error": "Failed to submit to ledger",
  "details": "Ledger connection error"
}
```

## Bundle Structure (UI-Reliant Paths)

The bundle contains these paths that the UI relies on:

### Required Paths
- `bundle.bundle_id` - Unique bundle identifier
- `bundle.bundle_version` - Schema version (`"rb.v1"`)
- `bundle.meta.api_version` - API version
- `bundle.meta.schemas_version` - Schema versions
- `bundle.debate.debate_output.positions[]` - Array of positions (≥2)
  - `positions[].stance_id` - Position identifier
  - `positions[].stance` - Position name (e.g., "PROPONENT")
  - `positions[].thesis` - Position thesis statement
- `bundle.debate.debate_output.synthesis.minimal_answer` - Synthesis text
- `bundle.debate.debate_output.synthesis.cruxes[]` - Array of cruxes
  - `cruxes[].crux_id` - Crux identifier
  - `cruxes[].text` - Crux text
- `bundle.evidence_context.pack.provided[]` - Provided evidence array
- `bundle.evidence_context.pack.retrieved[]` - Retrieved evidence array
- `bundle.evidence_context.pack.decoy[]` - Decoy evidence array
- `bundle.revision.parent_bundle_hash` - Parent bundle hash (null for initial)
- `bundle.revision.revision_reason` - Reason for revision
- `bundle.revision.what_changed[]` - Array of change descriptions
- `bundle.revision.json_patch_rfc6902[]` - RFC 6902 patch array

### Optional Paths (UI Should Handle Gracefully)
- `bundle.commitment.bundle_hash` - Bundle hash (may be absent)
- `bundle.commitment.merkle_root` - Merkle root (may be absent)
- `bundle.display.what_user_saw.warnings[]` - Warnings array (present when `evidence_strictness=warn`)
  - `warnings[].type` - Warning type (e.g., `"evidence_violation"`)
  - `warnings[].message` - Warning message
  - `warnings[].severity` - Severity level (e.g., `"warning"`)
- `bundle.display.what_user_saw.synthesis_style` - Synthesis style used
- `bundle.display.what_user_saw.settings` - User-requested settings mirror

## Receipt Structure

The receipt contains:
- `receipt.receipt_version` - Schema version (`"receipt.v1"`)
- `receipt.bundle_hash` - Bundle hash (matches `bundle.commitment.bundle_hash`)
- `receipt.commit_id` - Commit identifier
- `receipt.commitment_record` - Commitment record with publisher signature
- `receipt.inclusion_proof` - Merkle inclusion proof
- `receipt.merkle_root` - Merkle root (matches `bundle.commitment.merkle_root`)
- `receipt.sth` - Signed Tree Head
- `receipt.verifier_hints` - Verification hints

## Authentication

**Header Format:**
```
Authorization: Bearer <token>
```

**When Required:**
- Production deployments (`AUTH_ENABLED=true`)
- Optional in development (disabled by default)

**Exempt Endpoints:**
- `GET /health` - Always accessible
- `GET /metrics` - Always accessible

## CORS

**Development:**
- Automatically allows `http://localhost:5173` (Vite default)
- Also allows `http://localhost:3000` (Next.js default)

**Production:**
- Requires `ALLOWED_ORIGINS` environment variable
- Must be comma-separated list: `https://app.example.com,https://www.example.com`

**Exposed Headers:**
- `X-Request-ID`
- `X-API-Version`
- `X-Schemas-Version`
- `X-RateLimit-Limit`
- `X-RateLimit-Remaining`
- `X-RateLimit-Reset`

## Rate Limiting

**Headers:**
- `X-RateLimit-Limit` - Maximum requests per window
- `X-RateLimit-Remaining` - Remaining requests in current window
- `X-RateLimit-Reset` - ISO timestamp when limit resets

**Response (429 Too Many Requests):**
```json
{
  "error": "Rate limit exceeded",
  "message": "Too many requests. Limit: 100 per 60 seconds",
  "retryAfter": 30
}
```

## Versioning

See `VERSIONING.md` for detailed versioning guidance.

### Breaking Changes

A breaking change requires incrementing the API version (`X-API-Version`):

1. **Removing an endpoint**
2. **Removing a required field** from request or response
3. **Changing field types** (e.g., string → number)
4. **Changing required fields** to optional (may break clients expecting them)
5. **Removing response headers** that clients rely on
6. **Changing error codes** for the same error condition

### Non-Breaking Changes

These changes do NOT require version increment:

1. **Adding new endpoints**
2. **Adding optional fields** to requests or responses
3. **Adding new response headers**
4. **Expanding enum values** (if client handles unknown values gracefully)
5. **Changing error messages** (as long as error code stays the same)
6. **Adding new error codes** for new error conditions

### Schema Versioning

Bundle and receipt schemas are versioned separately:
- Bundle schema: `rb.v1`, `rb.v2`, etc.
- Receipt schema: `receipt.v1`, `receipt.v2`, etc.

Schema versions increment when:
- Required fields are added or removed
- Field types change
- Field semantics change in incompatible ways

## Client Implementation Guide

1. **Start with OpenAPI spec:** Use `packages/spec/ui-contract/openapi.yaml` to generate client code
2. **Validate responses:** Use JSON schemas in `packages/spec/ui-contract/` with Ajv
3. **Check version headers:** Always read `X-API-Version` and `X-Schemas-Version`
4. **Handle errors gracefully:** Implement error handling for all error shapes
5. **Use request IDs:** Include `X-Request-ID` in error reports
6. **Respect rate limits:** Check `X-RateLimit-*` headers and implement backoff

## Artifacts

All artifacts needed for client implementation are in `packages/spec/ui-contract/`:

- `openapi.yaml` - Complete OpenAPI 3.1.0 specification
- `bundle.schema.json` - JSON Schema for Bundle (Ajv-compatible)
- `receipt.schema.json` - JSON Schema for Receipt (Ajv-compatible)
- `VERSIONING.md` - Detailed versioning guidance

## Examples

See `packages/spec/fixtures/` for example bundles and receipts.
