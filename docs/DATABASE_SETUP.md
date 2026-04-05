# Database Setup Guide

Socratic Trident uses PostgreSQL for persistent session storage, suitable for local development, CI, and moderate multi-user evaluation deployments.

**See also:** [Documentation index](README.md), [Glossary](GLOSSARY.md) (evaluation stack).

Canonical references:

- [RUNBOOK.md](RUNBOOK.md) — operational workflows
- [LOCAL_DEVELOPMENT.md](LOCAL_DEVELOPMENT.md) — developer setup
- [TESTING.md](TESTING.md) — test workflows

## Which Postgres URL should I use?

The repo ships more than one local Postgres layout. **Pick the row that matches how you start the database.**

| How you run Postgres                                             | Host port (from your machine) | User      | Password       | Typical `DATABASE_URL` host |
| ---------------------------------------------------------------- | ----------------------------- | --------- | -------------- | --------------------------- |
| Root **`docker-compose.yml`** service `postgres`                 | **5433** (mapped `5433:5432`) | `trident` | `trident_dev`  | `127.0.0.1:5433`            |
| **`docker-compose.e2e.yml`** (Playwright real E2E stack)         | **5432**                      | `trident` | `trident_dev`  | `127.0.0.1:5432`            |
| **`pnpm verify:local`** / **`pnpm dev:up`** (PowerShell scripts) | **55432**                     | `trident` | `trident_prod` | `127.0.0.1:55432`           |
| Native Postgres you installed yourself                           | Often **5432**                | (yours)   | (yours)        | `localhost:5432`            |

Inside Docker networks (API container talking to the compose `postgres` service), the hostname is `postgres` and the port is **5432** (container port), for example `postgresql://trident:trident_dev@postgres:5432/trident`.

## Quick Start

### Option 1: Docker Compose (Recommended)

```bash
# 1. Build all packages first (required for local development)
pnpm build

# 2. Start Postgres
docker-compose up postgres -d

# 3. Wait for database to be ready
bash scripts/wait-for-db.sh

# 4. Run migrations
# Windows: Use Docker-based script (bypasses networking issues)
bash scripts/migrate-docker.sh

# Linux/Mac: after compose is up, migrations can use host port 5433:
# export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident"
# pnpm db:migrate

# 5. Start API (uses DATABASE_URL from environment)
export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident"
pnpm --filter @trident/api dev
```

**Note**: Always run `pnpm build` before starting services to ensure all workspace packages are compiled.

### Option 2: Local Postgres

1. Install PostgreSQL 16+
2. Create database:

   ```sql
   CREATE DATABASE trident;
   CREATE USER trident WITH PASSWORD 'trident_dev';
   GRANT ALL PRIVILEGES ON DATABASE trident TO trident;
   ```

3. Set environment variable:

   ```bash
   export DATABASE_URL="postgresql://trident:trident_dev@localhost:5432/trident"
   ```

4. Run migrations:

   ```bash
   pnpm db:migrate
   ```

5. (Optional) Seed database:
   ```bash
   pnpm db:seed
   ```

## Database Schema

### Sessions Table

- `id`: UUID primary key
- `query`: JSONB - User query and context
- `created_at`: Timestamp
- `inquiry_questions`: JSONB - Inquiry questions array
- `inquiry_answers`: JSONB - Inquiry answers array
- `status`: String - "active" | "completed" | "archived"

### Artifacts Table

- `id`: UUID primary key
- `session_id`: Foreign key to sessions
- `latest_bundle`: JSONB - Latest bundle (rb.v1)
- `latest_receipt`: JSONB - Latest receipt (receipt.v1)
- `latest_bundle_hash`: String - SHA-256 hash
- `created_at`: Timestamp
- `updated_at`: Timestamp

### Revisions Table (Optional)

- `id`: UUID primary key
- `session_id`: Foreign key to sessions
- `parent_bundle_hash`: String - Parent bundle hash
- `child_bundle_hash`: String - Child bundle hash
- `json_patch`: JSONB - RFC 6902 JSON Patch
- `created_at`: Timestamp

## Development Commands

### Windows Users

Due to Windows/Docker Desktop networking limitations, direct database connections from the host often fail. Use Docker-based scripts for operations that require database access:

```bash
# Run migrations (Windows)
# Installs dependencies, generates Prisma client, and applies migrations
bash scripts/migrate-docker.sh

# Seed database (Windows)
# Installs dependencies, generates Prisma client, and runs seed script
bash scripts/db-seed-windows.sh

# Prisma Studio works from host (connects via HTTP, no database connection needed)
pnpm db:studio

# Generate Prisma client (works from host, no database connection needed)
pnpm db:generate
```

