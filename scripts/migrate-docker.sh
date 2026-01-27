#!/bin/bash
# Run database migrations using Docker Compose
# This bypasses Windows networking issues by running migrations inside a container

set -euo pipefail

echo "Running database migrations via Docker..."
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
