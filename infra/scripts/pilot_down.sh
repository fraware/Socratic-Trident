#!/bin/bash
set -euo pipefail

# Pilot deployment shutdown script
# Stops the Socratic Trident pilot stack

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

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

# Change to compose directory
cd "$COMPOSE_DIR"

# Use docker compose (v2) if available, fallback to docker-compose (v1)
COMPOSE_CMD="docker compose"
if ! docker compose version &> /dev/null; then
  COMPOSE_CMD="docker-compose"
fi

step "Stopping Socratic Trident Pilot Stack"

# Stop services
if [ -f "$ENV_FILE" ]; then
  $COMPOSE_CMD -f "$COMPOSE_FILE" --env-file "$ENV_FILE" down
else
  $COMPOSE_CMD -f "$COMPOSE_FILE" down
fi

info "Pilot stack stopped"

echo ""
echo "Note: Volumes are preserved (postgres_data, ledger_data)"
echo "To remove volumes, use: $COMPOSE_CMD -f $COMPOSE_FILE down -v"
echo ""
