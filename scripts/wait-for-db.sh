#!/bin/bash
# Wait for PostgreSQL to be ready and verify credentials

set -euo pipefail

CONTAINER_NAME="${POSTGRES_CONTAINER:-socratic-trident-postgres}"
DB_USER="${DB_USER:-trident}"
DB_PASSWORD="${DB_PASSWORD:-trident_dev}"
DB_NAME="${DB_NAME:-trident}"
MAX_WAIT="${MAX_WAIT:-30}"

echo "Waiting for PostgreSQL to be ready..."

# First, wait for pg_isready
for i in $(seq 1 $MAX_WAIT); do
  if docker exec "$CONTAINER_NAME" pg_isready -U "$DB_USER" >/dev/null 2>&1; then
    break
  fi
  if [ $i -eq $MAX_WAIT ]; then
    echo "✗ ERROR: PostgreSQL did not become ready within ${MAX_WAIT} seconds"
    echo "Container logs:"
    docker logs "$CONTAINER_NAME" --tail 20
    exit 1
  fi
  sleep 1
done

# Then, verify we can actually connect with credentials (from inside container)
echo "Verifying database connection from inside container..."
for i in $(seq 1 $MAX_WAIT); do
  # Use PGPASSWORD environment variable for non-interactive authentication
  if docker exec -e PGPASSWORD="$DB_PASSWORD" "$CONTAINER_NAME" psql -U "$DB_USER" -d "$DB_NAME" -c "SELECT 1;" >/dev/null 2>&1; then
    break
  fi
  if [ $i -eq $MAX_WAIT ]; then
    echo "✗ ERROR: Could not connect to database with credentials within ${MAX_WAIT} seconds"
    echo "Attempting to diagnose..."
    docker exec "$CONTAINER_NAME" psql -U postgres -c "\du" 2>&1 || echo "Could not connect as postgres user"
    echo "Container logs:"
    docker logs "$CONTAINER_NAME" --tail 30
    exit 1
  fi
  sleep 1
done

# Add a small delay to ensure PostgreSQL is fully ready for external connections
echo "Waiting for PostgreSQL to be ready for external connections..."
sleep 2

# Finally, verify we can connect from host (this is what Prisma will do)
echo "Verifying database connection from host..."
# Check if psql is available on host, if not skip this test
if command -v psql >/dev/null 2>&1; then
  for i in $(seq 1 $MAX_WAIT); do
    if PGPASSWORD="$DB_PASSWORD" psql -h localhost -p 5432 -U "$DB_USER" -d "$DB_NAME" -c "SELECT 1;" >/dev/null 2>&1; then
      echo "✓ PostgreSQL is ready and accepting connections from host!"
      exit 0
    fi
    if [ $i -eq $MAX_WAIT ]; then
      echo "⚠ WARNING: Could not connect from host after ${MAX_WAIT} attempts"
      echo "Container connection works, but host connection failed."
      echo ""
      echo "Diagnostics:"
      echo "  - Testing connection with: PGPASSWORD='$DB_PASSWORD' psql -h localhost -p 5432 -U '$DB_USER' -d '$DB_NAME'"
      echo "  - Container status:"
      docker ps --filter "name=$CONTAINER_NAME" --format "table {{.Names}}\t{{.Status}}" 2>/dev/null || echo "    (docker ps failed)"
      echo "  - Container logs (last 10 lines):"
      docker logs "$CONTAINER_NAME" --tail 10 2>/dev/null || echo "    (docker logs failed)"
      echo ""
      echo "This might be a pg_hba.conf configuration issue or firewall problem."
      echo ""
      echo "Troubleshooting steps:"
      echo "  1. Run diagnostics: bash scripts/diagnose-postgres.sh"
      echo "  2. Check if POSTGRES_HOST_AUTH_METHOD is set in docker-compose.yml"
      echo "  3. Verify container was recreated after adding POSTGRES_HOST_AUTH_METHOD"
      echo "  4. On Windows: Try using 127.0.0.1 instead of localhost:"
      echo "     export DATABASE_URL=\"postgresql://trident:trident_dev@127.0.0.1:5432/trident\""
      echo ""
      echo "Proceeding anyway - Prisma will attempt connection..."
      exit 0  # Don't fail, let Prisma try
    fi
    sleep 1
  done
else
  echo "⚠ psql not found on host - skipping host connection test"
  echo "✓ PostgreSQL is ready (container connection verified)"
  echo "Note: If Prisma fails to connect, try:"
  echo "  1. Wait a few more seconds: sleep 5"
  echo "  2. Check if port 5432 is accessible: netstat -an | grep 5432"
  echo "  3. Try connecting manually: PGPASSWORD='$DB_PASSWORD' psql -h localhost -p 5432 -U '$DB_USER' -d '$DB_NAME'"
fi
