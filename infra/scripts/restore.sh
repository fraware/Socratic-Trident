#!/bin/bash
set -euo pipefail

# Restore script for Socratic Trident pilot deployment
# Restores PostgreSQL database and Ledger log volume from backup
#
# Usage:
#   sudo ./infra/scripts/restore.sh /path/to/backup/directory
#
# Example:
#   sudo ./infra/scripts/restore.sh /backups/socratic-trident/20260115-020000
#
# WARNING: This will stop services, replace data, and restart services.
# This causes downtime. Use with caution.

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
  error "Usage: $0 <backup_directory>"
fi

BACKUP_DIR="$1"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
COMPOSE_DIR="$REPO_ROOT/infra/compose"
COMPOSE_FILE="$COMPOSE_DIR/docker-compose.pilot.yml"
ENV_FILE="$COMPOSE_DIR/.env"

# Check if running as root (required for volume access)
if [ "$EUID" -ne 0 ]; then
  error "This script must be run as root (use sudo)"
fi

# Check Docker is available
if ! command -v docker &> /dev/null; then
  error "Docker is not installed or not in PATH"
fi

# Use docker compose (v2) if available, fallback to docker-compose (v1)
COMPOSE_CMD="docker compose"
if ! docker compose version &> /dev/null; then
  COMPOSE_CMD="docker-compose"
fi

# Check backup directory exists
if [ ! -d "$BACKUP_DIR" ]; then
  error "Backup directory not found: $BACKUP_DIR"
fi

# Check compose file exists
if [ ! -f "$COMPOSE_FILE" ]; then
  error "Compose file not found: $COMPOSE_FILE"
fi

# Change to compose directory
cd "$COMPOSE_DIR"

# Check for backup files
POSTGRES_BACKUP=""
LEDGER_BACKUP=""

if [ -f "${BACKUP_DIR}/postgres_backup.sql.gz" ]; then
  POSTGRES_BACKUP="${BACKUP_DIR}/postgres_backup.sql.gz"
elif [ -f "${BACKUP_DIR}/postgres_backup.sql" ]; then
  POSTGRES_BACKUP="${BACKUP_DIR}/postgres_backup.sql"
fi

if [ -f "${BACKUP_DIR}/ledger_log.jsonl.gz" ]; then
  LEDGER_BACKUP="${BACKUP_DIR}/ledger_log.jsonl.gz"
elif [ -f "${BACKUP_DIR}/ledger_log.jsonl" ]; then
  LEDGER_BACKUP="${BACKUP_DIR}/ledger_log.jsonl"
fi

if [ -z "$POSTGRES_BACKUP" ] && [ -z "$LEDGER_BACKUP" ]; then
  error "No backup files found in $BACKUP_DIR"
fi

# Display backup information
step "Backup Information"
if [ -f "${BACKUP_DIR}/backup_timestamp.txt" ]; then
  BACKUP_TIMESTAMP=$(cat "${BACKUP_DIR}/backup_timestamp.txt")
  info "Backup timestamp: $BACKUP_TIMESTAMP"
fi

if [ -f "${BACKUP_DIR}/backup_manifest.txt" ]; then
  info "Backup manifest:"
  cat "${BACKUP_DIR}/backup_manifest.txt"
fi

# Confirmation prompt
echo ""
warn "WARNING: This will stop services, replace data, and restart services."
warn "This causes downtime. Current data will be replaced with backup data."
echo ""
read -p "Are you sure you want to proceed? Type 'yes' to continue: " CONFIRM
if [ "$CONFIRM" != "yes" ]; then
  info "Restore cancelled"
  exit 0
fi

# =============================================================================
# Stop Services
# =============================================================================

step "Stopping services"

if [ -f "$ENV_FILE" ]; then
  $COMPOSE_CMD -f "$COMPOSE_FILE" --env-file "$ENV_FILE" stop api ledger
else
  $COMPOSE_CMD -f "$COMPOSE_FILE" stop api ledger
fi

info "Services stopped"

# =============================================================================
# Restore PostgreSQL Database
# =============================================================================

if [ -n "$POSTGRES_BACKUP" ]; then
  step "Restoring PostgreSQL database"

  POSTGRES_CONTAINER="trident-pilot-postgres"

  # Check if container exists
  if ! docker ps -a --format '{{.Names}}' | grep -q "^${POSTGRES_CONTAINER}$"; then
    error "PostgreSQL container not found: $POSTGRES_CONTAINER"
  fi

  # Get database credentials
  if [ -f "$ENV_FILE" ]; then
    set +u
    source "$ENV_FILE" 2>/dev/null || true
    set -u
  fi

  DB_USER="${POSTGRES_USER:-trident}"
  DB_NAME="${POSTGRES_DB:-trident}"

  # Decompress if needed
  if [[ "$POSTGRES_BACKUP" == *.gz ]]; then
    info "Decompressing database backup..."
    TEMP_SQL="/tmp/postgres_restore_$$.sql"
    gunzip -c "$POSTGRES_BACKUP" > "$TEMP_SQL"
    POSTGRES_BACKUP="$TEMP_SQL"
  fi

  # Restore database
  info "Restoring database from: $POSTGRES_BACKUP"
  
  if docker exec -i "$POSTGRES_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" < "$POSTGRES_BACKUP"; then
    info "Database restored successfully"
    
    # Clean up temp file if created
    if [ -f "/tmp/postgres_restore_$$.sql" ]; then
      rm -f "/tmp/postgres_restore_$$.sql"
    fi
  else
    error "Failed to restore PostgreSQL database"
  fi
