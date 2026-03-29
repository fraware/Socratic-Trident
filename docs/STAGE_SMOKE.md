# Stage Smoke Test

## Purpose

Provide a reproducible, end-to-end validation procedure for a deployed stack (contracts, E2E, and independent receipt verification), suitable for release gates and operational go/no-go checks.

## Audience

Operators and release engineers validating a deployed environment.

## Last reviewed

2026-03-29

## Related

- `docs/RUNBOOK.md` (operational runbook; release checklist and gates)
- `docs/CONTRACT_VERSIONING.md` (version header semantics)
- `packages/spec/ui-contract/bundle.schema.json` and `packages/spec/ui-contract/receipt.schema.json` (canonical schemas)
- `docs/SECURITY.md` (pilot hardening; safe-by-default behavior)

The stage smoke test validates a deployed pilot stack end-to-end to ensure it's working correctly. It runs contract tests, E2E tests, and receipt verification against a live deployment.

## Overview

The stage smoke test (`pnpm stage:smoke`) performs the following checks:

1. **Contract Tests**: Validates API responses against JSON schemas (bundle.schema.json, receipt.schema.json)
2. **E2E Tests**: Runs Playwright tests against the deployed UI
3. **Receipt Verification**: Extracts bundle+receipt artifacts and verifies them using `st-verify receipt`

## Prerequisites

- `curl` - For API health checks
- `pnpm` - Package manager
- `node` - Node.js runtime
- `jq` or `python3` - For JSON parsing (optional but recommended)

## Required Environment Variables

### Base URL Configuration

Choose one of the following approaches:

**Option 1: Single Base URL (Recommended for Single-Origin Routing)**

```bash
export STAGE_SMOKE_BASE_URL="https://yourdomain.com"
```

This will automatically derive:

- API: `https://yourdomain.com/v1`
- Ledger: `https://yourdomain.com/ledger/v1`

**Option 2: Explicit API and Ledger URLs**

```bash
export STAGE_SMOKE_API_BASE_URL="https://api.yourdomain.com/v1"
export STAGE_SMOKE_LEDGER_BASE_URL="https://ledger.yourdomain.com/v1"
```

### Authentication (Optional)

If the deployed stack requires authentication:

```bash
export STAGE_SMOKE_AUTH_TOKEN="your-bearer-token"
```

### Output Directory (Optional)

By default, artifacts are saved to `/tmp/stage-smoke`. To change this:

```bash
export STAGE_SMOKE_OUTPUT_DIR="/path/to/output"
```

## Usage

### Basic Usage

```bash
# Set required environment variables
export STAGE_SMOKE_BASE_URL="https://yourdomain.com"
export STAGE_SMOKE_AUTH_TOKEN="your-token"  # If required

# Run stage smoke test
pnpm stage:smoke
```

### With Explicit URLs

```bash
export STAGE_SMOKE_API_BASE_URL="https://api.yourdomain.com/v1"
export STAGE_SMOKE_LEDGER_BASE_URL="https://ledger.yourdomain.com/v1"
export STAGE_SMOKE_AUTH_TOKEN="your-token"

pnpm stage:smoke
```

### Localhost Testing

```bash
export STAGE_SMOKE_BASE_URL="http://localhost"
pnpm stage:smoke
```

## Test Steps

### Step 1: Contract Tests

Runs contract tests against the deployed API URL:

- Validates API responses against JSON schemas
- Checks bundle structure compliance
- Checks receipt structure compliance
- Validates required headers (X-Request-ID, X-API-Version, X-Schemas-Version)

**Environment Variables Used:**

- `STAGE_SMOKE_API_URL` or `TRIDENT_API_BASE_URL`
- `STAGE_SMOKE_AUTH_TOKEN` or `TRIDENT_AUTH_TOKEN`

### Step 2: E2E Tests

Runs Playwright E2E tests against the deployed UI:

- Tests complete user flow (session creation → inquiry → debate)
- Validates UI components render correctly
- Tests receipt verification UI

**Environment Variables Used:**

- `VITE_TRIDENT_API_BASE_URL` (derived from `STAGE_SMOKE_API_BASE_URL`)
- `VITE_TRIDENT_LEDGER_BASE_URL` (derived from `STAGE_SMOKE_LEDGER_BASE_URL`)
- `VITE_TRIDENT_AUTH_TOKEN` (derived from `STAGE_SMOKE_AUTH_TOKEN`)

