# Local development setup

Day-to-day instructions for contributors running the monorepo on a workstation. For the full command reference (including evaluation Docker stacks), use the runbook.

**Canonical references:**

- [README.md](README.md) — Documentation index (all guides)
- [RUNBOOK.md](RUNBOOK.md) — Full operational workflows
- [DATABASE_SETUP.md](DATABASE_SETUP.md) — Postgres URL and port matrix
- [TESTING.md](TESTING.md) — Test matrix
- [GLOSSARY.md](GLOSSARY.md) — Domain terms

## Prerequisites

- **Node.js**: 20+ (64-bit recommended)
- **pnpm**: 9.15.4+ (enforced via `packageManager` field)
- **PostgreSQL**: 16+ (or use Docker Compose)
- **Docker**: For running PostgreSQL container (optional)

## Initial Setup

### 1. Install Dependencies

```bash
pnpm install
```

This installs all dependencies and sets up workspace symlinks automatically (with `node-linker=hoisted`).

### 2. Build All Packages

**Important**: You must build all packages before running any services.

#### Option A: Standard Build (Linux/Mac)

```bash
pnpm build
```

#### Option B: Windows Build (Handles NODIST_PREFIX)

On Windows, if you encounter `NODIST_PREFIX` warnings causing exit code 40:

```bash
# Use the Windows-friendly build script
bash scripts/build-windows.sh
```

Or build packages individually:

```bash
# Build in dependency order
pnpm --filter @trident/canonical build
pnpm --filter @trident/common build
pnpm --filter @trident/prompts build
pnpm --filter @trident/debate-engine build
# ... continue with other packages
```

**Why**: Some packages (like `@trident/prompts`) export compiled JavaScript from `dist/`, which other packages import at runtime. The build must complete successfully for services to start.

### 3. Database Setup

#### Option A: Docker Compose (Recommended)

```bash
# Start PostgreSQL container
docker-compose up postgres -d

# Wait for database to be ready
bash scripts/wait-for-db.sh

# Run migrations
# Windows: Use Docker-based script (bypasses networking issues)
bash scripts/migrate-docker.sh

# Linux/Mac: root docker-compose publishes Postgres on host port 5433
# export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident"
# pnpm db:migrate

# (Optional) Seed database
# Windows: Use Docker-based script
bash scripts/db-seed-windows.sh

# Linux/Mac: same DATABASE_URL as migrations
# export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident"
# pnpm db:seed
```

**Note**: If you get authentication errors, the database volume may have been initialized with different credentials. Reset it:

```bash
docker-compose down -v  # Removes volumes (WARNING: deletes all data)
docker-compose up postgres -d
bash scripts/wait-for-db.sh
```

#### Option B: Local PostgreSQL

1. Install PostgreSQL 16+
2. Create database and user:
   ```sql
   CREATE DATABASE trident;
   CREATE USER trident WITH PASSWORD 'trident_dev';
   GRANT ALL PRIVILEGES ON DATABASE trident TO trident;
   ```
3. Set environment variable and run migrations:
   ```bash
   export DATABASE_URL="postgresql://trident:trident_dev@localhost:5432/trident"
   pnpm db:migrate
   ```

### 4. Start Services

Run each service in a separate terminal:

```bash
# Terminal 1: Ledger Service
pnpm --filter=@trident/ledger dev

# Terminal 2: API Service (5433 when using root docker-compose.yml Postgres)
export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident"
pnpm --filter=@trident/api dev

# Terminal 3: UI Service
pnpm --filter=@trident/ui dev
```

**UI without API or Postgres:** `pnpm --filter @trident/ui dev` (and the repo `turbo dev` UI task) **probes port 4000** first. If nothing is listening, it enables **MSW** automatically so you avoid `SERVICE_UNAVAILABLE` / `API_PROXY_ERROR`. To force mock always: `pnpm dev:ui-mock`. To force the Vite proxy even when the API is down: `pnpm --filter @trident/ui dev:live` or set `VITE_TRIDENT_MOCK_API=false` in `apps/ui/.env.development.local`.

