# Socratic Trident Runbook

**Single source of truth for all operational workflows.**

This runbook provides step-by-step instructions for all common tasks. Every command has been tested in CI or verified in production use.

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Local Development](#local-development)
3. [Running Services](#running-services)
4. [Testing](#testing)
5. [Export and Verification](#export-and-verification)
6. [Troubleshooting](#troubleshooting)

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
git clone <repo-url>
cd Socratic-Trident

# 2. Install dependencies
pnpm install

# 3. Build all packages
pnpm build

# 4. Set up database (Docker Compose - recommended)
docker-compose up postgres -d
export DATABASE_URL="postgresql://trident:trident_dev@localhost:5432/trident"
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
pnpm db:migrate

# Start API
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

### Environment Variables

**API Service** (`apps/api`):
- `PORT` - API server port (default: `4000`)
- `DATABASE_URL` - PostgreSQL connection string (required)
- `TRIDENT_API_BASE_URL` - Public API URL (default: `http://localhost:4000`)
- `TRIDENT_LEDGER_BASE_URL` - Ledger service URL (default: `http://localhost:4001`)
- `USE_DEBATE_ENGINE` - Enable debate engine mode (`true`/`false`, default: `false`)
- `USE_REAL_MODELS` - Use real LLM providers (`true`/`false`, default: `false`)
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
- UI: `8080` (configurable via `PORT`)

**Verification**: Ports are consistent across `docker-compose.yml`, `docker-compose.e2e.yml`, and all scripts.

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

```bash
# Validate schema compatibility
pnpm validate:schemas

# Run contract tests
pnpm --filter @trident/spec test
```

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
# Wait for services to be ready, then:
pnpm --filter @trident/ui test:e2e:real
# Cleanup:
docker-compose -f docker-compose.e2e.yml down
```

**Verification**: `pnpm e2e:real` uses `scripts/run-e2e-real.js`, which is tested manually and documented.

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

This section provides exact commands and pass/fail criteria for verifying a release candidate from a clean clone.

### Prerequisites

- Fresh clone of the repository
- Node.js 20+ installed
- pnpm 9.15.4+ installed
- Docker installed (for database and smoke tests)
- All prerequisites from [Prerequisites](#prerequisites) section

### Step 1: Fresh Clone and Install

**Command:**
```bash
git clone <repo-url>
cd Socratic-Trident
pnpm install
```

**Pass Criteria:**
- No errors during `pnpm install`
- All dependencies installed successfully
- Exit code: 0

**Fail Criteria:**
- Any error during installation
- Missing dependencies
- Exit code: non-zero

### Step 2: Build

**Command:**
```bash
pnpm build
```

**Pass Criteria:**
- All packages build successfully
- No TypeScript compilation errors
- All build artifacts created in `dist/` directories
- Exit code: 0

**Fail Criteria:**
- TypeScript compilation errors
- Build failures in any package
- Missing build artifacts
- Exit code: non-zero

### Step 3: Test

**Command:**
```bash
pnpm test
```

**Pass Criteria:**
- All unit tests pass
- All conformance tests pass
- All contract tests pass
- All integration tests pass (may skip if services not running)
- Exit code: 0

**Fail Criteria:**
- Any test failure
- Conformance test failures (blocks release)
- Contract test failures (blocks release)
- Exit code: non-zero

### Step 4: Smoke E2E Test

**Command:**
```bash
pnpm smoke-e2e
```

**Pass Criteria:**
- PostgreSQL starts successfully (or already running)
- Ledger service starts and responds to health checks
- API service starts and responds to health checks
- Session creation succeeds
- Inquiry questions generated successfully
- Inquiry answers submitted successfully
- Debate runs and returns bundle + receipt
- Receipt verification passes (`st-verify receipt` succeeds)
- All artifacts saved to output directory
- Exit code: 0

**Fail Criteria:**
- Service startup failures
- API call failures
- Missing bundle or receipt
- Receipt verification fails
- Exit code: non-zero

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
2. ✅ CHANGELOG.md is updated with release version
3. ✅ RELEASE_NOTES_v0.1.0.md is accurate and complete
4. ✅ No "January 2025" date references (should be "January 2026")
5. ✅ All documentation is up to date
6. ✅ CI pipeline passes (if applicable)

**Tag Creation:**
See [RELEASE_NOTES_v0.1.0.md](../RELEASE_NOTES_v0.1.0.md) for tag creation instructions.

---

## Additional Resources

- **Architecture**: See root `README.md` for system architecture
- **API Documentation**: `apps/api/README.md`
- **Ledger Documentation**: `apps/ledger/README.md`
- **UI Documentation**: `apps/ui/README.md`
- **Database Setup**: `DATABASE_SETUP.md`
- **Deployment**: `docs/DEPLOY_UI.md`
- **Security**: `docs/SECURITY.md`
- **Export Format**: `docs/EXPORT_FORMAT.md`

---

**Last Updated**: 2026-01-15  
**Maintained By**: Cursor Engineering Team  
**CI Verification**: All commands verified in `.github/workflows/ci.yml` or tested manually
