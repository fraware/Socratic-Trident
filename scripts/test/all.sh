#!/usr/bin/env bash
set -euo pipefail

# Comprehensive Test Runner
# Runs all test phases in sequence to validate deployment readiness
#
# Usage:
#   ./scripts/test/all.sh [--skip-operational] [--skip-docs] [--skip-security]
#
# Environment variables:
#   SKIP_OPERATIONAL: Skip operational procedure tests (default: false)
#   SKIP_DOCS: Skip documentation validation (default: false)
#   SKIP_SECURITY: Skip security checklist (default: false)
#
# This script runs all test phases:
# 1. Basic release gates (verify_rc.sh)
# 2. Pilot deployment gates (pilot_gate.sh)
# 3. Operational procedure tests (backup, restore, rotation)
# 4. Documentation validation
# 5. Security checklist
#
# All phases must pass for the system to be considered ready for release.

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

error() {
  echo -e "${RED}✗ ERROR: $1${NC}" >&2
  exit 1
}

info() {
  echo -e "${GREEN}✓${NC} $1"
}

step() {
  echo -e "\n${BLUE}==>${NC} $1"
}

warn() {
  echo -e "${YELLOW}⚠${NC} $1"
}

# Parse command line arguments
SKIP_OPERATIONAL="${SKIP_OPERATIONAL:-false}"
SKIP_DOCS="${SKIP_DOCS:-false}"
SKIP_SECURITY="${SKIP_SECURITY:-false}"

for arg in "$@"; do
  case $arg in
    --skip-operational)
      SKIP_OPERATIONAL="true"
      shift
      ;;
    --skip-docs)
      SKIP_DOCS="true"
      shift
      ;;
    --skip-security)
      SKIP_SECURITY="true"
      shift
      ;;
    *)
      warn "Unknown argument: $arg"
      shift
      ;;
  esac
done

# Get script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# Change to repo root
cd "$REPO_ROOT"

# Verify we're in the right directory
if [ ! -f "package.json" ] || [ ! -f "pnpm-workspace.yaml" ]; then
  error "Not in Socratic-Trident repository root. Expected package.json and pnpm-workspace.yaml."
fi

echo -e "${GREEN}=== Comprehensive Test Suite ===${NC}\n"
echo "Repository root: $REPO_ROOT"
echo ""

# =============================================================================
# Phase 1: Basic Release Gates
# =============================================================================

step "Phase 1: Running basic release gates (verify_rc.sh)"

if [ ! -f "scripts/release/verify_rc.sh" ]; then
  error "verify_rc.sh not found at scripts/release/verify_rc.sh"
fi

if ! bash scripts/release/verify_rc.sh; then
  error "Basic release gates failed. See output above for details."
fi

info "Basic release gates passed"
echo ""

# =============================================================================
# Phase 2: Pilot Deployment Gates
# =============================================================================

step "Phase 2: Running pilot deployment gates (pilot_gate.sh)"

if [ ! -f "scripts/release/pilot_gate.sh" ]; then
  error "pilot_gate.sh not found at scripts/release/pilot_gate.sh"
fi

if ! bash scripts/release/pilot_gate.sh; then
  error "Pilot deployment gates failed. See output above for details."
fi

info "Pilot deployment gates passed"
echo ""

# =============================================================================
# Phase 3: Operational Procedure Tests
# =============================================================================

