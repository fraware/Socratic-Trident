# Development Guide

**⚠️ DEPRECATED: This document has been consolidated into [docs/RUNBOOK.md](RUNBOOK.md).**

**Please use [docs/RUNBOOK.md](RUNBOOK.md) for all operational workflows.**

This document is kept for historical reference only. All commands and workflows have been moved to the canonical runbook.

---

## Historical Content (Deprecated)

This document describes the "one true way" to run the Socratic Trident monorepo locally for development.

## Prerequisites

- **Node.js**: 20+ (64-bit recommended)
- **pnpm**: 9.15.4+ (enforced via `packageManager` field)
- **PostgreSQL**: 16+ (or use Docker Compose)
- **Playwright browsers**: For UI E2E tests (installed automatically)

## Quick Start

```bash
# 1. Clone and install
git clone <repo-url>
cd Socratic-Trident
pnpm install

# 2. Build all packages
pnpm build

# 3. Set up database (if using Docker Compose)
docker-compose up postgres -d
pnpm db:migrate

# 4. Start all services in separate terminals
pnpm --filter @trident/ledger dev  # Terminal 1: http://localhost:4001
pnpm --filter @trident/api dev     # Terminal 2: http://localhost:4000
pnpm --filter @trident/ui dev      # Terminal 3: http://localhost:8080
```

## Monorepo Commands

### Build All Packages

```bash
# Build all packages (respects dependencies)
pnpm build

# Equivalent to:
pnpm -r build
```

### Lint All Packages

```bash
# Lint all packages
pnpm lint

# Equivalent to:
pnpm -r lint
```

### Type Check All Packages

```bash
# Type check all packages
pnpm typecheck

# Equivalent to:
pnpm -r typecheck
```

### Test All Packages

```bash
# Run all tests
pnpm test

# Equivalent to:
pnpm -r test
```

### Run UI E2E Tests

```bash
# Install Playwright browsers (first time only)
pnpm --filter @trident/ui test:e2e:install

# Run E2E tests (mock mode, CI-safe)
pnpm test:e2e

# Or specifically:
pnpm --filter @trident/ui test:e2e
```

## Running Services Locally

### Terminal 1: Ledger Service

```bash
pnpm --filter @trident/ledger dev
```

- **Port**: `4001` (configurable via `PORT` or `LEDGER_PORT`)
- **URL**: `http://localhost:4001`
- **Health**: `http://localhost:4001/health`

### Terminal 2: API Service

```bash
# Ensure database is running
docker-compose up postgres -d

# Run migrations (first time or after schema changes)
pnpm db:migrate

# Start API
pnpm --filter @trident/api dev
```

- **Port**: `4000` (configurable via `PORT`)
- **URL**: `http://localhost:4000`
- **Health**: `http://localhost:4000/health`
- **Database**: PostgreSQL (default: `postgresql://trident:trident_dev@localhost:5432/trident`)

### Terminal 3: UI Application

```bash
pnpm --filter @trident/ui dev
```

- **Port**: `8080` (configurable via `PORT`)
- **URL**: `http://localhost:8080`
- **Connects to**:
  - API: `http://localhost:4000` (via `VITE_TRIDENT_API_BASE_URL`)
  - Ledger: `http://localhost:4001` (via `VITE_TRIDENT_LEDGER_BASE_URL`)

## Environment Variables

### Backend Services (API, Ledger)

**API Service** (`apps/api`):
- `PORT` - API server port (default: `4000`)
- `DATABASE_URL` - PostgreSQL connection string
- `TRIDENT_API_BASE_URL` - Public API URL (default: `http://localhost:4000`)
- `TRIDENT_LEDGER_BASE_URL` - Ledger service URL (default: `http://localhost:4001`)
- `ALLOWED_ORIGINS` - CORS allowed origins (comma-separated)
- `USE_DEBATE_ENGINE` - Enable debate engine mode (`true`/`false`)
- `USE_REAL_MODELS` - Use real LLM providers (`true`/`false`)
- `OPENAI_API_KEY` - OpenAI API key (if using real models)
- `ANTHROPIC_API_KEY` - Anthropic API key (if using real models)
- `TAVILY_API_KEY` - Tavily Search API key (for evidence retrieval)

**Ledger Service** (`apps/ledger`):
- `PORT` or `LEDGER_PORT` - Ledger server port (default: `4001`)
- `LEDGER_LOG_PATH` - Path to log file (default: `data/log.jsonl`)
- `LEDGER_PUBKEY_ED25519` - Ledger public key (required in production)
- `LEDGER_SECRETKEY_ED25519` - Ledger secret key (required in production)
- `ALLOWED_ORIGINS` - CORS allowed origins (comma-separated)

### Frontend (UI)

