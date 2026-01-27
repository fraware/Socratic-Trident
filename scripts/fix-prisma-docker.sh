#!/usr/bin/env bash
# Fix Prisma Docker Container Issues
# This script helps diagnose and fix Prisma issues in the Docker container

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
COMPOSE_DIR="$REPO_ROOT/infra/compose"

echo "=== Prisma Docker Fix Script ==="
echo ""

# Step 1: Verify schema has binaryTargets
echo "Step 1: Checking Prisma schema configuration..."
SCHEMA_FILE="$REPO_ROOT/packages/db/prisma/schema.prisma"
if grep -q "binaryTargets.*linux-musl" "$SCHEMA_FILE"; then
  echo "✓ Schema has linux-musl binaryTargets configured"
  grep "binaryTargets" "$SCHEMA_FILE" || true
else
  echo "ERROR: Schema missing linux-musl binaryTargets!"
  echo "Please add: binaryTargets = [\"native\", \"linux-musl\"] to generator client"
  exit 1
fi

# Step 2: Regenerate Prisma locally first (ensures binaries are available)
echo ""
echo "Step 2: Regenerating Prisma Client locally (with binaryTargets)..."
cd "$REPO_ROOT"
pnpm db:generate

# Step 3: Rebuild Docker container
echo ""
echo "Step 3: Rebuilding Docker container..."
cd "$COMPOSE_DIR"
echo "Running: docker compose -f docker-compose.pilot.yml --env-file .env build api --no-cache"
docker compose -f docker-compose.pilot.yml --env-file .env build api --no-cache

# Step 4: Restart container
echo ""
echo "Step 4: Restarting API container..."
docker compose -f docker-compose.pilot.yml --env-file .env up -d api

# Step 5: Wait a bit and check logs
echo ""
echo "Step 5: Waiting 5 seconds for container to start..."
sleep 5

echo ""
echo "Step 6: Checking container logs..."
echo "=== Last 50 lines of API container logs ==="
docker logs trident-pilot-api --tail 50

echo ""
echo "=== Fix Script Complete ==="
echo ""
echo "If you still see errors, check:"
echo "1. OpenSSL is installed in the container: docker exec trident-pilot-api apk list | grep openssl"
echo "2. Prisma engines exist: docker exec trident-pilot-api ls -la /app/node_modules/@prisma/client/ | grep engine"
echo "3. Container environment: docker exec trident-pilot-api printenv | grep DATABASE_URL"
