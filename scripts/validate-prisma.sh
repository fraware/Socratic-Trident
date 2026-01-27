#!/usr/bin/env bash
# Validation script for Prisma setup
# Checks that Prisma is correctly configured for both local development and Docker

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "=== Prisma Setup Validation ==="
echo ""

ERRORS=0

# Check 1: Schema file exists
echo "1. Checking Prisma schema file..."
SCHEMA_FILE="$REPO_ROOT/packages/db/prisma/schema.prisma"
if [ ! -f "$SCHEMA_FILE" ]; then
  echo "  ❌ ERROR: Schema file not found at $SCHEMA_FILE"
  ERRORS=$((ERRORS + 1))
else
  echo "  ✓ Schema file found"
fi

# Check 2: Schema has binaryTargets configured
echo ""
echo "2. Checking binaryTargets configuration..."
if grep -q "binaryTargets.*linux-musl" "$SCHEMA_FILE"; then
  echo "  ✓ binaryTargets includes linux-musl"
  grep "binaryTargets" "$SCHEMA_FILE" | sed 's/^/    /'
else
  echo "  ❌ ERROR: Schema missing linux-musl binaryTargets"
  echo "    Add: binaryTargets = [\"native\", \"linux-musl\"] to generator client"
  ERRORS=$((ERRORS + 1))
fi

# Check 3: @prisma/client is resolvable
echo ""
echo "3. Checking @prisma/client resolution..."
cd "$REPO_ROOT"
if node -e "require.resolve('@prisma/client')" 2>/dev/null; then
  CLIENT_PATH=$(node -e "console.log(require.resolve('@prisma/client'))")
  echo "  ✓ @prisma/client is resolvable"
  echo "    Path: $CLIENT_PATH"
else
  echo "  ⚠️  WARN: @prisma/client cannot be resolved"
  echo "    Run: pnpm install"
fi

# Check 4: Generated Prisma client exists
echo ""
echo "4. Checking generated Prisma client..."
if [ -d "$REPO_ROOT/node_modules/.prisma/client" ] && [ -f "$REPO_ROOT/node_modules/.prisma/client/index.js" ]; then
  echo "  ✓ Generated Prisma client found"
  echo "    Path: $REPO_ROOT/node_modules/.prisma/client"
else
  echo "  ⚠️  WARN: Generated Prisma client not found"
  echo "    Run: pnpm db:generate"
fi

# Check 5: Prisma CLI is available
echo ""
echo "5. Checking Prisma CLI..."
if command -v pnpm >/dev/null 2>&1; then
  if pnpm exec prisma --version 2>/dev/null | head -1; then
    echo "  ✓ Prisma CLI is available"
  else
    echo "  ⚠️  WARN: Prisma CLI not found via pnpm exec"
    echo "    Run: pnpm install"
  fi
else
  echo "  ⚠️  WARN: pnpm not found in PATH"
fi

# Check 6: Package.json scripts
echo ""
echo "6. Checking package.json scripts..."
cd "$REPO_ROOT/packages/db"
if grep -q '"db:generate".*--schema' package.json; then
  echo "  ✓ db:generate script uses --schema flag"
else
  echo "  ❌ ERROR: db:generate script missing --schema flag"
  ERRORS=$((ERRORS + 1))
fi

# Summary
echo ""
echo "=== Validation Summary ==="
if [ $ERRORS -eq 0 ]; then
  echo "✓ All critical checks passed"
  echo ""
  echo "To ensure everything is set up correctly:"
  echo "  1. Run: pnpm install"
  echo "  2. Run: pnpm db:generate"
  echo "  3. Run: pnpm db:migrate (if database is available)"
  exit 0
else
  echo "❌ Found $ERRORS error(s). Please fix them before proceeding."
  exit 1
fi
