#!/bin/bash
# Windows-friendly wrapper for database seeding
# Uses Docker to bypass Windows/Docker Desktop networking issues

set -euo pipefail

echo "Seeding database via Docker (Windows workaround)..."
echo ""

# Ensure postgres is running
if ! docker-compose ps postgres | grep -q "Up"; then
  echo "Starting PostgreSQL container..."
  docker-compose up postgres -d
  echo "Waiting for database to be ready..."
  sleep 5
fi

# Run seed using a temporary container
echo "Running seed script..."
docker-compose run --rm \
  -e DATABASE_URL="postgresql://trident:trident_dev@postgres:5432/trident" \
  migrate \
  sh -c "apk add --no-cache openssl && npm install -g pnpm@9.15.4 && pnpm install --frozen-lockfile --filter='@trident/db' --filter='!@trident/ui' --filter='!@trident/api' --filter='!@trident/web' && cd packages/db && npx --yes prisma generate --schema=./prisma/schema.prisma && npx --yes tsx prisma/seed.ts"

echo ""
echo "✓ Database seeded successfully!"
