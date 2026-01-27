#!/bin/bash
set -euo pipefail

# Rollback Script for Socratic Trident Pilot Deployment
# Automates rollback to previous version
#
# Usage:
#   ./infra/scripts/rollback.sh <version/tag> [backup_directory]
#
# Arguments:
#   version/tag: Git tag or commit hash to rollback to (required)
#   backup_directory: Optional backup directory to restore from
#
# Environment variables:
#   SKIP_RESTORE: Skip restore from backup (default: false)
#   SKIP_BUILD: Skip Docker image builds (default: false)
#   SKIP_VERIFY: Skip health verification (default: false)

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

error() {
  echo -e "${RED}ERROR: $1${NC}" >&2
  exit 1
}

info() {
  echo -e "${GREEN}INFO:${NC} $1"
}

warn() {
  echo -e "${YELLOW}WARN:${NC} $1"
}

step() {
  echo -e "\n${BLUE}==>${NC} $1"
}

# Check arguments
if [ $# -lt 1 ]; then
  error "Usage: $0 <version/tag> [backup_directory]"
fi

TARGET_VERSION="$1"
BACKUP_DIR="${2:-}"

# Get script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
COMPOSE_DIR="$REPO_ROOT/infra/compose"
COMPOSE_FILE="$COMPOSE_DIR/docker-compose.pilot.yml"
ENV_FILE="$COMPOSE_DIR/.env"

# Change to repo root
cd "$REPO_ROOT"

# Check if we're in a git repository
if [ ! -d ".git" ]; then
  error "Not in a git repository. Rollback script requires git."
fi

# Get current version
CURRENT_VERSION=$(git describe --tags --exact-match 2>/dev/null || git rev-parse --short HEAD)

echo -e "${GREEN}=== Socratic Trident Rollback ===${NC}\n"
echo "Current version: $CURRENT_VERSION"
echo "Target version: $TARGET_VERSION"
echo ""

# Verify target version exists
if ! git rev-parse --verify "$TARGET_VERSION" > /dev/null 2>&1; then
  error "Version/tag not found: $TARGET_VERSION"
fi

# Use docker compose (v2) if available, fallback to docker-compose (v1)
COMPOSE_CMD="docker compose"
if ! docker compose version &> /dev/null; then
  COMPOSE_CMD="docker-compose"
  if ! command -v docker-compose &> /dev/null; then
    error "Docker Compose is not installed or not in PATH"
  fi
fi

info "Using: $COMPOSE_CMD"

# =============================================================================
# Step 1: Stop Services
# =============================================================================

step "Step 1: Stopping services"

cd "$COMPOSE_DIR"

# Stop services gracefully
info "Stopping services..."
if [ -f "$ENV_FILE" ]; then
  $COMPOSE_CMD -f "$COMPOSE_FILE" --env-file "$ENV_FILE" down
else
  $COMPOSE_CMD -f "$COMPOSE_FILE" down
fi

info "Services stopped"

# =============================================================================
# Step 2: Restore from Backup (if provided)
# =============================================================================

if [ -n "$BACKUP_DIR" ] && [ "${SKIP_RESTORE:-false}" != "true" ]; then
  step "Step 2: Restoring from backup"
  
  if [ ! -d "$BACKUP_DIR" ]; then
    error "Backup directory not found: $BACKUP_DIR"
  fi
  
  if [ ! -f "$REPO_ROOT/infra/scripts/restore.sh" ]; then
    error "Restore script not found at $REPO_ROOT/infra/scripts/restore.sh"
  fi
  
  info "Restoring from backup: $BACKUP_DIR"
  if [ "$EUID" -eq 0 ]; then
    bash "$REPO_ROOT/infra/scripts/restore.sh" "$BACKUP_DIR"
  else
    warn "Not running as root. Attempting restore (may fail for volume access)..."
    sudo bash "$REPO_ROOT/infra/scripts/restore.sh" "$BACKUP_DIR" || {
      error "Restore failed. Cannot proceed with rollback."
    }
  fi
  
  info "Backup restored successfully"
else
  if [ -z "$BACKUP_DIR" ]; then
    warn "No backup directory provided. Rollback will use code only (no data restore)."
  else
    warn "Skipping restore (SKIP_RESTORE=true)"
  fi
fi

# =============================================================================
# Step 3: Rollback Code
# =============================================================================

step "Step 3: Rolling back code"

cd "$REPO_ROOT"

# Check for uncommitted changes
if [ -n "$(git status --porcelain)" ]; then
  warn "Uncommitted changes detected. Stashing..."
  git stash push -m "Auto-stash before rollback $(date +%Y%m%d-%H%M%S)"
  STASHED=true
else
  STASHED=false
fi

# Checkout target version
info "Checking out version: $TARGET_VERSION"
git checkout "$TARGET_VERSION"

ROLLBACK_VERSION=$(git describe --tags --exact-match 2>/dev/null || git rev-parse --short HEAD)
info "Rolled back to version: $ROLLBACK_VERSION"

# =============================================================================
# Step 4: Rebuild and Restart Services
# =============================================================================

step "Step 4: Rebuilding and restarting services"

cd "$COMPOSE_DIR"

# Build images
if [ "${SKIP_BUILD:-false}" != "true" ]; then
  info "Building Docker images for rolled-back version..."
  if [ -f "$ENV_FILE" ]; then
    $COMPOSE_CMD -f "$COMPOSE_FILE" --env-file "$ENV_FILE" build --no-cache
  else
    $COMPOSE_CMD -f "$COMPOSE_FILE" build --no-cache
  fi
else
  warn "Skipping Docker image builds (SKIP_BUILD=true)"
fi

# Start services
info "Starting services with rolled-back version..."
if [ -f "$ENV_FILE" ]; then
  $COMPOSE_CMD -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d
else
  $COMPOSE_CMD -f "$COMPOSE_FILE" up -d
fi

# =============================================================================
# Step 5: Verify Rollback
# =============================================================================

if [ "${SKIP_VERIFY:-false}" != "true" ]; then
  step "Step 5: Verifying rollback"
  
  # Wait for services to be healthy
  info "Waiting for services to be healthy..."
  max_wait=120
  elapsed=0
  while [ $elapsed -lt $max_wait ]; do
    if $COMPOSE_CMD -f "$COMPOSE_FILE" ps | grep -q "unhealthy"; then
      warn "Some services are unhealthy. Waiting..."
      sleep 5
      elapsed=$((elapsed + 5))
    else
      info "All services are healthy"
      break
    fi
  done
  
  if [ $elapsed -ge $max_wait ]; then
    error "Services did not become healthy within ${max_wait}s"
  fi
  
  # Check health endpoints
  info "Checking health endpoints..."
  
  # Get Caddy container IP/port
  CADDY_IP=$(docker inspect trident-pilot-caddy --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' 2>/dev/null || echo "localhost")
  CADDY_PORT=$(docker port trident-pilot-caddy 80 2>/dev/null | cut -d: -f2 || echo "80")
  BASE_URL="http://localhost:${CADDY_PORT}"
  
  # Check Caddy health
  if curl -sf "$BASE_URL/health" > /dev/null; then
    info "Caddy health check passed"
  else
    error "Caddy health check failed"
  fi
  
  # Check API health
  if curl -sf "$BASE_URL/api/health" > /dev/null; then
    info "API health check passed"
  else
    error "API health check failed"
  fi
  
  # Check Ledger health
  if curl -sf "$BASE_URL/ledger/health" > /dev/null; then
    info "Ledger health check passed"
  else
    error "Ledger health check failed"
  fi
  
  info "All health checks passed"
else
  warn "Skipping health verification (SKIP_VERIFY=true)"
fi

# =============================================================================
# Success
# =============================================================================

echo ""
echo -e "${GREEN}=== Rollback Completed Successfully ===${NC}\n"
echo "Rolled back from: $CURRENT_VERSION"
echo "Rolled back to: $ROLLBACK_VERSION"
if [ -n "$BACKUP_DIR" ] && [ -d "$BACKUP_DIR" ]; then
  echo "Restored from backup: $BACKUP_DIR"
fi
echo ""
echo "Services are running with the rolled-back version."
echo "Monitor logs: $COMPOSE_CMD -f $COMPOSE_FILE logs -f"
echo ""

# Restore stashed changes if any
if [ "$STASHED" = "true" ]; then
  warn "You had uncommitted changes that were stashed. Restore with: git stash pop"
fi

exit 0
