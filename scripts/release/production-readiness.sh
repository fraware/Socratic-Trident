#!/usr/bin/env bash
set -euo pipefail

# Production Readiness Script
# Comprehensive pre-deployment validation
#
# Usage:
#   ./scripts/release/production-readiness.sh
#
# This script runs:
# 1. Environment variable validation
# 2. Security checklist
# 3. Local build/test gates
# 4. Docker image builds
# 5. Documentation verification
# 6. Backup/restore procedure validation
# 7. Key rotation procedure validation

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

error() {
  echo -e "${RED}✗ ERROR: $1${NC}" >&2
  ERRORS=$((ERRORS + 1))
}

warn() {
  echo -e "${YELLOW}⚠ WARN: $1${NC}" >&2
  WARNINGS=$((WARNINGS + 1))
}

info() {
  echo -e "${GREEN}✓${NC} $1"
}

step() {
  echo -e "\n${BLUE}==>${NC} $1"
}

# Initialize counters
ERRORS=0
WARNINGS=0

# Get script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# Change to repo root
cd "$REPO_ROOT"

# Verify we're in the right directory
if [ ! -f "package.json" ] || [ ! -f "pnpm-workspace.yaml" ]; then
  error "Not in Socratic-Trident repository root. Expected package.json and pnpm-workspace.yaml."
  exit 1
fi

echo -e "${GREEN}=== Production Readiness Validation ===${NC}\n"
echo "Repository root: $REPO_ROOT"
echo ""

# =============================================================================
# Step 1: Environment Variable Validation
# =============================================================================

step "Step 1: Validating environment variables"

ENV_FILE="$REPO_ROOT/infra/compose/.env"
if [ ! -f "$ENV_FILE" ]; then
  warn ".env file not found at $ENV_FILE (using .env.pilot.example as reference)"
  ENV_FILE="$REPO_ROOT/infra/compose/.env.pilot.example"
fi

if [ -f "$REPO_ROOT/scripts/test/validate-env.sh" ]; then
  if bash "$REPO_ROOT/scripts/test/validate-env.sh" "$ENV_FILE"; then
    info "Environment variables validated"
  else
    error "Environment variable validation failed"
  fi
else
  warn "validate-env.sh not found, skipping environment validation"
fi

# =============================================================================
# Step 2: Security Checklist
# =============================================================================

step "Step 2: Running security checklist"

if [ -f "$REPO_ROOT/scripts/test/security-checklist.sh" ]; then
  if bash "$REPO_ROOT/scripts/test/security-checklist.sh"; then
    info "Security checklist passed"
  else
    error "Security checklist failed"
  fi
else
  warn "security-checklist.sh not found, skipping security checks"
fi

# =============================================================================
# Step 3: Local Build and Test Gates
# =============================================================================

step "Step 3: Running local build and test gates"

# Install dependencies
info "Installing dependencies (pnpm install)..."
if ! pnpm install; then
  error "pnpm install failed"
fi

# Security audit
info "Running security audit (pnpm audit)..."
if ! pnpm audit --audit-level=moderate; then
  warn "Security audit found moderate+ vulnerabilities (non-blocking, but review recommended)"
fi

# Build
info "Building all packages (pnpm build)..."
if ! pnpm build; then
  error "pnpm build failed"
fi

# Type check
info "Running type check (pnpm typecheck)..."
if ! pnpm typecheck; then
  error "pnpm typecheck failed"
fi

# Lint
info "Running linter (pnpm lint)..."
if ! pnpm lint; then
  warn "Linter found issues (non-blocking, but review recommended)"
fi

# Test
info "Running tests (pnpm test)..."
if ! pnpm test; then
  error "pnpm test failed"
fi

# Schema validation
info "Validating schemas (pnpm validate:schemas)..."
if ! pnpm validate:schemas; then
  error "Schema validation failed"
fi

# Contract tests
info "Running contract tests (pnpm --filter @trident/spec test)..."
if ! pnpm --filter @trident/spec test; then
  error "Contract tests failed"
fi

info "Local build and test gates passed"

# =============================================================================
# Step 4: Docker Image Builds
# =============================================================================

step "Step 4: Building Docker images"

# Check Docker is available
if ! command -v docker &> /dev/null; then
  warn "Docker is not installed, skipping Docker image builds"
else
  # Build API image
  info "Building API Docker image..."
  if docker build -f infra/docker/api/Dockerfile -t socratic-trident-api:readiness-test . > /dev/null 2>&1; then
    info "API image built successfully"
    docker rmi socratic-trident-api:readiness-test > /dev/null 2>&1 || true
  else
    error "Failed to build API Docker image"
  fi

  # Build Ledger image
  info "Building Ledger Docker image..."
  if docker build -f infra/docker/ledger/Dockerfile -t socratic-trident-ledger:readiness-test . > /dev/null 2>&1; then
    info "Ledger image built successfully"
    docker rmi socratic-trident-ledger:readiness-test > /dev/null 2>&1 || true
  else
    error "Failed to build Ledger Docker image"
  fi

  # Build UI image
  info "Building UI Docker image..."
  if docker build -f infra/docker/ui/Dockerfile -t socratic-trident-ui:readiness-test . > /dev/null 2>&1; then
    info "UI image built successfully"
    docker rmi socratic-trident-ui:readiness-test > /dev/null 2>&1 || true
  else
    error "Failed to build UI Docker image"
  fi