**UI Application** (`apps/ui`):
- `PORT` - Development server port (default: `8080`)
- `VITE_TRIDENT_API_BASE_URL` - API base URL (default: `http://localhost:4000`)
- `VITE_TRIDENT_LEDGER_BASE_URL` - Ledger base URL (default: `http://localhost:4001`)
- `VITE_TRIDENT_AUTH_TOKEN` - Bearer token for authenticated requests (optional)
- `VITE_TRIDENT_MOCK_API` - Enable mock API mode (`true`/`false`, default: `false`)
- `VITE_ENABLE_FULL_VERIFIER` - Enable full receipt verification (`true`/`false`)
- `VITE_VERIFIER_PUBLIC_KEY` - Ed25519 public key for verifier (optional)
- `VITE_ENABLE_DEBUG_PANEL` - Show debug panel (`true`/`false`, default: `true` in dev)
- `VITE_ENABLE_LOCAL_CACHE` - Enable result caching (`true`/`false`, default: `true`)

## Development Workflows

### Full Stack Development

1. **Start database**:
   ```bash
   docker-compose up postgres -d
   pnpm db:migrate
   ```

2. **Start backend services** (in separate terminals):
   ```bash
   # Terminal 1: Ledger
   pnpm --filter @trident/ledger dev
   
   # Terminal 2: API
   pnpm --filter @trident/api dev
   ```

3. **Start UI** (in separate terminal):
   ```bash
   # Terminal 3: UI
   pnpm --filter @trident/ui dev
   ```

4. **Access**:
   - UI: `http://localhost:8080`
   - API: `http://localhost:4000`
   - Ledger: `http://localhost:4001`

### UI Development (Mock Mode)

For UI development without backend:

```bash
# Start UI with mock API enabled
VITE_TRIDENT_MOCK_API=true pnpm --filter @trident/ui dev
```

Mock mode uses MSW (Mock Service Worker) to intercept API requests and return deterministic, schema-valid responses.

### Testing Workflows

**Run all tests**:
```bash
pnpm test
```

**Run UI E2E tests** (mock mode):
```bash
pnpm --filter @trident/ui test:e2e
```

**Run UI E2E tests** (real API):
```bash
# Requires backend services running
E2E_REAL_API=true \
  VITE_TRIDENT_API_BASE_URL=http://localhost:4000 \
  pnpm --filter @trident/ui test:e2e
```

**Run specific package tests**:
```bash
pnpm --filter @trident/api test
pnpm --filter @trident/ledger test
pnpm --filter @trident/ui test
```

### Type Checking

**Check all packages**:
```bash
pnpm typecheck
```

**Check specific package**:
```bash
pnpm --filter @trident/ui typecheck
pnpm --filter @trident/api typecheck
```

### Linting

**Lint all packages**:
```bash
pnpm lint
```

**Lint specific package**:
```bash
pnpm --filter @trident/ui lint
```

## Monorepo Structure

```
Socratic-Trident/
├── apps/
│   ├── api/          # API orchestrator service
│   ├── ledger/       # Transparency log service
│   ├── ui/           # Frontend (Vite + React) - Canonical UI
│   └── web/          # Next.js shell (deprecated for v0)
├── packages/
│   ├── canonical/    # Cryptographic primitives
│   ├── db/           # Database layer (Prisma)
│   ├── debate-engine/# Debate orchestration
│   ├── evidence-pack/# Evidence management
│   ├── judge/        # Scoring system
│   ├── model-providers/# LLM provider abstraction
│   ├── schemas/      # JSON schemas
│   ├── spec/         # Specifications and contracts
│   └── verifier/     # Verification library + CLI
├── pnpm-workspace.yaml
├── turbo.json
└── package.json
```

## Turborepo Task Dependencies

The monorepo uses Turborepo to manage task dependencies:

- **`build`**: Depends on `^build` (builds dependencies first)
- **`typecheck`**: Depends on `^build` (type checks after dependencies are built)
- **`test`**: Depends on `^build` (tests after dependencies are built)
- **`test:e2e`**: Depends on `build` (E2E tests after UI is built)
- **`dev`**: No cache, persistent (development servers)

## CI/CD Compatibility

All commands work deterministically in CI:

- **No local files**: All builds use workspace dependencies
- **No implicit env**: All environment variables are explicit
- **Deterministic builds**: Lockfile (`pnpm-lock.yaml`) ensures reproducible builds
- **Cache-friendly**: Turborepo caches build outputs

## Troubleshooting

### Build Fails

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
```

### UI Not Connecting to Backend

1. Verify backend services are running:
   ```bash
   curl http://localhost:4000/health
   curl http://localhost:4001/health
   ```

2. Check UI environment variables:
   ```bash
   # In UI terminal
   echo $VITE_TRIDENT_API_BASE_URL
   echo $VITE_TRIDENT_LEDGER_BASE_URL
   ```

3. Check browser console for CORS errors

## Additional Resources

- **Root README**: `README.md` - Project overview and architecture
- **API README**: `apps/api/README.md` - API service documentation
- **Ledger README**: `apps/ledger/README.md` - Ledger service documentation
- **UI README**: `apps/ui/README.md` - UI application documentation
- **Database Setup**: `DATABASE_SETUP.md` - Detailed database configuration
- **ADR-001**: `docs/adr/ADR-001-ui-integration.md` - UI integration decisions
