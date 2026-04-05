# Socratic Trident runbook

**Single source of truth for operational workflows** (local development, tests, exports, and evaluation deployments).

This runbook provides step-by-step instructions for common tasks. Commands are aligned with [continuous integration](../.github/workflows/ci.yml) unless noted otherwise.

**Documentation index:** [README.md](README.md) (all guides). **Glossary:** [GLOSSARY.md](GLOSSARY.md).

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Local Development](#local-development)
3. [Running Services](#running-services)
4. [Testing](#testing)
5. [Export and Verification](#export-and-verification)
6. [Failure scenarios and resilience drills](#failure-scenarios-and-resilience-drills)
7. [Troubleshooting](#troubleshooting)

---

## Prerequisites

### Required Software

- **Node.js**: 20+ (64-bit recommended)
- **pnpm**: 9.15.4+ (enforced via `packageManager` field)
- **PostgreSQL**: 16+ (or Docker for containerized setup)
- **Docker**: For containerized database and E2E testing
- **Playwright browsers**: For UI E2E tests (installed automatically)

### Initial Setup

```bash
# 1. Clone repository
git clone https://github.com/fraware/Socratic-Trident.git
cd Socratic-Trident

# 2. Install dependencies
pnpm install

# 3. Build all packages
pnpm build

# 4. Set up database (Docker Compose - recommended)
docker-compose up postgres -d
# Root compose publishes Postgres on host port 5433 (see docs/DATABASE_SETUP.md)
export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident"
pnpm db:migrate

# 5. Install Playwright browsers (for E2E tests)
pnpm --filter @trident/ui test:e2e:install
```

**Verification**: All commands above are tested in CI (`.github/workflows/ci.yml`).

---

## Local Development

### Quick Start (All Services)

Run all services in separate terminals:

**Terminal 1: Ledger Service**

```bash
pnpm --filter @trident/ledger dev
# Runs on http://localhost:4001
# Health check: http://localhost:4001/health
```

**Terminal 2: API Service**

```bash
# Ensure database is running
docker-compose up postgres -d

# Run migrations (first time or after schema changes)
export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident"
pnpm db:migrate

# Start API
export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident"
pnpm --filter @trident/api dev
# Runs on http://localhost:4000
# Health check: http://localhost:4000/health
```

**Terminal 3: UI Application**

```bash
pnpm --filter @trident/ui dev
# Runs on http://localhost:8080
# Connects to API (http://localhost:4000) and Ledger (http://localhost:4001)
```

**Verification**: These commands are used in `scripts/smoke-e2e.sh` and `scripts/run-e2e-real.js`.

### One-Command Local Verification (Windows / Docker Desktop)

If you want a single "go / no-go" command for local end-to-end wiring (DB schema + API health + one session creation):

```powershell
pnpm verify:local
```

To open **API, ledger, and UI** in separate PowerShell windows against the same `55432` Postgres (uses password `trident_prod`, not compose `trident_dev`):

```powershell
pnpm dev:up
```

What it does:

- Ensures Docker Desktop is reachable and starts the local Postgres container (`trident-local-postgres`) on port `55432`
- Runs `pnpm --filter @trident/db db:migrate:deploy` against that Postgres
- Starts the API (`apps/api`) and waits for `GET http://localhost:4000/health`
- Sends one `POST http://localhost:4000/v1/sessions`

If Docker Desktop isn't running, `pnpm verify:local` fails fast with instructions to start it.

### Environment Variables

**API Service** (`apps/api`):

- `PORT` - API server port (default: `4000`)
- `DATABASE_URL` - PostgreSQL connection string (required)
- `TRIDENT_API_BASE_URL` - Public API URL (default: `http://localhost:4000`)
- `TRIDENT_LEDGER_BASE_URL` - Ledger service URL (default: `http://localhost:4001`)
- `USE_DEBATE_ENGINE` - Enable debate engine mode (`true`/`false`, default: `false`)
- `USE_REAL_MODELS` - Use real LLM providers (`true`/`false`, default: `true`; set `false` to force stub mode)
- `OPENAI_API_KEY` - OpenAI API key (if using real models)
- `ANTHROPIC_API_KEY` - Anthropic API key (if using real models)
- `TAVILY_API_KEY` - Tavily Search API key (for evidence retrieval)

**Ledger Service** (`apps/ledger`):

- `PORT` or `LEDGER_PORT` - Ledger server port (default: `4001`)
- `LEDGER_LOG_PATH` - Path to log file (default: `data/log.jsonl`)

**UI Application** (`apps/ui`):

- `PORT` - Development server port (default: `8080`)
- `VITE_TRIDENT_API_BASE_URL` - API base URL (default: `http://localhost:4000`)
- `VITE_TRIDENT_LEDGER_BASE_URL` - Ledger base URL (default: `http://localhost:4001`)
- `VITE_TRIDENT_MOCK_API` - Enable mock API mode (`true`/`false`, default: `false`)

**Playwright** (`apps/ui` E2E):

- `PLAYWRIGHT_UI_PORT` - Port for the Vite server Playwright starts (default: `5179`)
- `E2E_MODE` - Set to `real` to start the UI **without** MSW when running real-backend tests (also inferred when you pass `--project=real`)
- `PLAYWRIGHT_REUSE_SERVER` - Set to `true` to reuse an already-running dev server on the same port

### Database Management

```bash
# Generate Prisma client
pnpm db:generate

# Run migrations
pnpm db:migrate

# Deploy migrations (production)
pnpm db:migrate:deploy

# Seed database (optional)
pnpm db:seed

# Open Prisma Studio (database GUI)
pnpm db:studio
```

**Verification**: Database commands are used in CI and `scripts/smoke-e2e.sh`.

---

## Running Services

### Full Stack Development

**Option 1: Manual (Recommended for Development)**

Run each service in a separate terminal as shown in [Local Development](#local-development).

**Option 2: Docker Compose**

```bash
# Start all services (postgres, api, ledger, web)
docker-compose up

# Start only postgres
docker-compose up postgres -d

# Stop all services
docker-compose down
```

**Verification**: Docker Compose configuration is tested in `scripts/smoke-e2e.sh` and `scripts/run-e2e-real.js`.

### Service Health Checks

```bash
# Check API health
curl http://localhost:4000/health

# Check Ledger health
curl http://localhost:4001/health

# Expected response: {"status":"ok"} or {"ok":true}
```

**Verification**: Health checks are used in `scripts/smoke-e2e.sh` and `scripts/run-e2e-real.js`.

### Port Configuration

**Canonical Ports** (used throughout documentation and CI):

- API: `4000` (configurable via `PORT`)
- Ledger: `4001` (configurable via `LEDGER_PORT` or `PORT`)
- UI: `8080` for normal `pnpm --filter @trident/ui dev` (configurable via `PORT`)
- Playwright UI server: `5179` by default (`PLAYWRIGHT_UI_PORT`) so E2E does not fight your dev server on `8080`
- Postgres **host** port: `5433` for root `docker-compose.yml`; `5432` for `docker-compose.e2e.yml`; `55432` for `pnpm verify:local` / `pnpm dev:up` (see [DATABASE_SETUP.md](DATABASE_SETUP.md))

**Verification**: Ports are consistent across `docker-compose.yml`, `docker-compose.e2e.yml`, and the PowerShell local scripts.

---

## Testing

### Unit Tests

```bash
# Run all tests
pnpm test

# Run specific package tests
pnpm --filter @trident/verifier test
pnpm --filter @trident/api test
pnpm --filter @trident/ui test

# Watch mode
pnpm --filter @trident/verifier test --watch
```

**Verification**: `pnpm test` is run in CI (`.github/workflows/ci.yml`).

### Type Checking

```bash
# Check all packages
pnpm typecheck

# Check specific package
pnpm --filter @trident/api typecheck
```

**Verification**: `pnpm typecheck` is run in CI.

### Linting

```bash
# Lint all packages
pnpm lint

# Lint specific package
pnpm --filter @trident/ui lint
```

**Verification**: `pnpm lint` is run in CI.

### Contract Tests

Contract tests validate API contracts, schema compliance, and version compatibility:

```bash
# Run all contract tests (fixture-based + compatibility)
pnpm --filter @trident/spec test

# Watch mode
pnpm --filter @trident/spec test:watch

# Stage contract tests (requires deployed API, skips if env vars not set)
STAGE_SMOKE_API_URL=https://api.example.com pnpm --filter @trident/spec test
```

**Test Suites**:

1. **`contract.spec.ts`**: Golden contract tests using fixtures
   - Validates all fixtures against JSON schemas
   - Ensures UI path requirements are met
   - Validates version headers
   - Detects breaking changes

2. **`compatibility-matrix.spec.ts`**: Version compatibility tests
   - Backwards compatibility: Old fixtures validate against current schema
   - Forward compatibility: New optional fields accepted
   - UI compatibility assessment

3. **`contract-stage.spec.ts`**: Stage/deployment tests
   - Tests deployed API endpoints (skips automatically when env vars not set)
   - Validates live API responses against schemas

**Fixture Requirements**: All bundle fixtures must include `meta` object, proper `evidence_context.pack` structure (`provided`, `retrieved`, `decoy`), and conform to schema patterns. See `packages/spec/FIXTURE_UPDATE_GUIDE.md` for details.

**Verification**: Both commands are run in CI.

### E2E Tests

#### Mock E2E (CI-Safe, Default)

Uses MSW (Mock Service Worker) for deterministic, backend-free testing:

```bash
# Run mock E2E tests (default)
pnpm test:e2e:mock
# or
pnpm --filter @trident/ui test:e2e:mock

# Run with UI mode for debugging
pnpm --filter @trident/ui test:e2e:mock --ui

# Run specific test file
pnpm --filter @trident/ui test:e2e:mock e2e/critical-flow.spec.ts
```

**Verification**: Mock E2E tests run in CI (`.github/workflows/ci.yml`).

#### Real E2E (Integration Testing)

Tests against live backend (API + Ledger). Requires Docker:

```bash
# Option 1: Use convenience script (recommended)
# Starts docker-compose, runs tests, cleans up
pnpm e2e:real

# Option 2: Manual setup
docker-compose -f docker-compose.e2e.yml up -d
# Wait for services to be ready, then (MSW off when using --project=real):
pnpm --filter @trident/ui test:e2e:real
# Cleanup:
docker-compose -f docker-compose.e2e.yml down
```

**Verification**: `pnpm e2e:real` uses `scripts/run-e2e-real.js` (sets `E2E_MODE=real` and wires API/ledger URLs). For ad-hoc runs, set `E2E_MODE=real` or rely on `--project=real` so the Playwright-started Vite server does not enable MSW.

### Smoke Test (End-to-End Verification)

Full system test that creates a session, runs debate, and verifies receipt:

```bash
# Run smoke test
pnpm smoke-e2e
# or
./scripts/smoke-e2e.sh

# Custom output directory
SMOKE_OUTPUT_DIR=./test-output ./scripts/smoke-e2e.sh
```

**What it does**:

1. Starts PostgreSQL (via docker-compose if not running)
2. Starts Ledger and API services
3. Creates a session
4. Generates inquiry questions
5. Submits inquiry answers
6. Runs debate and gets bundle + receipt
7. Verifies receipt using `st-verify`

**Output**: All artifacts saved to `/tmp/smoke-e2e/` (or `$SMOKE_OUTPUT_DIR`):

- `bundle.json` - Debate bundle
- `receipt.json` - Cryptographic receipt
- `session.json` - Session metadata
- `questions.json` - Inquiry questions
- `answers.json` - Inquiry answers
- `debate.json` - Full debate response

**Verification**: Script is tested manually and documented in root README.

### Stage Smoke Test (Deployed Stack Validation)

Validates a deployed evaluation stack end-to-end. The contract-stage tests automatically skip when environment variables are not set, so they won't fail in local development.

```bash
# Set environment variables
export STAGE_SMOKE_BASE_URL="https://yourdomain.com"
export STAGE_SMOKE_AUTH_TOKEN="your-token"  # If required

# Run stage smoke test
pnpm stage:smoke
```

**What it does**:

1. Runs contract tests against deployed API URL
2. Runs E2E tests against deployed stack
3. Extracts bundle+receipt artifacts
4. Verifies receipt using `st-verify`

**Environment Variables**:

- `STAGE_SMOKE_BASE_URL` - Base URL for single-origin routing (e.g., `https://yourdomain.com`)
- `STAGE_SMOKE_API_BASE_URL` - API base URL (if not using BASE_URL)
- `STAGE_SMOKE_LEDGER_BASE_URL` - Ledger base URL (auto-derived if not set)
- `STAGE_SMOKE_AUTH_TOKEN` - Bearer token for authentication (optional)
- `STAGE_SMOKE_OUTPUT_DIR` - Output directory (default: `/tmp/stage-smoke`)

**Output**: All artifacts saved to `$STAGE_SMOKE_OUTPUT_DIR`:

- `bundle.json` - Debate bundle
- `receipt.json` - Cryptographic receipt

**See [docs/STAGE_SMOKE.md](STAGE_SMOKE.md) for complete documentation.**

---

## Export and Verification

### Producing an Export

#### Via UI

1. Complete a debate session in the UI
2. Navigate to the verification/export view
3. Click "Export Bundle" button
4. Download ZIP archive containing:
   - `bundle-{sessionId}.json` - Complete debate bundle
   - `receipt-{sessionId}.json` - Cryptographic receipt
   - `export-{sessionId}.html` - Human-readable HTML summary
   - `export-{sessionId}.txt` - Plain text summary
   - `meta-{sessionId}.json` - Export metadata
   - `manifest-{sessionId}.json` - Export manifest

**Verification**: Export functionality is tested in `apps/ui/e2e/export.spec.ts`.

#### Via API

```bash
# 1. Create session
SESSION_RESPONSE=$(curl -X POST http://localhost:4000/v1/sessions \
  -H "Content-Type: application/json" \
  -d '{"query": "Should we invest in renewable energy?"}')

# 2. Extract session_id (requires jq or manual parsing)
SESSION_ID=$(echo "$SESSION_RESPONSE" | jq -r '.session_id')

# 3. Generate inquiry questions
curl -X POST "http://localhost:4000/v1/sessions/$SESSION_ID/inquiry/questions" \
  -H "Content-Type: application/json" \
  -o questions.json

# 4. Submit answers (extract question IDs from questions.json)
curl -X POST "http://localhost:4000/v1/sessions/$SESSION_ID/inquiry/answers" \
  -H "Content-Type: application/json" \
  -d '{
    "answers": [
      {"q_id": "q1", "answer": "OECD democracy"},
      {"q_id": "q2", "answer": "Both efficiency and equity"}
    ]
  }' \
  -o answers.json

# 5. Run debate
curl -X POST "http://localhost:4000/v1/sessions/$SESSION_ID/debate/run" \
  -H "Content-Type: application/json" \
  -d '{
    "debate_config": {
      "evidence_strictness": "log_only",
      "synthesis_style": "minimal"
    }
  }' \
  -o debate.json

# 6. Extract bundle and receipt
jq '.bundle' debate.json > bundle.json
jq '.receipt' debate.json > receipt.json
```

**Verification**: API workflow is tested in `scripts/smoke-e2e.sh` and `apps/api/test/integration/api-flow.test.ts`.

### Verifying with CLI

Use the `st-verify` CLI tool to independently verify receipts:

```bash
# Build verifier (if not already built)
pnpm --filter @trident/verifier build

# Verify receipt
pnpm --filter @trident/verifier st-verify receipt \
  --bundle bundle.json \
  --receipt receipt.json

# Expected output:
# ✓ Receipt verification passed
```

**Other verification modes**:

```bash
# Verify disclosed leaves (selective disclosure)
pnpm --filter @trident/verifier st-verify disclosed \
  --bundle bundle.json \
  --receipt receipt.json \
  --disclosed-paths '["/debate/debate_output/positions/0/thesis"]'

# Verify revision chain
pnpm --filter @trident/verifier st-verify revision \
  --parent-bundle parent-bundle.json \
  --child-bundle child-bundle.json \
  --receipt receipt.json
```

**Verification**: CLI verification is tested in `packages/verifier/test/verifier.conformance.spec.ts` and used in `scripts/smoke-e2e.sh`.

### Verifying in UI

The UI includes built-in verification:

1. Complete a debate session
2. Navigate to the verification drawer/panel
3. Click "Verify Receipt" button
4. View verification results:
   - **Full verification**: All cryptographic checks passed
   - **Partial verification**: Hash and structure verified
   - **Failed**: One or more checks did not pass

**Verification**: UI verification is tested in `apps/ui/e2e/verification.spec.ts` and uses `@trident/verifier/browser`.

### Transparency Explorer (Platform-Level Log View)

Use the explorer route to inspect all logged commitments as metadata (no debate content rendering):

1. Open `http://localhost:8080/transparency` (or your configured UI origin + `/transparency`).
2. Filter by `commit_id`, `bundle_hash`, and optional time bounds.
3. Use **Verify Inclusion** on a row to fetch `commitment_record + inclusion_proof + sth`.
4. Use **Consistency Check** (`from`/`to` tree sizes) to fetch append-only consistency proofs.

Backend dependencies:

- API running (`http://localhost:4000`) for normal debate flow.
- Ledger running (`http://localhost:4001`) for explorer and proof endpoints.

Reference API endpoints:

- `GET /v1/records`
- `GET /v1/record/by-bundle-hash/:bundle_hash`
- `GET /v1/proof/inclusion/:commit_id`
- `GET /v1/consistency?from=...&to=...`

---

## Failure scenarios and resilience drills

Use these against a running **Docker Compose evaluation stack** to confirm **fail-closed** behavior: the UI must not show debate results when verification or upstream calls fail.

**Scenarios to exercise:**

1. **429 rate limit** — Set `RATE_LIMIT_ENABLED=true`, low `RATE_LIMIT_MAX_REQUESTS`, restart `api`, then hammer `POST /v1/sessions` (or use the UI). Expect a clear rate-limit error, request ID, retry when appropriate, and **no** bundle/receipt rendered.
2. **422 evidence hard-fail** — Set evidence strictness to hard fail (UI local settings or `debate_config`), run a debate that violates evidence rules. Expect `EVIDENCE_STRICT_FAIL` messaging, optional “relax to warning,” and **no** results until resolved.
3. **Ledger offline** — `docker compose -f infra/compose/docker-compose.pilot.yml stop ledger`, run a debate path that needs the ledger. Expect connectivity / service errors, request ID, retry; **no** partial results. Restart `ledger` and confirm recovery.
4. **API restart mid-request** — Start a debate, restart `api` during the request. Expect timeout/connection handling, retry, preserved session where applicable, **no** partial bundle.

**Automated coverage:**

```bash
pnpm --filter @trident/ui test:e2e e2e/failure-scenarios.spec.ts
pnpm --filter @trident/ui test:e2e e2e/failure-scenarios.spec.ts -g "rate limit"
pnpm --filter @trident/ui test:e2e e2e/failure-scenarios.spec.ts -g "ledger offline"
```

Procedures and a verification checklist for these drills live in [TESTING.md](TESTING.md#failure-and-resilience-drills). Implementation references: `apps/ui/src/lib/errors.ts`, `apps/api/src/rate-limit.ts`, evidence strictness notes in `apps/api/README.md`.

---

## Troubleshooting

### Build Failures

```bash
# Clear caches and rebuild
rm -rf node_modules .turbo
pnpm install
pnpm build
```

### Port Already in Use

```bash
# Use different ports
PORT=4002 pnpm --filter @trident/api dev
PORT=8081 pnpm --filter @trident/ui dev
```

### Database Connection Issues

```bash
# Check PostgreSQL is running
docker-compose ps postgres

# Check connection string
echo $DATABASE_URL

# Run migrations
pnpm db:migrate

# Reset database (dev only)
pnpm db:migrate:reset
```

### UI Not Connecting to Backend

1. Verify backend services are running:

   ```bash
   curl http://localhost:4000/health
   curl http://localhost:4001/health
   ```

2. Check UI environment variables:

   ```bash
   echo $VITE_TRIDENT_API_BASE_URL
   echo $VITE_TRIDENT_LEDGER_BASE_URL
   ```

3. Check browser console for CORS errors

### E2E Tests Failing

**WebServer timeout**:

- Ensure no other process is using port 8081
- Check that `pnpm exec vite` works manually
- Verify Playwright browsers are installed: `pnpm --filter @trident/ui test:e2e:install`

**Mock mode not working**:

- Ensure `VITE_TRIDENT_MOCK_API=true` is set
- Check browser console for MSW errors
- Verify MSW service worker is registered

### Verification Failures

**CLI verification fails**:

- Ensure bundle and receipt files are valid JSON
- Check that bundle hash matches receipt
- Verify receipt signatures are present

**UI verification fails**:

- Check browser console for errors
- Verify `@trident/verifier/browser` is available
- Ensure bundle and receipt are complete (not redacted)

---

## Quick Reference

### Common Commands

```bash
# Setup
pnpm install && pnpm build
docker-compose up postgres -d && pnpm db:migrate

# Development
pnpm --filter @trident/ledger dev  # Terminal 1
pnpm --filter @trident/api dev     # Terminal 2
pnpm --filter @trident/ui dev      # Terminal 3

# Testing
pnpm test                          # All tests
pnpm test:e2e:mock                 # Mock E2E
pnpm e2e:real                      # Real E2E
pnpm smoke-e2e                     # Full smoke test

# Verification
pnpm --filter @trident/verifier st-verify receipt \
  --bundle bundle.json --receipt receipt.json
```

### Service URLs

- **UI**: http://localhost:8080
- **API**: http://localhost:4000
- **Ledger**: http://localhost:4001
- **API Health**: http://localhost:4000/health
- **Ledger Health**: http://localhost:4001/health

### File Locations

- **Database**: PostgreSQL (Docker volume: `postgres_data`)
- **Ledger Log**: `apps/ledger/data/log.jsonl`
- **Build Output**: `apps/ui/dist/` (UI), `packages/*/dist/` (packages)
- **Test Output**: `/tmp/smoke-e2e/` (smoke test), `apps/ui/test-results/` (E2E)

---

## Release Checklist

This section provides exact gates for verifying a release candidate from a clean clone. All gates must pass for the release candidate to be considered valid.

### Exact Gates

From a fresh clone, run these commands in sequence. Each command must succeed before proceeding to the next:

```bash
# Fresh clone
git clone https://github.com/fraware/Socratic-Trident.git
cd Socratic-Trident

# Gate 1: Install dependencies
pnpm install

# Gate 2: Build all packages
pnpm build

# Gate 3: Run all tests
pnpm test

# Gate 4: Run smoke E2E test
pnpm smoke-e2e
```

**Pass Criteria:**

- All four commands complete successfully
- Exit code: 0 for each command
- No errors or warnings that block release

**Fail Criteria:**

- Any command fails (non-zero exit code)
- Build errors or missing artifacts
- Test failures (especially conformance tests)
- Smoke E2E test failures

### Automated Verification

Use the release verification script for automated checking:

**Command:**

```bash
./scripts/release/verify_rc.sh
```

**What it does:**

1. Runs `pnpm install` (fails fast on error)
2. Runs `pnpm build` (fails fast on error)
3. Runs `pnpm test` (fails fast on error)
4. Runs `pnpm smoke-e2e` (fails fast on error)

**Pass Criteria:**

- All steps complete successfully
- Exit code: 0

**Fail Criteria:**

- Any step fails
- Exit code: non-zero (indicates which step failed)

### Release Candidate Validation

Before creating a release tag, ensure:

1. ✅ All steps above pass on a clean clone
2. ✅ Release notes for the tag (for example the GitHub Release) are accurate and complete
3. ✅ No "January 2025" date references (should be "January 2026")
4. ✅ All documentation is up to date
5. ✅ CI pipeline passes (if applicable)

**Tag Creation:**
Use your standard release process for tag creation after all gates pass.

---

## Additional Resources

- **Architecture**: See root `README.md` for system architecture
- **API Documentation**: `apps/api/README.md`
- **Ledger Documentation**: `apps/ledger/README.md`
- **UI Documentation**: `apps/ui/README.md`
- **Database Setup**: `docs/DATABASE_SETUP.md`
- **Deployment**: `docs/DEPLOY_UI.md`, `docs/DEPLOY_PILOT.md`
- **Stage Smoke Test**: `docs/STAGE_SMOKE.md`
- **Failure drills**: `docs/TESTING.md` (failure and resilience section)
- **Security**: `docs/SECURITY.md`

---

**Last Updated**: 2026-01-27  
**CI Verification**: All commands verified in `.github/workflows/ci.yml` or tested manually
