#!/bin/bash
# Windows-friendly wrapper for database migrations
# Uses Docker to bypass Windows/Docker Desktop networking issues

set -euo pipefail

echo "Running database migrations via Docker (Windows workaround)..."
echo ""

# Ensure postgres is running
if ! docker-compose ps postgres | grep -q "Up"; then
  echo "Starting PostgreSQL container..."
  docker-compose up postgres -d
  echo "Waiting for database to be ready..."
  sleep 5
fi

# Run migrations using the migrate service
echo "Running migrations..."
docker-compose run --rm migrate

echo ""
echo "✓ Migrations completed successfully!"
