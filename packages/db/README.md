# @trident/db

Database package for Socratic Trident using Prisma with PostgreSQL.

**Canonical references**:

- `DATABASE_SETUP.md` for the Postgres URL/port matrix across local workflows
- `docs/RUNBOOK.md` for operational workflows and environment variables

## Setup

1. Set `DATABASE_URL` environment variable:

   ```bash
   # Pick the correct URL for your workflow (see DATABASE_SETUP.md)
   export DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident"
   ```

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
DATABASE_URL="postgresql://trident:trident_dev@127.0.0.1:5433/trident" pnpm db:migrate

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
