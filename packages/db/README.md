# @trident/db

Database package for Socratic Trident using Prisma with PostgreSQL.

## Purpose

Describe how to configure and run the database layer locally and in deployments, without duplicating the repository-wide runbook and database matrix.

## Audience

Engineers working on persistence, migrations, and local/dev database wiring.

## Last reviewed

2026-03-29

## Related

- `DATABASE_SETUP.md` (Postgres URL/port matrix and local vs compose ports)
- `docs/RUNBOOK.md` (canonical operational workflows and DB commands)
- `packages/db/prisma/schema.prisma` (database schema source of truth)

## Setup

1. Set `DATABASE_URL` environment variable:

   Use the correct port for your workflow. See `DATABASE_SETUP.md` for the canonical matrix.

2. Generate Prisma client:

   ```bash
   pnpm db:generate
   ```

3. Run migrations:

   ```bash
   pnpm db:migrate
   ```

4. Seed database (optional):
   ```bash
   pnpm db:seed
   ```

## Development with Docker Compose

The `docker-compose.yml` at the repo root includes a Postgres service. To use it:

```bash
# Start Postgres
docker-compose up postgres -d

# Run migrations
DATABASE_URL="postgresql://trident:trident_dev@localhost:5432/trident" pnpm db:migrate

# Start API (will use DATABASE_URL from environment)
pnpm --filter=@trident/api dev
```

## Schema

- **sessions**: Stores session data including query, inquiry questions/answers, and status
- **artifacts**: Stores latest bundle and receipt for each session
- **revisions**: Optional table for tracking bundle revisions

## Usage

```typescript
import { createSession, getSession, updateSession } from "@trident/db/src/sessions.js";

// Create session
const session = await createSession({ user_query: "..." });

// Get session
const session = await getSession(sessionId);

// Update session
await updateSession(sessionId, { inquiry: { questions: [...] } });
```