**Note**: The Docker-based scripts automatically handle dependency installation and Prisma client generation, so you don't need to run `pnpm install` or `pnpm db:generate` separately when using them.

### Linux/Mac Users

```bash
# Generate Prisma client
pnpm db:generate

# Create new migration (host port 5433 when using root docker-compose postgres)
export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident"
pnpm db:migrate

# Deploy migrations (production)
pnpm db:migrate:deploy

# Reset database (dev only)
pnpm db:migrate:reset

# Seed database
pnpm db:seed

# Open Prisma Studio (database GUI)
pnpm db:studio
```

## Docker Compose

The `docker-compose.yml` includes:

- **postgres**: PostgreSQL 16 database
- **api**: API server (runs migrations on startup)
- **ledger**: Ledger service
- **web**: Web UI (optional)

Start all services:

```bash
docker-compose up
```

Start only Postgres:

```bash
docker-compose up postgres -d
```

## Environment Variables

Required:

- `DATABASE_URL`: PostgreSQL connection string

Example:

```bash
DATABASE_URL="postgresql://user:password@host:5432/database"
```

For docker-compose:

```bash
DATABASE_URL="postgresql://trident:trident_dev@postgres:5432/trident"
```

## Migration Strategy

Migrations are automatically applied when:

1. Using `docker-compose up api` (runs `db:migrate:deploy`)
2. Starting API with `DATABASE_URL` set

For manual migration:

```bash
pnpm db:migrate:deploy
```

## Windows-Specific Notes

**Important**: On Windows with Docker Desktop, direct connections from the host to PostgreSQL containers often fail due to networking limitations. Use Docker-based scripts instead:

- **Migrations**: `bash scripts/migrate-docker.sh` (or `docker-compose run --rm migrate`)
- **Seeding**: `bash scripts/db-seed-windows.sh`
- **Prisma Studio**: Works from host (`pnpm db:studio`) - connects via HTTP

These scripts run Prisma commands inside Docker containers that connect via the Docker network (`postgres:5432`), bypassing Windows host networking issues.

## Troubleshooting

**Connection refused or Authentication failed:**

**Windows Users**: If `pnpm db:migrate` fails with authentication errors, use the Docker-based migration script:

```bash
bash scripts/migrate-docker.sh
```

**Linux/Mac Users**: If direct connections fail, confirm you are using the correct **host port** for the container you started (5433 for root `docker-compose.yml`, 5432 for `docker-compose.e2e.yml`, 55432 for `verify:local` / `dev:up`).

**Diagnostics**: Run `bash scripts/diagnose-postgres.sh` to check PostgreSQL configuration and connection status.

**If password authentication fails from host** (even with `POSTGRES_HOST_AUTH_METHOD` set):

```bash
# Reset the user password explicitly
bash scripts/fix-postgres-auth.sh
```

This script resets the PostgreSQL user password and verifies the connection works.

1. **Reset database volume** (most common fix if credentials don't match):

   ```bash
   docker-compose down -v  # Removes volumes (WARNING: deletes all data)
   docker-compose up postgres -d  # Recreates with correct credentials
   bash scripts/wait-for-db.sh  # Wait for database to be ready
   ```

2. **Verify container is running**:

   ```bash
   docker ps --filter "name=postgres"
   ```

3. **Check database readiness**:

   ```bash
   docker exec socratic-trident-postgres pg_isready -U trident
   ```

4. **Check container logs**:

   ```bash
   docker logs socratic-trident-postgres --tail 50
   ```

5. **Verify credentials match `docker-compose.yml`**:
   - User: `trident`
   - Password: `trident_dev`
   - Database: `trident`

6. **Check `DATABASE_URL` matches your setup** (see [Which Postgres URL should I use?](#which-postgres-url-should-i-use)):
   - Root compose from the host: `postgresql://trident:trident_dev@127.0.0.1:5433/trident`
   - API container to compose Postgres: `postgresql://trident:trident_dev@postgres:5432/trident`

**Migration errors:**

- Reset database: `pnpm db:migrate:reset`
- Check Prisma schema: `packages/db/prisma/schema.prisma`

**Session not found after restart:**

- Verify database persistence (check docker volume)
- Check API is using database (not in-memory)
- Verify `DATABASE_URL` is set correctly
