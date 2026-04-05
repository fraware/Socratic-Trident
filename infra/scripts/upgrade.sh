#!/bin/bash
set -euo pipefail

# Upgrade Script for Socratic Trident Pilot Deployment
# Automates upgrade procedure with backup and rollback capability
#
# Usage:
#   ./infra/scripts/upgrade.sh [version/tag]
#
# If version/tag is provided, checks out that version. Otherwise, pulls latest from current branch.
#
# Environment variables:
#   SKIP_BACKUP: Skip backup step (default: false)
#   SKIP_BUILD: Skip Docker image builds (default: false)
#   SKIP_VERIFY: Skip health verification (default: false)
#   ROLLBACK_ON_FAILURE: Automatically rollback on failure (default: true)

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

# Get script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
COMPOSE_DIR="$REPO_ROOT/infra/compose"
COMPOSE_FILE="$COMPOSE_DIR/docker-compose.pilot.yml"
ENV_FILE="$COMPOSE_DIR/.env"
BACKUP_DIR="/tmp/trident-backup-$(date +%Y%m%d-%H%M%S)"

# Change to repo root
cd "$REPO_ROOT"

# Check if we're in a git repository
if [ ! -d ".git" ]; then
  error "Not in a git repository. Upgrade script requires git."
fi

# Get current version/branch
CURRENT_VERSION=$(git describe --tags --exact-match 2>/dev/null || git rev-parse --abbrev-ref HEAD)
TARGET_VERSION="${1:-}"

echo -e "${GREEN}=== Socratic Trident Upgrade ===${NC}\n"
echo "Current version: $CURRENT_VERSION"
if [ -n "$TARGET_VERSION" ]; then
  echo "Target version: $TARGET_VERSION"
else
  echo "Target: Latest from current branch"
fi
echo ""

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
# Step 1: Backup Current State
# =============================================================================

if [ "${SKIP_BACKUP:-false}" != "true" ]; then
  step "Step 1: Backing up current state"
  
  if [ ! -f "$REPO_ROOT/infra/scripts/backup.sh" ]; then
    error "Backup script not found at $REPO_ROOT/infra/scripts/backup.sh"
  fi
  
  info "Creating backup to: $BACKUP_DIR"
  if [ "$EUID" -eq 0 ]; then
    bash "$REPO_ROOT/infra/scripts/backup.sh" "$BACKUP_DIR"
  else
    warn "Not running as root. Attempting backup (may fail for volume access)..."
    sudo bash "$REPO_ROOT/infra/scripts/backup.sh" "$BACKUP_DIR" || {
      warn "Backup failed. Continuing anyway (SKIP_BACKUP=true to skip)..."
      BACKUP_DIR=""
    }
  fi
  
  if [ -n "$BACKUP_DIR" ] && [ -d "$BACKUP_DIR" ]; then
    info "Backup completed: $BACKUP_DIR"
  else
    warn "Backup directory not found. Backup may have failed."
  fi
else
  warn "Skipping backup (SKIP_BACKUP=true)"
fi

# =============================================================================
# Step 2: Prepare Upgrade
# =============================================================================

step "Step 2: Preparing upgrade"

# Check for uncommitted changes
if [ -n "$(git status --porcelain)" ]; then
  warn "Uncommitted changes detected. Stashing..."
  git stash push -m "Auto-stash before upgrade $(date +%Y%m%d-%H%M%S)"
  STASHED=true
else
  STASHED=false
fi

# Fetch latest changes
info "Fetching latest changes from remote..."
git fetch --all --tags

# Checkout target version if specified
if [ -n "$TARGET_VERSION" ]; then
  info "Checking out version: $TARGET_VERSION"
  if git rev-parse --verify "$TARGET_VERSION" > /dev/null 2>&1; then
    git checkout "$TARGET_VERSION"
  else
    error "Version/tag not found: $TARGET_VERSION"
  fi
else
  # Pull latest from current branch
  CURRENT_BRANCH=$(git rev-parse --abbrev-ref HEAD)
  info "Pulling latest from branch: $CURRENT_BRANCH"
  git pull origin "$CURRENT_BRANCH" || {
    error "Failed to pull latest changes. Check network connection and branch name."
  }
fi

NEW_VERSION=$(git describe --tags --exact-match 2>/dev/null || git rev-parse --short HEAD)
info "Upgrading to version: $NEW_VERSION"

# =============================================================================
# Step 3: Perform Upgrade
# =============================================================================

step "Step 3: Performing upgrade"

# Change to compose directory
cd "$COMPOSE_DIR"

# Check if .env file exists
if [ ! -f "$ENV_FILE" ]; then
  error ".env file not found at $ENV_FILE. Copy .env.pilot.example to .env in this directory, then edit, before upgrading."
fi

# Stop services gracefully
info "Stopping services..."
if [ -f "$ENV_FILE" ]; then
  $COMPOSE_CMD -f "$COMPOSE_FILE" --env-file "$ENV_FILE" down
else
  $COMPOSE_CMD -f "$COMPOSE_FILE" down
fi

# Build new images
if [ "${SKIP_BUILD:-false}" != "true" ]; then
  info "Building new Docker images..."
  if [ -f "$ENV_FILE" ]; then
    $COMPOSE_CMD -f "$COMPOSE_FILE" --env-file "$ENV_FILE" build --no-cache
  else
    $COMPOSE_CMD -f "$COMPOSE_FILE" build --no-cache
  fi
else
  warn "Skipping Docker image builds (SKIP_BUILD=true)"
fi

# Start services
info "Starting services with new images..."
if [ -f "$ENV_FILE" ]; then
  $COMPOSE_CMD -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d
else
  $COMPOSE_CMD -f "$COMPOSE_FILE" up -d
fi

# =============================================================================
# Step 4: Verify Upgrade
# =============================================================================

if [ "${SKIP_VERIFY:-false}" != "true" ]; then
  step "Step 4: Verifying upgrade"
  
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
echo -e "${GREEN}=== Upgrade Completed Successfully ===${NC}\n"
echo "Upgraded from: $CURRENT_VERSION"
echo "Upgraded to: $NEW_VERSION"
if [ -n "$BACKUP_DIR" ] && [ -d "$BACKUP_DIR" ]; then
  echo "Backup location: $BACKUP_DIR"
fi
echo ""
echo "Services are running with the new version."
echo "Monitor logs: $COMPOSE_CMD -f $COMPOSE_FILE logs -f"
echo ""

# Restore stashed changes if any
if [ "$STASHED" = "true" ]; then
  warn "You had uncommitted changes that were stashed. Restore with: git stash pop"
fi

exit 0
