#!/usr/bin/env bash
set -euo pipefail

# Diagnostic script to check API container environment variables
# Usage: ./scripts/test/check-api-env.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
COMPOSE_DIR="$REPO_ROOT/infra/compose"
COMPOSE_FILE="$COMPOSE_DIR/docker-compose.pilot.yml"
ENV_FILE="$COMPOSE_DIR/.env"

echo "=== Checking API Container Environment ==="
echo ""

# Check if container exists
if ! docker ps -a --format "{{.Names}}" | grep -q "^trident-pilot-api$"; then
  echo "ERROR: API container 'trident-pilot-api' not found"
  exit 1
fi

# Check container status
CONTAINER_STATUS=$(docker ps --filter "name=trident-pilot-api" --format "{{.Status}}" 2>/dev/null || echo "not running")
echo "Container Status: $CONTAINER_STATUS"
echo ""

# Try to get environment variables (may fail if container is restarting)
echo "=== Environment Variables in Container ==="
if docker exec trident-pilot-api printenv 2>/dev/null | grep -E "DATABASE_URL|NODE_ENV|AUTH_ENABLED" | sort; then
  echo ""
else
  echo "WARNING: Could not read environment variables (container may be restarting)"
  echo ""
fi

# Check .env file
echo "=== .env File Contents ==="
if [ -f "$ENV_FILE" ]; then
  echo "File: $ENV_FILE"
  echo "DATABASE_URL from .env:"
  grep "^DATABASE_URL=" "$ENV_FILE" || echo "  NOT FOUND"
  echo "NODE_ENV from .env:"
  grep "^NODE_ENV=" "$ENV_FILE" || echo "  NOT FOUND"
  echo "AUTH_ENABLED from .env:"
  grep "^AUTH_ENABLED=" "$ENV_FILE" || echo "  NOT FOUND"
else
  echo "ERROR: .env file not found at $ENV_FILE"
fi
echo ""

# Check docker-compose config
echo "=== Docker Compose Configuration ==="
echo "Checking what DATABASE_URL would be used:"
cd "$COMPOSE_DIR"
if docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" config 2>/dev/null | grep -A 1 "DATABASE_URL:" | head -2; then
  echo ""
else
  echo "WARNING: Could not read docker-compose config"
fi

# Check container logs
echo "=== Last 20 Lines of API Container Logs ==="
docker logs trident-pilot-api --tail 20 2>&1 || echo "Could not read logs"