else
  warn "No PostgreSQL backup found. Skipping database restore."
fi

# =============================================================================
# Restore Ledger Log Volume
# =============================================================================

if [ -n "$LEDGER_BACKUP" ]; then
  step "Restoring Ledger log volume"

  LEDGER_CONTAINER="trident-pilot-ledger"
  LEDGER_LOG_PATH="/app/data/log.jsonl"

  # Check if container exists
  if ! docker ps -a --format '{{.Names}}' | grep -q "^${LEDGER_CONTAINER}$"; then
    warn "Ledger container not found. Will restore after container starts."
    LEDGER_CONTAINER_EXISTS=false
  else
    LEDGER_CONTAINER_EXISTS=true
  fi

  # Decompress if needed
  if [[ "$LEDGER_BACKUP" == *.gz ]]; then
    info "Decompressing ledger log backup..."
    TEMP_LOG="/tmp/ledger_restore_$$.jsonl"
    gunzip -c "$LEDGER_BACKUP" > "$TEMP_LOG"
    LEDGER_BACKUP="$TEMP_LOG"
  fi

  if [ "$LEDGER_CONTAINER_EXISTS" = true ]; then
    # Ensure log directory exists
    docker exec "$LEDGER_CONTAINER" mkdir -p /app/data

    # Restore ledger log
    info "Restoring ledger log from: $LEDGER_BACKUP"
    
    if docker cp "$LEDGER_BACKUP" "${LEDGER_CONTAINER}:${LEDGER_LOG_PATH}"; then
      # Set correct permissions
      docker exec "$LEDGER_CONTAINER" chmod 644 "$LEDGER_LOG_PATH" || true
      info "Ledger log restored successfully"
      
      # Clean up temp file if created
      if [ -f "/tmp/ledger_restore_$$.jsonl" ]; then
        rm -f "/tmp/ledger_restore_$$.jsonl"
      fi
    else
      error "Failed to restore ledger log file"
    fi
  else
    # Store path for later restore (after container starts)
    info "Ledger container not running. Log will be restored after container starts."
    RESTORE_LEDGER_AFTER_START="$LEDGER_BACKUP"
  fi
else
  warn "No Ledger log backup found. Skipping ledger log restore."
fi

# =============================================================================
# Start Services
# =============================================================================

step "Starting services"

if [ -f "$ENV_FILE" ]; then
  $COMPOSE_CMD -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d
else
  $COMPOSE_CMD -f "$COMPOSE_FILE" up -d
fi

# Wait for services to be healthy
info "Waiting for services to be healthy..."
sleep 5

# Restore ledger log if container wasn't running before
if [ -n "${RESTORE_LEDGER_AFTER_START:-}" ]; then
  step "Restoring Ledger log (container was not running)"
  
  LEDGER_CONTAINER="trident-pilot-ledger"
  LEDGER_LOG_PATH="/app/data/log.jsonl"
  
  # Wait for container to be ready
  max_wait=30
  elapsed=0
  while [ $elapsed -lt $max_wait ]; do
    if docker ps --format '{{.Names}}' | grep -q "^${LEDGER_CONTAINER}$"; then
      break
    fi
    sleep 1
    elapsed=$((elapsed + 1))
  done
  
  if docker ps --format '{{.Names}}' | grep -q "^${LEDGER_CONTAINER}$"; then
    docker exec "$LEDGER_CONTAINER" mkdir -p /app/data
    docker cp "$RESTORE_LEDGER_AFTER_START" "${LEDGER_CONTAINER}:${LEDGER_LOG_PATH}"
    docker exec "$LEDGER_CONTAINER" chmod 644 "$LEDGER_LOG_PATH" || true
    info "Ledger log restored successfully"
    
    # Clean up temp file
    if [ -f "/tmp/ledger_restore_$$.jsonl" ]; then
      rm -f "/tmp/ledger_restore_$$.jsonl"
    fi
  else
    warn "Ledger container did not start. Manual restore may be required."
  fi
fi

# =============================================================================
# Verify Restore
# =============================================================================

step "Verifying restore"

# Wait a bit more for services to fully start
sleep 5

# Check service status
info "Checking service status..."
$COMPOSE_CMD -f "$COMPOSE_FILE" ps

# Check health endpoints
info "Checking health endpoints..."
if curl -sf http://localhost/health > /dev/null; then
  info "✓ Caddy health check passed"
else
  warn "✗ Caddy health check failed"
fi

if curl -sf http://localhost/api/health > /dev/null; then
  info "✓ API health check passed"
else
  warn "✗ API health check failed"
fi

if curl -sf http://localhost/ledger/health > /dev/null; then
  info "✓ Ledger health check passed"
else
  warn "✗ Ledger health check failed"
fi

# =============================================================================
# Summary
# =============================================================================

step "Restore Summary"

echo ""
echo "Restore completed!"
echo ""
echo "Restored from: $BACKUP_DIR"
if [ -n "$POSTGRES_BACKUP" ]; then
  echo "  ✓ PostgreSQL database"
fi
if [ -n "$LEDGER_BACKUP" ]; then
  echo "  ✓ Ledger log file"
fi
echo ""
echo "Services have been restarted. Please verify:"
echo "  - Health endpoints: curl http://localhost/<service>/health"
echo "  - Service logs: docker compose -f $COMPOSE_FILE logs"
echo ""
