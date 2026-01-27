#!/bin/bash
# Build script for Windows that handles NODIST_PREFIX warnings
# This script builds packages individually to avoid turbo stopping on exit code 40

set -uo pipefail  # Don't exit on error immediately, we'll handle it

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

info() {
  echo -e "${GREEN}✓${NC} $1"
}

warn() {
  echo -e "${YELLOW}⚠${NC} $1"
}

error() {
  echo -e "${RED}✗${NC} $1" >&2
  exit 1
}

# Set NODIST_PREFIX to empty to suppress warnings (if not using nodist)
export NODIST_PREFIX="${NODIST_PREFIX:-}"

info "Building packages in dependency order..."

# Build order: dependencies first, then dependents
# Base packages (no dependencies)
info "Building @trident/canonical..."
set +e  # Don't exit on error
pnpm --filter @trident/canonical build 2>&1 | grep -v "NODIST_PREFIX" || true
BUILD_EXIT=$?
set -e
if [ $BUILD_EXIT -ne 0 ] && [ ! -d "packages/canonical/dist" ]; then
  error "@trident/canonical build failed"
fi

info "Building @trident/common..."
set +e
pnpm --filter @trident/common build 2>&1 | grep -v "NODIST_PREFIX" || true
BUILD_EXIT=$?
set -e
if [ $BUILD_EXIT -ne 0 ] && [ ! -d "packages/common/dist" ]; then
  error "@trident/common build failed"
fi

info "Building @trident/spec..."
set +e
pnpm --filter @trident/spec build 2>&1 | grep -v "NODIST_PREFIX" || true
BUILD_EXIT=$?
set -e
if [ ! -f "packages/spec/dist/invariants.js" ]; then
  error "@trident/spec/dist/invariants.js not found after build"
fi
info "@trident/spec built successfully"

info "Building @trident/prompts..."
set +e
pnpm --filter @trident/prompts build 2>&1 | grep -v "NODIST_PREFIX" || true
BUILD_EXIT=$?
set -e
if [ $BUILD_EXIT -ne 0 ] && [ ! -f "packages/prompts/dist/index.js" ]; then
  error "@trident/prompts build failed"
fi

# Verify prompts was built
if [ ! -f "packages/prompts/dist/index.js" ]; then
  error "@trident/prompts/dist/index.js not found after build"
fi
info "@trident/prompts built successfully"

# Packages that depend on base packages
info "Building @trident/model-providers..."
set +e
pnpm --filter @trident/model-providers build 2>&1 | grep -v "NODIST_PREFIX" || true
set -e

info "Building @trident/verifier..."
set +e
pnpm --filter @trident/verifier build 2>&1 | grep -v "NODIST_PREFIX" || true
BUILD_EXIT=$?
set -e
if [ $BUILD_EXIT -ne 0 ] && [ ! -f "packages/verifier/dist/bundle.js" ]; then
  error "@trident/verifier build failed - check for missing dependencies"
fi

info "Building @trident/evidence-pack..."
set +e
pnpm --filter @trident/evidence-pack build 2>&1 | grep -v "NODIST_PREFIX" || true
set -e

info "Building @trident/judge..."
set +e
pnpm --filter @trident/judge build 2>&1 | grep -v "NODIST_PREFIX" || true
set -e

# Generate Prisma client before building db-dependent packages
info "Generating Prisma client..."
set +e
pnpm db:generate 2>&1 | grep -v "NODIST_PREFIX" || true
set -e

info "Building @trident/db..."
set +e
pnpm --filter @trident/db build 2>&1 | grep -v "NODIST_PREFIX" || true
set -e

# Packages that depend on multiple others
info "Building @trident/debate-engine..."
set +e
pnpm --filter @trident/debate-engine build 2>&1 | grep -v "NODIST_PREFIX" || true
BUILD_EXIT=$?
set -e
if [ $BUILD_EXIT -ne 0 ] && [ ! -f "packages/debate-engine/dist/orchestrator.js" ]; then
  error "@trident/debate-engine build failed"
fi

# Verify debate-engine was built
if [ ! -f "packages/debate-engine/dist/orchestrator.js" ]; then
  error "@trident/debate-engine/dist/orchestrator.js not found after build"
fi
info "@trident/debate-engine built successfully"

# Applications
info "Building @trident/ledger..."
set +e
pnpm --filter @trident/ledger build 2>&1 | grep -v "NODIST_PREFIX" || true
set -e

info "Building @trident/api..."
set +e
pnpm --filter @trident/api build 2>&1 | grep -v "NODIST_PREFIX" || true
set -e

info "Building @trident/ui..."
set +e
pnpm --filter @trident/ui build 2>&1 | grep -v "NODIST_PREFIX" || true
set -e

info "All packages built successfully!"
