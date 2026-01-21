# Database Setup Guide

Socratic Trident uses PostgreSQL for persistent session storage, supporting 100+ user pilots.

## Quick Start

### Option 1: Docker Compose (Recommended)

```bash
# Start Postgres
docker-compose up postgres -d

# Run migrations
export DATABASE_URL="postgresql://trident:trident_dev@localhost:5432/trident"
pnpm db:migrate

# Start API (uses DATABASE_URL from environment)
pnpm --filter=@trident/api dev
```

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

```bash
# Generate Prisma client
pnpm db:generate

# Create new migration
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

## Troubleshooting

**Connection refused:**
- Ensure Postgres is running: `docker-compose ps`
- Check `DATABASE_URL` matches your setup
- Verify network connectivity

**Migration errors:**
- Reset database: `pnpm db:migrate:reset`
- Check Prisma schema: `packages/db/prisma/schema.prisma`

**Session not found after restart:**
- Verify database persistence (check docker volume)
- Check API is using database (not in-memory)
- Verify `DATABASE_URL` is set correctly
