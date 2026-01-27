#!/usr/bin/env bash
# Diagnose Prisma Issues in Docker Container
# Helps identify what's wrong with Prisma setup

set -euo pipefail

echo "=== Prisma Docker Diagnostics ==="
echo ""

# Check if container is running
if ! docker ps --filter "name=trident-pilot-api" --format "{{.Names}}" | grep -q "trident-pilot-api"; then
  echo "ERROR: trident-pilot-api container is not running"
  echo "Start it with: docker compose -f infra/compose/docker-compose.pilot.yml --env-file infra/compose/.env up -d api"
  exit 1
fi

echo "1. Checking OpenSSL installation in container..."
docker exec trident-pilot-api apk list 2>/dev/null | grep -i openssl || echo "  WARNING: Could not check OpenSSL"
docker exec trident-pilot-api ls -la /lib/libssl.so* 2>/dev/null || echo "  WARNING: OpenSSL libraries not found"

echo ""
echo "2. Checking Prisma package structure..."
docker exec trident-pilot-api ls -la /app/node_modules/prisma/ 2>/dev/null | head -10 || echo "  ERROR: Prisma package not found"

echo ""
echo "3. Checking Prisma Client..."
docker exec trident-pilot-api ls -la /app/node_modules/@prisma/client/ 2>/dev/null | head -10 || echo "  ERROR: Prisma Client not found"

echo ""
echo "4. Checking for Prisma engine binaries..."
ENGINES=$(docker exec trident-pilot-api find /app/node_modules/@prisma -name "*query-engine*" -o -name "*schema-engine*" 2>/dev/null || echo "")
if [ -n "$ENGINES" ]; then
  echo "  Found engines:"
  echo "$ENGINES" | while read -r engine; do
    echo "    - $engine"
    docker exec trident-pilot-api file "$engine" 2>/dev/null || true
    docker exec trident-pilot-api ls -lh "$engine" 2>/dev/null || true
  done
else
  echo "  ERROR: No Prisma engine binaries found!"
fi

echo ""
echo "5. Checking Prisma schema binaryTargets..."
docker exec trident-pilot-api cat /app/packages/db/prisma/schema.prisma 2>/dev/null | grep -A 2 "generator client" || echo "  ERROR: Could not read schema"

echo ""
echo "6. Checking environment variables..."
docker exec trident-pilot-api printenv | grep -E "(DATABASE_URL|NODE_ENV)" || echo "  WARNING: Environment variables not found"

echo ""
echo "7. Testing Prisma CLI directly..."
docker exec trident-pilot-api node /app/node_modules/prisma/build/index.js --version 2>&1 || echo "  ERROR: Prisma CLI not working"

echo ""
echo "8. Last 30 lines of container logs:"
docker logs trident-pilot-api --tail 30

echo ""
echo "=== Diagnostics Complete ==="
