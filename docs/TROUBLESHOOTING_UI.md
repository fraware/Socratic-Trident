# UI Troubleshooting Guide

**Related:** [Runbook](RUNBOOK.md), [Local development](LOCAL_DEVELOPMENT.md), [Testing](TESTING.md), [Documentation index](README.md).

## Dev server 502 / `SERVICE_UNAVAILABLE` / `API_PROXY_ERROR`

### Problem

The UI shows a JSON error mentioning `http://localhost:4000`, `ECONNREFUSED`, or “nothing listening on port 4000”.

### Cause

The Vite dev server is proxying `/v1` to the real API, but nothing is listening on **127.0.0.1:4000** (and MSW mock mode is off).

### Fix

1. **Stop and restart** `pnpm --filter @trident/ui dev`. The default dev script probes port 4000 on startup: if it is closed, it turns on **MSW** so the UI works without the API.
2. Or run **`pnpm dev:ui-mock`** from the repo root (always mock).
3. Or start the API on :4000, then restart the UI. If you explicitly set `VITE_TRIDENT_MOCK_API=false`, use **`pnpm --filter @trident/ui dev:live`** so the proxy stays on.

## Network Error: "Connection failed - Failed to fetch"

### Problem

When launching a query in the UI, you see:

```
NETWORK_ERROR
0
Connection failed
Failed to fetch
```

### Root Cause

The UI is trying to connect to the API server at `http://localhost:4000`, but the API server is not running.

### Solution

#### Option 1: Start the API Server (Recommended for Full Stack Testing)

**Step 1: Start PostgreSQL Database**

```bash
# Start PostgreSQL via Docker Compose
docker-compose up postgres -d
```

**Step 2: Run Database Migrations**

**Windows Users (Recommended):**
Due to Windows/Docker Desktop networking limitations, use the Docker-based migration script:

```bash
bash scripts/migrate-docker.sh
```

This runs migrations inside a Docker container, bypassing Windows host networking issues.

**Linux/Mac Users:**

```bash
# Set database URL (host port 5433 for root docker-compose postgres)
export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident"

# Run migrations
pnpm db:migrate
```

**Note**: If you get authentication errors on Windows, always use `bash scripts/migrate-docker.sh` instead of `pnpm db:migrate`.

**Step 3: Start the API Server**

**Windows Users:**

```bash
# Set DATABASE_URL (required for API to connect)
# Note: Uses port 5433 to avoid conflict with local PostgreSQL on 5432
export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident?connect_timeout=10"

# Start API
pnpm --filter @trident/api dev
```

**Linux/Mac Users:**

```bash
# Set DATABASE_URL (if not already set) — host port 5433 for root docker-compose
export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident"

# Start API
pnpm --filter @trident/api dev
```

The API should start on `http://localhost:4000`. You should see:

```
API listening on http://localhost:4000
```

**Step 4: (Optional) Start the Ledger Service**

```bash
# In another separate terminal
pnpm --filter @trident/ledger dev
```

The Ledger should start on `http://localhost:4001`.

**Step 5: Verify API is Running**

```bash
# Test the health endpoint
curl http://localhost:4000/health

# Should return:
# {"status":"ok","timestamp":"..."}
```

**Step 6: Refresh the UI**
Refresh your browser. The UI should now be able to connect to the API.

#### Option 2: Use Mock API Mode (For UI Development Only)

If you only want to test the UI without running the backend:

```bash
# Start UI with mock API enabled
VITE_TRIDENT_MOCK_API=true pnpm --filter @trident/ui dev
```

This uses MSW (Mock Service Worker) to intercept API requests and return mock responses. No backend services are needed.

### Verification Checklist

- [ ] PostgreSQL is running (`docker-compose ps` or `pg_isready`)
- [ ] Database migrations have been run (`pnpm db:migrate`)
- [ ] API server is running (`curl http://localhost:4000/health`)
- [ ] API server logs show "API listening on http://localhost:4000"
- [ ] UI is running on `http://localhost:8080` (or configured port)
- [ ] Browser console shows no CORS errors