### Step 3: Extract Artifacts

Creates a test session and extracts bundle+receipt:

- Creates a session via API
- Generates inquiry questions
- Submits answers
- Runs debate
- Extracts bundle.json and receipt.json

**Output Location:** `$STAGE_SMOKE_OUTPUT_DIR` (default: `/tmp/stage-smoke`)

### Step 4: Verify Receipt

Runs `st-verify receipt` on extracted artifacts:

- Verifies bundle hash matches receipt
- Verifies Merkle root matches receipt
- Verifies publisher signature (if enabled)
- Verifies STH signature (if enabled)
- Verifies inclusion proof (if enabled)

## Output

On success, the script outputs:

```
=== Stage Smoke Test PASSED ===
All artifacts saved to: /tmp/stage-smoke
  - bundle.json
  - receipt.json
```

## Troubleshooting

### Contract Tests Fail

**Error:** "API request failed: POST /sessions - 401 Unauthorized"

**Solution:** Set `STAGE_SMOKE_AUTH_TOKEN` if authentication is required.

**Error:** "STAGE_SMOKE_API_URL or TRIDENT_API_BASE_URL must be set"

**Solution:** Set `STAGE_SMOKE_BASE_URL` or `STAGE_SMOKE_API_BASE_URL`.

### E2E Tests Fail

**Error:** "UI failed to respond"

**Solution:** Ensure the UI is accessible at `STAGE_SMOKE_BASE_URL`. Check firewall rules and service health.

**Error:** "E2E tests failed"

**Solution:** Check Playwright logs in `apps/ui/playwright-report/`. Ensure the UI can communicate with API/Ledger.

### Receipt Verification Fails

**Error:** "Receipt verification FAILED"

**Solution:** Check the bundle and receipt files in the output directory. Verify the ledger service is working correctly and signatures are valid.

### Artifact Extraction Fails

**Error:** "Failed to extract bundle" or "Failed to extract receipt"

**Solution:** Ensure `jq` or `python3` is installed. The script requires one of these for JSON parsing.

## CI/CD Integration

### GitHub Actions Example

```yaml
- name: Stage Smoke Test
  env:
    STAGE_SMOKE_BASE_URL: ${{ secrets.STAGE_BASE_URL }}
    STAGE_SMOKE_AUTH_TOKEN: ${{ secrets.STAGE_AUTH_TOKEN }}
  run: pnpm stage:smoke
```

### GitLab CI Example

```yaml
stage_smoke:
  script:
    - export STAGE_SMOKE_BASE_URL="${STAGE_BASE_URL}"
    - export STAGE_SMOKE_AUTH_TOKEN="${STAGE_AUTH_TOKEN}"
    - pnpm stage:smoke
  artifacts:
    paths:
      - /tmp/stage-smoke/
    expire_in: 1 week
```

## Environment Variable Reference

| Variable                      | Required | Description                               | Example                            |
| ----------------------------- | -------- | ----------------------------------------- | ---------------------------------- |
| `STAGE_SMOKE_BASE_URL`        | Yes\*    | Base URL for single-origin routing        | `https://yourdomain.com`           |
| `STAGE_SMOKE_API_BASE_URL`    | Yes\*    | API base URL (if not using BASE_URL)      | `https://api.yourdomain.com/v1`    |
| `STAGE_SMOKE_LEDGER_BASE_URL` | No       | Ledger base URL (auto-derived if not set) | `https://ledger.yourdomain.com/v1` |
| `STAGE_SMOKE_AUTH_TOKEN`      | No       | Bearer token for authentication           | `your-token-here`                  |
| `STAGE_SMOKE_OUTPUT_DIR`      | No       | Output directory for artifacts            | `/tmp/stage-smoke`                 |

\*Either `STAGE_SMOKE_BASE_URL` or `STAGE_SMOKE_API_BASE_URL` must be set.

## Related Documentation

- [Contract Tests](../packages/spec/README.md) - Contract and specification overview
- [E2E Tests](../apps/ui/e2e) - E2E test suite location
- [Verifier Package](../packages/verifier) - Receipt verification implementation
- [Pilot Deployment](./DEPLOY_PILOT.md) - Pilot deployment guide