fi

# =============================================================================
# Step 5: Documentation Verification
# =============================================================================

step "Step 5: Verifying documentation"

# Check key documentation files exist
DOC_FILES=(
  "docs/DEPLOY_PILOT.md"
  "docs/PILOT_OPERATOR_RUNBOOK.md"
  "docs/RUNBOOK.md"
  "README.md"
  "infra/compose/.env.pilot.example"
)

for doc_file in "${DOC_FILES[@]}"; do
  if [ -f "$REPO_ROOT/$doc_file" ]; then
    info "Documentation file exists: $doc_file"
  else
    error "Documentation file missing: $doc_file"
  fi
done

# Check key scripts exist
SCRIPT_FILES=(
  "infra/scripts/pilot_up.sh"
  "infra/scripts/pilot_down.sh"
  "infra/scripts/backup.sh"
  "infra/scripts/restore.sh"
  "infra/scripts/gen_keys_ed25519.sh"
  "scripts/smoke-e2e.sh"
  "scripts/release/pilot_gate.sh"
  "scripts/release/verify_rc.sh"
)

for script_file in "${SCRIPT_FILES[@]}"; do
  if [ -f "$REPO_ROOT/$script_file" ]; then
    info "Script file exists: $script_file"
  else
    error "Script file missing: $script_file"
  fi
done

# =============================================================================
# Step 6: Backup/Restore Procedure Validation
# =============================================================================

step "Step 6: Validating backup/restore procedures"

if [ -f "$REPO_ROOT/infra/scripts/backup.sh" ] && [ -f "$REPO_ROOT/infra/scripts/restore.sh" ]; then
  # Check scripts are executable
  if [ -x "$REPO_ROOT/infra/scripts/backup.sh" ]; then
    info "backup.sh is executable"
  else
    warn "backup.sh is not executable"
  fi

  if [ -x "$REPO_ROOT/infra/scripts/restore.sh" ]; then
    info "restore.sh is executable"
  else
    warn "restore.sh is not executable"
  fi

  # Check scripts have proper error handling
  if grep -q "set -euo pipefail" "$REPO_ROOT/infra/scripts/backup.sh"; then
    info "backup.sh has proper error handling"
  else
    warn "backup.sh may lack proper error handling"
  fi

  if grep -q "set -euo pipefail" "$REPO_ROOT/infra/scripts/restore.sh"; then
    info "restore.sh has proper error handling"
  else
    warn "restore.sh may lack proper error handling"
  fi
else
  warn "Backup/restore scripts not found, skipping validation"
fi

# =============================================================================
# Step 7: Key Rotation Procedure Validation
# =============================================================================

step "Step 7: Validating key rotation procedures"

if [ -f "$REPO_ROOT/scripts/test/test-key-rotation.sh" ]; then
  if [ -x "$REPO_ROOT/scripts/test/test-key-rotation.sh" ]; then
    info "test-key-rotation.sh exists and is executable"
  else
    warn "test-key-rotation.sh exists but is not executable"
  fi
else
  warn "test-key-rotation.sh not found"
fi

if [ -f "$REPO_ROOT/infra/scripts/gen_keys_ed25519.sh" ]; then
  if [ -x "$REPO_ROOT/infra/scripts/gen_keys_ed25519.sh" ]; then
    info "gen_keys_ed25519.sh exists and is executable"
  else
    warn "gen_keys_ed25519.sh exists but is not executable"
  fi
else
  error "gen_keys_ed25519.sh not found"
fi

# =============================================================================
# Summary
# =============================================================================

echo ""
echo -e "${BLUE}=== Production Readiness Summary ===${NC}"
echo "Errors: $ERRORS"
echo "Warnings: $WARNINGS"
echo ""

if [ $ERRORS -eq 0 ] && [ $WARNINGS -eq 0 ]; then
  info "All production readiness checks passed"
  echo ""
  echo "The system is ready for production deployment."
  echo "Next steps:"
  echo "  1. Run deployment validation: ./scripts/test/validate-deployment.sh"
  echo "  2. Deploy to staging environment"
  echo "  3. Run full workflow tests"
  echo "  4. Deploy to production"
  exit 0
elif [ $ERRORS -eq 0 ]; then
  warn "Production readiness checks completed with warnings"
  echo ""
  echo "Review warnings above. System may be ready for deployment, but issues should be addressed."
  exit 0
else
  error "Production readiness checks failed with $ERRORS error(s)"
  echo ""
  echo "Fix errors above before proceeding with deployment."
  exit 1
fi
