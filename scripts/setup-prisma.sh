#!/usr/bin/env bash
# Prisma Setup Script for Socratic Trident
# This script helps set up and regenerate Prisma with correct binary targets for Docker

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
DB_PACKAGE="$REPO_ROOT/packages/db"

echo "=== Prisma Setup Script ==="
echo "Repository root: $REPO_ROOT"
echo ""

# Check if we're in the right directory
if [ ! -f "$REPO_ROOT/package.json" ]; then
  echo "ERROR: Not in repository root. Please run from the repository root."
  exit 1
fi

# Check if pnpm is available
if ! command -v pnpm &> /dev/null; then
  echo "ERROR: pnpm is not installed. Please install pnpm first:"
  echo "  npm install -g pnpm"
  exit 1
fi

echo "Step 1: Verifying Prisma schema has binaryTargets configured..."
if grep -q "binaryTargets" "$DB_PACKAGE/prisma/schema.prisma"; then
  echo "✓ binaryTargets found in schema.prisma"
  grep "binaryTargets" "$DB_PACKAGE/prisma/schema.prisma" || true
else
  echo "WARNING: binaryTargets not found in schema.prisma"
  echo "The schema should include: binaryTargets = [\"native\", \"linux-musl\"]"
fi

echo ""
echo "Step 2: Installing dependencies (if needed)..."
cd "$REPO_ROOT"
pnpm install

echo ""
echo "Step 3: Regenerating Prisma Client with correct binary targets..."
cd "$DB_PACKAGE"
pnpm db:generate

echo ""
echo "Step 4: Verifying Prisma Client was generated..."
if [ -d "$REPO_ROOT/node_modules/.prisma" ] || [ -d "$DB_PACKAGE/node_modules/.prisma" ]; then
  echo "✓ Prisma Client generated successfully"
else
  echo "WARNING: Could not find generated Prisma Client directory"
fi

echo ""
echo "Step 5: Checking for query engine binaries..."
ENGINE_COUNT=$(find "$REPO_ROOT/node_modules/@prisma" -name "*query-engine*" -o -name "*schema-engine*" 2>/dev/null | wc -l || echo "0")
if [ "$ENGINE_COUNT" -gt 0 ]; then
  echo "✓ Found $ENGINE_COUNT Prisma engine binary(ies)"
  find "$REPO_ROOT/node_modules/@prisma" -name "*query-engine*" -o -name "*schema-engine*" 2>/dev/null | head -5 || true
else
  echo "WARNING: No Prisma engine binaries found"
  echo "They may be downloaded at runtime, or the build may need to be run in Docker"
fi

echo ""
echo "=== Setup Complete ==="
echo ""
echo "Next steps:"
echo "1. Rebuild the Docker container to pick up the new Prisma binaries:"
echo "   cd infra/compose"
echo "   docker compose -f docker-compose.pilot.yml --env-file .env build api"
echo ""
echo "2. Restart the API container:"
echo "   docker compose -f docker-compose.pilot.yml --env-file .env up -d api"
echo ""
echo "3. Check the logs:"
echo "   docker logs trident-pilot-api"