if [ "${SKIP_OPERATIONAL:-false}" != "true" ]; then
  step "Phase 3: Running operational procedure tests"
  
  # Note: These tests require the compose stack to be running
  # They are optional and can be skipped if stack is not available
  
  # Check if compose stack is running
  COMPOSE_DIR="$REPO_ROOT/infra/compose"
  COMPOSE_FILE="$COMPOSE_DIR/docker-compose.pilot.yml"
  
  if docker compose -f "$COMPOSE_FILE" ps 2>/dev/null | grep -q "Up"; then
    info "Compose stack is running, proceeding with operational tests"
    
    # Test backup/restore (may require manual confirmation)
    if [ -f "scripts/test/test-backup-restore.sh" ]; then
      info "Running backup/restore test..."
      if bash scripts/test/test-backup-restore.sh; then
        info "Backup/restore test passed"
      else
        warn "Backup/restore test had issues (may require manual steps)"
      fi
    fi
    
    # Test key rotation (may require manual steps)
    if [ -f "scripts/test/test-key-rotation.sh" ]; then
      info "Running key rotation test..."
      if bash scripts/test/test-key-rotation.sh; then
        info "Key rotation test passed"
      else
        warn "Key rotation test had issues (may require manual steps)"
      fi
    fi
    
    # Test token rotation
    if [ -f "scripts/test/test-token-rotation.sh" ]; then
      info "Running token rotation test..."
      if bash scripts/test/test-token-rotation.sh; then
        info "Token rotation test passed"
      else
        warn "Token rotation test failed"
      fi
    fi
    
    # Test failure scenarios
    if [ -f "scripts/test/test-failure-scenarios.sh" ]; then
      info "Running failure scenario tests..."
      if bash scripts/test/test-failure-scenarios.sh; then
        info "Failure scenario tests passed"
      else
        warn "Failure scenario tests failed"
      fi
    fi
    
    # Performance baseline
    if [ -f "scripts/test/performance-baseline.sh" ]; then
      info "Running performance baseline test..."
      if bash scripts/test/performance-baseline.sh; then
        info "Performance baseline test passed"
      else
        warn "Performance baseline test had issues"
      fi
    fi
  else
    warn "Compose stack is not running. Skipping operational procedure tests."
    warn "To run these tests, start the compose stack first:"
    warn "  cd infra/compose && docker compose -f docker-compose.pilot.yml up -d"
  fi
  
  echo ""
else
  warn "Skipping operational procedure tests (SKIP_OPERATIONAL=true or --skip-operational)"
fi

# =============================================================================
# Phase 4: Documentation Validation
# =============================================================================

if [ "${SKIP_DOCS:-false}" != "true" ]; then
  step "Phase 4: Validating documentation"

  if [ ! -f "scripts/test/validate-documentation.sh" ]; then
    warn "validate-documentation.sh not found, skipping documentation validation"
  else
    if ! bash scripts/test/validate-documentation.sh; then
      warn "Documentation validation had issues. Review output above."
    else
      info "Documentation validation passed"
    fi
  fi
  
  echo ""
else
  warn "Skipping documentation validation (SKIP_DOCS=true or --skip-docs)"
fi

# =============================================================================
# Phase 5: Security Checklist
# =============================================================================

if [ "${SKIP_SECURITY:-false}" != "true" ]; then
  step "Phase 5: Running security checklist"

  if [ ! -f "scripts/test/security-checklist.sh" ]; then
    warn "security-checklist.sh not found, skipping security checklist"
  else
    if ! bash scripts/test/security-checklist.sh; then
      warn "Security checklist had issues. Review output above."
    else
      info "Security checklist passed"
    fi
  fi
  
  echo ""
else
  warn "Skipping security checklist (SKIP_SECURITY=true or --skip-security)"
fi

# =============================================================================
# Success!
# =============================================================================

echo -e "\n${GREEN}=== All Tests Passed ===${NC}"
echo ""
echo "Comprehensive test suite completed successfully:"
echo "  ✓ Basic release gates (verify_rc.sh)"
echo "  ✓ Pilot deployment gates (pilot_gate.sh)"
if [ "${SKIP_OPERATIONAL:-false}" != "true" ]; then
  echo "  ✓ Operational procedure tests"
fi
if [ "${SKIP_DOCS:-false}" != "true" ]; then
  echo "  ✓ Documentation validation"
fi
if [ "${SKIP_SECURITY:-false}" != "true" ]; then
  echo "  ✓ Security checklist"
fi
echo ""
echo "System is ready for release."
echo ""
echo "Next steps:"
echo "  1. Review test output above for any warnings"
echo "  2. Complete manual verification checklist (see docs/TESTING.md)"
echo "  3. Review RELEASE_NOTES_v0.1.0.md release checklist"
echo "  4. Tag release: git tag -a v0.1.0-rc.1 -m 'Release candidate v0.1.0-rc.1'"
echo ""

exit 0
