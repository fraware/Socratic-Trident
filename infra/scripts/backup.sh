#!/bin/bash
set -euo pipefail

# Backup script for Socratic Trident pilot deployment
# Backs up PostgreSQL database and Ledger log volume
#
# Usage:
#   sudo ./infra/scripts/backup.sh /path/to/backup/directory
#
# Example:
#   sudo ./infra/scripts/backup.sh /backups/socratic-trident/20260115-020000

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

# Create backup directory
step "Creating backup directory: $BACKUP_DIR"
mkdir -p "$BACKUP_DIR" || error "Failed to create backup directory"

# Check compose file exists
if [ ! -f "$COMPOSE_FILE" ]; then
  error "Compose file not found: $COMPOSE_FILE"
fi

# Change to compose directory
cd "$COMPOSE_DIR"

# Check if services are running
step "Checking service status"
if ! $COMPOSE_CMD -f "$COMPOSE_FILE" ps | grep -q "Up"; then
  warn "Some services may not be running. Backup will continue but may be incomplete."
fi

# Backup timestamp
BACKUP_TIMESTAMP=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
echo "$BACKUP_TIMESTAMP" > "$BACKUP_DIR/backup_timestamp.txt"

# =============================================================================
# Backup PostgreSQL Database
# =============================================================================

step "Backing up PostgreSQL database"

# Get postgres container name
POSTGRES_CONTAINER="trident-pilot-postgres"

# Check if container exists
if ! docker ps -a --format '{{.Names}}' | grep -q "^${POSTGRES_CONTAINER}$"; then
  warn "PostgreSQL container not found. Skipping database backup."
else
  # Get database credentials from env or use defaults
  if [ -f "$ENV_FILE" ]; then
    # Source env file to get DATABASE_URL
    set +u
    source "$ENV_FILE" 2>/dev/null || true
    set -u
  fi

  # Extract database credentials from DATABASE_URL or use defaults
  DB_USER="${POSTGRES_USER:-trident}"
  DB_NAME="${POSTGRES_DB:-trident}"

  # Backup database using pg_dump
  BACKUP_DB_FILE="$BACKUP_DIR/postgres_backup.sql"
  info "Dumping database to: $BACKUP_DB_FILE"
  
  if docker exec "$POSTGRES_CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" --clean --if-exists > "$BACKUP_DB_FILE"; then
    # Compress backup
    info "Compressing database backup..."
    gzip -f "$BACKUP_DB_FILE"
    info "Database backup saved: ${BACKUP_DB_FILE}.gz"
    
    # Get backup size
    BACKUP_SIZE=$(du -h "${BACKUP_DB_FILE}.gz" | cut -f1)
    info "Database backup size: $BACKUP_SIZE"
  else
    error "Failed to backup PostgreSQL database"
  fi
fi

# =============================================================================
# Backup Ledger Log Volume
# =============================================================================

step "Backing up Ledger log volume"

# Get ledger container name
LEDGER_CONTAINER="trident-pilot-ledger"

# Check if container exists
if ! docker ps -a --format '{{.Names}}' | grep -q "^${LEDGER_CONTAINER}$"; then
  warn "Ledger container not found. Skipping ledger log backup."
else
  # Get ledger log path (default from docker-compose)
  LEDGER_LOG_PATH="/app/data/log.jsonl"
  
  # Check if log file exists in container
  if docker exec "$LEDGER_CONTAINER" test -f "$LEDGER_LOG_PATH" 2>/dev/null; then
    BACKUP_LEDGER_FILE="$BACKUP_DIR/ledger_log.jsonl"
    info "Copying ledger log to: $BACKUP_LEDGER_FILE"
    
    if docker cp "${LEDGER_CONTAINER}:${LEDGER_LOG_PATH}" "$BACKUP_LEDGER_FILE"; then
      # Compress backup
      info "Compressing ledger log backup..."
      gzip -f "$BACKUP_LEDGER_FILE"
      info "Ledger log backup saved: ${BACKUP_LEDGER_FILE}.gz"
      
      # Get backup size
      BACKUP_SIZE=$(du -h "${BACKUP_LEDGER_FILE}.gz" | cut -f1)
      info "Ledger log backup size: $BACKUP_SIZE"
    else
      warn "Failed to backup ledger log file"
    fi
  else
    warn "Ledger log file not found at $LEDGER_LOG_PATH. Skipping."
  fi
fi

# =============================================================================
# Create Backup Manifest
# =============================================================================

step "Creating backup manifest"

MANIFEST_FILE="$BACKUP_DIR/backup_manifest.txt"
cat > "$MANIFEST_FILE" <<EOF
Socratic Trident Pilot Backup Manifest
=======================================
Backup Timestamp: $BACKUP_TIMESTAMP
Backup Directory: $BACKUP_DIR

Contents:
EOF

# List backup files
if [ -f "${BACKUP_DIR}/postgres_backup.sql.gz" ]; then
  echo "  - postgres_backup.sql.gz (PostgreSQL database dump)" >> "$MANIFEST_FILE"
fi

if [ -f "${BACKUP_DIR}/ledger_log.jsonl.gz" ]; then
  echo "  - ledger_log.jsonl.gz (Ledger log file)" >> "$MANIFEST_FILE"
fi

# Add service versions (if available)
echo "" >> "$MANIFEST_FILE"
echo "Service Information:" >> "$MANIFEST_FILE"
if docker ps --format '{{.Names}}' | grep -q "^${POSTGRES_CONTAINER}$"; then
  POSTGRES_VERSION=$(docker exec "$POSTGRES_CONTAINER" postgres --version 2>/dev/null || echo "unknown")
  echo "  PostgreSQL: $POSTGRES_VERSION" >> "$MANIFEST_FILE"
fi

# Add file sizes
echo "" >> "$MANIFEST_FILE"
echo "Backup Sizes:" >> "$MANIFEST_FILE"
if [ -f "${BACKUP_DIR}/postgres_backup.sql.gz" ]; then
  SIZE=$(du -h "${BACKUP_DIR}/postgres_backup.sql.gz" | cut -f1)
  echo "  postgres_backup.sql.gz: $SIZE" >> "$MANIFEST_FILE"
fi
if [ -f "${BACKUP_DIR}/ledger_log.jsonl.gz" ]; then
  SIZE=$(du -h "${BACKUP_DIR}/ledger_log.jsonl.gz" | cut -f1)
  echo "  ledger_log.jsonl.gz: $SIZE" >> "$MANIFEST_FILE"
fi

info "Backup manifest saved: $MANIFEST_FILE"

# =============================================================================
# Summary
# =============================================================================

step "Backup Summary"

echo ""
echo "Backup completed successfully!"
echo ""
echo "Backup location: $BACKUP_DIR"
echo "Backup timestamp: $BACKUP_TIMESTAMP"
echo ""
echo "Backed up:"
if [ -f "${BACKUP_DIR}/postgres_backup.sql.gz" ]; then
  echo "  ✓ PostgreSQL database"
fi
if [ -f "${BACKUP_DIR}/ledger_log.jsonl.gz" ]; then
  echo "  ✓ Ledger log file"
fi
echo ""
echo "To restore this backup, use:"
echo "  sudo ./infra/scripts/restore.sh $BACKUP_DIR"
echo ""