### Common Issues

#### Issue: "Cannot connect to database" or "Authentication failed"

**Windows Users**: This is a known Windows/Docker Desktop networking limitation. Use Docker-based scripts:

```bash
# For migrations
bash scripts/migrate-docker.sh

# For seeding (if needed)
bash scripts/db-seed-windows.sh
```

**Linux/Mac Users**: Ensure PostgreSQL is running and `DATABASE_URL` matches the port you mapped (5433 for root `docker-compose.yml`, or your native Postgres port if not using compose). See [DATABASE_SETUP.md](DATABASE_SETUP.md).

```bash
export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident"
```

**If authentication still fails**, try resetting the database volume:

```bash
# WARNING: This deletes all data
docker-compose down -v
docker-compose up postgres -d
bash scripts/wait-for-db.sh
bash scripts/migrate-docker.sh
```

#### Issue: "Port 4000 already in use"

**Solution**: Either stop the process using port 4000, or change the API port:

```bash
PORT=4001 pnpm --filter @trident/api dev
```

Then update UI config: `VITE_TRIDENT_API_BASE_URL=http://localhost:4001`

#### Issue: CORS errors in browser console

**Solution**: In development mode, CORS should allow `http://localhost:8080` automatically. If you're using a different port, add it to `ALLOWED_ORIGINS`:

```bash
ALLOWED_ORIGINS=http://localhost:8080,http://localhost:3000 pnpm --filter @trident/api dev
```

#### Issue: API starts but immediately crashes

**Solution**: Check the API logs for error messages. Common causes:

- Missing `DATABASE_URL` environment variable
- Database connection failed
- Missing required environment variables

#### Issue: HTTP 500 "Failed to create session" — `sessions.bundles_by_hash` does not exist

**Root cause:** The Prisma schema in the repo is ahead of the database you are actually using. Migrations must be applied **for each** `DATABASE_URL` (e.g. Docker Postgres on `:5433`, a dev container on `:55432`, Railway/Neon in production).

**Fix:** From the repo root, with the same `DATABASE_URL` the API uses:

```bash
pnpm db:migrate:deploy
```

On Windows PowerShell:

```powershell
$env:DATABASE_URL="postgresql://USER:PASS@127.0.0.1:PORT/trident"
pnpm db:migrate:deploy
```

If you use `.env.development.local` for local overrides, set `DATABASE_URL` to that value before running the command. **Railway / Vercel:** run `pnpm db:migrate:deploy` in CI or a one-off release step against your production `DATABASE_URL` whenever new migrations land.

### Quick Start Script

For convenience, you can start all services at once:

```bash
# Terminal 1: Database + API + Ledger
docker-compose up postgres -d
pnpm db:migrate
pnpm --filter @trident/api dev &
pnpm --filter @trident/ledger dev &

# Terminal 2: UI
pnpm --filter @trident/ui dev
```

### Environment Variables Reference

**API Service** (`apps/api`):

- `DATABASE_URL` (required): PostgreSQL connection string
- `PORT` (default: `4000`): API server port
- `ALLOWED_ORIGINS`: CORS allowed origins (auto-configured in dev)
- `TRIDENT_LEDGER_BASE_URL` (default: `http://localhost:4001`): Ledger service URL

**UI Service** (`apps/ui`):

- `VITE_TRIDENT_API_BASE_URL` (default: `http://localhost:4000`): API base URL
- `VITE_TRIDENT_LEDGER_BASE_URL` (default: `http://localhost:4001`): Ledger base URL
- `VITE_TRIDENT_MOCK_API` (default: `false`): Enable mock API mode

### Additional Resources

- Full development setup: [docs/RUNBOOK.md](RUNBOOK.md#local-development)
- API documentation: [apps/api/README.md](../apps/api/README.md)
- UI documentation: [apps/ui/README.md](../apps/ui/README.md)