### 5. Model Mode Defaults

By default, the API now uses real model providers (`USE_REAL_MODELS=true`) unless explicitly set to `false`.

```bash
# Default behavior (real models): set provider/model and API keys
export USE_DEBATE_ENGINE=true
export USE_REAL_MODELS=true
export MODEL_PROVIDER=openai
export MODEL_NAME=gpt-5
export OPENAI_API_KEY=sk-...

# Optional: force stub mode for local/offline testing
export USE_REAL_MODELS=false
```

## Common Issues

## Capability 2 (Evidence Diagnostics) Notes

- `claim_evidence_diagnostics` is generated deterministically in the judge layer and attached in API bundle assembly.
- UI fail-closed behavior is gated by `display.expected_claim_evidence_diagnostics`:
  - when `true`, malformed or missing diagnostics block the results module.
- Fast local verification commands:
  - `pnpm --filter @trident/judge test -- test/evidence-diagnostics.test.ts test/judge.test.ts`
  - `pnpm --filter @trident/api test -- test/api.test.ts`
  - `pnpm --filter @trident/ui test -- src/lib/validation.claim-evidence-diagnostics.test.ts src/lib/debateResultsViewModel.test.ts`

## Capability 3 (Scenario Simulator) Notes

- `simulation_model` is produced deterministically in debate-engine and propagated through API bundle normalization.
- UI fail-closed behavior is gated by `display.expected_scenario_simulator`:
  - when `true`, malformed or missing `simulation_model` blocks results rendering.
- Fast local verification commands:
  - `pnpm --filter @trident/debate-engine test -- test/simulation-model.test.ts test/multi-round.test.ts`
  - `pnpm --filter @trident/api test -- test/api.test.ts`
  - `pnpm --filter @trident/ui test -- src/lib/validation.scenario-simulator.test.ts src/lib/debateResultsViewModel.test.ts src/components/debate/ScenarioSimulatorPanel.test.tsx`

### Issue: "Cannot find module '@trident/prompts/dist/index.js'"

**Cause**: Packages haven't been built yet.

**Solution**:

```bash
pnpm build
```

This compiles all TypeScript packages to their `dist/` directories.

### Issue: "Authentication failed against database server"

**Windows Users**: This is a known Windows/Docker Desktop networking limitation. Use Docker-based scripts instead:

```bash
# For migrations
bash scripts/migrate-docker.sh

# For seeding
bash scripts/db-seed-windows.sh
```

**Linux/Mac Users**: If authentication fails:

**Cause**: Database credentials don't match or database volume was initialized with different credentials.

**Solution**:

1. **Reset database volume** (most common fix):

   ```bash
   docker-compose down -v  # Removes volumes (WARNING: deletes all data)
   docker-compose up postgres -d
   bash scripts/wait-for-db.sh
   ```

2. **Verify PostgreSQL container is running**:

   ```bash
   docker ps --filter "name=postgres"
   ```

3. **Check container logs**:

   ```bash
   docker logs socratic-trident-postgres --tail 50
   ```

4. **Verify credentials match `docker-compose.yml`**:
   - User: `trident`
   - Password: `trident_dev`
   - Database: `trident`

5. **Wait for database to be ready**:

   ```bash
   bash scripts/wait-for-db.sh
   ```

6. **Run diagnostics**:

   ```bash
   bash scripts/diagnose-postgres.sh
   ```

7. **Fix authentication** (if needed):
   ```bash
   bash scripts/fix-postgres-auth.sh
   ```

### Issue: "Module not found" errors

**Cause**: Workspace packages aren't properly linked or built.

**Solution**:

1. Reinstall dependencies: `pnpm install`
2. Rebuild all packages:
   - **Windows**: `bash scripts/build-windows.sh` (handles NODIST_PREFIX)
   - **Linux/Mac**: `pnpm build`
3. Verify workspace symlinks exist: `ls -la node_modules/@trident/`
4. Verify specific package was built: `ls -la packages/prompts/dist/`

### Issue: Build fails with "NODIST_PREFIX" warning (exit code 40)

**Cause**: On Windows, if Nodist (a Node version manager) is in your PATH, its `node` shim runs first and exits with code 40 when `NODIST_PREFIX` is not set. Turbo may also spawn child processes that do not inherit your shell's environment, so an exported variable may not reach package build scripts.

**Solutions** (pick one):

1. **Build with .env (recommended on Windows)**: Put `NODIST_PREFIX` in the project root `.env` and run the build script that loads it and runs Turbo. Child processes will receive the variable.
   - In `.env` (use forward slashes; no quotes needed):
     ```
     NODIST_PREFIX=C:/Program Files (x86)/Nodist
     ```
   - Then run:
     ```bash
     pnpm run build:with-env
     ```
     Use the same Node to run this (e.g. ensure the real Node is first in PATH when you run `pnpm`, or run from PowerShell after fixing PATH).

2. **If you use Nodist**: Set the Nodist directory in the same shell that runs the build. In Git Bash use **forward slashes** so the value is not mangled:

   ```bash
   export NODIST_PREFIX="C:/Program Files (x86)/Nodist"
   pnpm build
   ```

   If build still fails, Turbo's children may not be getting the variable; use (1) or run from PowerShell:

   ```powershell
   $env:NODIST_PREFIX = "C:\Program Files (x86)\Nodist"
   pnpm build
   ```

3. **If you do not use Nodist**: Prefer the real Node binary so it is used instead of the Nodist shim (e.g. put Node from [nodejs.org](https://nodejs.org) or nvm-windows first in PATH, or uninstall Nodist). Example in Git Bash:

   ```bash
   export PATH="/c/Program Files/nodejs:$PATH"
   pnpm build
   ```

4. **Alternative**: Use the Windows build script (builds packages one-by-one; same Node/Nodist behavior applies):
   ```bash
   bash scripts/build-windows.sh
   ```
   If the Nodist shim still runs, the script will fail when it checks for build output. Use (1) or (2) first.

## Development Workflow

### Making Changes

1. **Edit source code** in any package
2. **Rebuild affected packages**: `pnpm build` (or use `pnpm --filter=<package> build` for specific package)
3. **Restart services** if needed (dev mode usually auto-reloads)

### Adding Dependencies

```bash
# Add to root (shared dependency)
pnpm add <package-name>

# Add to specific package
pnpm --filter=@trident/api add <package-name>
```

### Running Tests

```bash
# All tests
pnpm test

# Specific package
pnpm --filter=@trident/api test
```

### Type Checking

```bash
# All packages
pnpm typecheck

# Specific package
pnpm --filter=@trident/api typecheck
```

## Workspace Package Resolution

With `node-linker=hoisted` (configured in `.npmrc`):

- All dependencies are hoisted to root `node_modules`
- Workspace packages (`@trident/*`) are automatically symlinked to `node_modules/@trident/*`
- Standard Node.js module resolution works correctly
- No manual symlink management needed

## Hot Reload

- **API/Ledger**: Uses `tsx watch` for automatic TypeScript reloading
- **UI**: Uses Vite HMR (Hot Module Replacement) for instant updates

## Environment Variables

Create a `.env` file in the root directory (optional):

```bash
DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident"
NODE_ENV=development
```

Or export them in your shell:

```bash
export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident"
export NODE_ENV=development
```

## Related Documentation

- [docs/RUNBOOK.md](RUNBOOK.md) - Complete operational runbook
- [DATABASE_SETUP.md](DATABASE_SETUP.md) - Detailed database setup
- [docs/README.md](README.md) - Full documentation index
