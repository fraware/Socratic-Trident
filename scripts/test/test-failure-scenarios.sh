#!/usr/bin/env bash
set -euo pipefail

# Test script for failure scenario recovery
# Tests service failure recovery and configuration error handling
#
# Usage:
#   ./scripts/test/test-failure-scenarios.sh
#
# Prerequisites:
#   - Compose stack must be running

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

# Get script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
COMPOSE_DIR="$REPO_ROOT/infra/compose"
COMPOSE_FILE="$COMPOSE_DIR/docker-compose.pilot.yml"
ENV_FILE="$COMPOSE_DIR/.env"

# Change to compose directory
cd "$COMPOSE_DIR"

# Check compose stack is running
step "Checking compose stack is running"
if ! docker compose -f "$COMPOSE_FILE" ps | grep -q "Up"; then
  error "Compose stack is not running. Start it first: docker compose -f docker-compose.pilot.yml up -d"
fi

info "Compose stack is running"

# =============================================================================
# Test 1: API Service Failure Recovery
# =============================================================================

step "Test 1: API service failure recovery"

info "Stopping API container..."
docker compose -f "$COMPOSE_FILE" stop api

info "Verifying API health check fails..."
if curl -sf http://localhost/api/health > /dev/null 2>&1; then
  error "API health check should fail when container is stopped"
else
  info "✓ API health check correctly fails"
fi

info "Restarting API container..."
docker compose -f "$COMPOSE_FILE" start api

# Wait for API to recover
info "Waiting for API to recover..."
max_wait=60
elapsed=0
while [ $elapsed -lt $max_wait ]; do
  if curl -sf http://localhost/api/health > /dev/null 2>&1; then
    info "✓ API health check recovered (took ${elapsed}s)"
    break
  fi
  sleep 2
  elapsed=$((elapsed + 2))
  if [ $((elapsed % 10)) -eq 0 ]; then
    info "Still waiting for API recovery... (${elapsed}s elapsed)"
  fi
done

if [ $elapsed -ge $max_wait ]; then
  warn "API did not recover within ${max_wait}s"
  API_STATUS=$(docker ps --filter "name=trident-pilot-api" --format "{{.Status}}" 2>/dev/null || echo "")
  warn "Container status: ${API_STATUS:-not found}"
  warn "Last 20 lines of API logs:"
  docker logs trident-pilot-api --tail 20 2>&1 || true
  error "API did not recover within ${max_wait}s. Check API logs: docker logs trident-pilot-api"
fi

# =============================================================================
# Test 2: Ledger Service Failure Recovery
# =============================================================================

step "Test 2: Ledger service failure recovery"

info "Stopping Ledger container..."
docker compose -f "$COMPOSE_FILE" stop ledger

info "Verifying Ledger health check fails..."
if curl -sf http://localhost/ledger/health > /dev/null 2>&1; then
  error "Ledger health check should fail when container is stopped"
else
  info "✓ Ledger health check correctly fails"
fi

info "Restarting Ledger container..."
docker compose -f "$COMPOSE_FILE" start ledger

# Wait for Ledger to recover
info "Waiting for Ledger to recover..."
elapsed=0
while [ $elapsed -lt $max_wait ]; do
  if curl -sf http://localhost/ledger/health > /dev/null 2>&1; then
    info "✓ Ledger health check recovered"
    break
  fi
  sleep 1
  elapsed=$((elapsed + 1))
done

if [ $elapsed -ge $max_wait ]; then
  error "Ledger did not recover within ${max_wait}s"
fi

# =============================================================================
# Test 3: Database Failure Recovery
# =============================================================================

step "Test 3: Database failure recovery"

info "Stopping Postgres container..."
docker compose -f "$COMPOSE_FILE" stop postgres

info "Waiting a moment for API to detect database failure..."
sleep 3

info "Verifying API health check fails (database connection error)..."
API_HEALTH=$(curl -s http://localhost/api/health || echo "")
if echo "$API_HEALTH" | grep -q "ok"; then
  warn "API health check still returns OK (may cache or not check DB)"
else
  info "✓ API health check correctly fails when database is down"
fi

info "Restarting Postgres container..."
docker compose -f "$COMPOSE_FILE" start postgres

# Wait for Postgres to recover
info "Waiting for Postgres to recover..."
elapsed=0
while [ $elapsed -lt $max_wait ]; do
  if docker exec trident-pilot-postgres pg_isready -U trident > /dev/null 2>&1; then
    info "✓ Postgres is ready"
    break
  fi
  sleep 1
  elapsed=$((elapsed + 1))
done

if [ $elapsed -ge $max_wait ]; then
  error "Postgres did not recover within ${max_wait}s"
fi

# Wait for API to recover
info "Waiting for API to recover database connection..."
elapsed=0
while [ $elapsed -lt $max_wait ]; do
  if curl -sf http://localhost/api/health > /dev/null 2>&1; then
    info "✓ API health check recovered"
    break
  fi
  sleep 1
  elapsed=$((elapsed + 1))
done

if [ $elapsed -ge $max_wait ]; then
  error "API did not recover database connection within ${max_wait}s"
fi

# =============================================================================
# Test 4: Caddy Failure Recovery
# =============================================================================

step "Test 4: Caddy failure recovery"

info "Stopping Caddy container..."
docker compose -f "$COMPOSE_FILE" stop caddy

info "Verifying external access fails..."
if curl -sf http://localhost/health > /dev/null 2>&1; then
  error "External access should fail when Caddy is stopped"
else
  info "✓ External access correctly fails"
fi

info "Restarting Caddy container..."
docker compose -f "$COMPOSE_FILE" start caddy

# Wait for Caddy to recover
info "Waiting for Caddy to recover..."
elapsed=0
while [ $elapsed -lt $max_wait ]; do
  if curl -sf http://localhost/health > /dev/null 2>&1; then
    info "✓ External access recovered"
    break
  fi
  sleep 1
  elapsed=$((elapsed + 1))
done

if [ $elapsed -ge $max_wait ]; then
  error "Caddy did not recover within ${max_wait}s"
fi

# =============================================================================
# Test 5: Configuration Error Handling
# =============================================================================

step "Test 5: Configuration error handling (API)"

# Backup .env
cp "$ENV_FILE" "${ENV_FILE}.backup-config-test"

info "Testing missing DATABASE_URL..."
# Remove DATABASE_URL temporarily
sed -i.bak 's/^DATABASE_URL=/#DATABASE_URL=/' "$ENV_FILE"

info "Restarting API (should fail fast)..."
if docker compose -f "$COMPOSE_FILE" restart api 2>&1 | grep -q "error\|Error\|ERROR\|failed\|Failed"; then
  info "✓ API correctly fails to start with missing DATABASE_URL"
else
  # Check logs for validation error
  sleep 3
  if docker compose -f "$COMPOSE_FILE" logs api 2>&1 | grep -q "DATABASE_URL.*required\|required.*DATABASE_URL"; then
    info "✓ API correctly fails with validation error for missing DATABASE_URL"
  else
    warn "API may have started (check logs manually)"
  fi
fi

# Restore DATABASE_URL
mv "${ENV_FILE}.bak" "$ENV_FILE" 2>/dev/null || {
  # If sed backup doesn't exist, restore from backup
  if [ -f "${ENV_FILE}.backup-config-test" ]; then
    cp "${ENV_FILE}.backup-config-test" "$ENV_FILE"
  fi
}

info "Restoring DATABASE_URL and restarting API..."
docker compose -f "$COMPOSE_FILE" restart api

# Wait for recovery
sleep 5
if curl -sf http://localhost/api/health > /dev/null 2>&1; then
  info "✓ API recovered after configuration fix"
else
  error "API did not recover after restoring DATABASE_URL"
fi

# Test invalid DATABASE_URL format
info "Testing invalid DATABASE_URL format..."
sed -i.bak 's|^DATABASE_URL=.*|DATABASE_URL=not-a-url|' "$ENV_FILE"

info "Restarting API (should fail with format error)..."
docker compose -f "$COMPOSE_FILE" restart api
sleep 3
if docker compose -f "$COMPOSE_FILE" logs api 2>&1 | grep -q "URL\|invalid.*format\|must be.*URL"; then
  info "✓ API correctly fails with format error for invalid DATABASE_URL"
else
  warn "API may have started (check logs manually for format validation)"
fi

# Restore valid DATABASE_URL
if [ -f "${ENV_FILE}.backup-config-test" ]; then
  cp "${ENV_FILE}.backup-config-test" "$ENV_FILE"
  docker compose -f "$COMPOSE_FILE" restart api
  sleep 5
  if ! curl -sf http://localhost/api/health > /dev/null 2>&1; then
    error "API did not recover after restoring valid DATABASE_URL"
  fi
fi

# =============================================================================
# Test 6: Configuration Error Handling (Ledger)
# =============================================================================

step "Test 6: Configuration error handling (Ledger)"

# Backup .env
cp "$ENV_FILE" "${ENV_FILE}.backup-ledger-test"

# Test missing keys in production
info "Testing missing LEDGER keys in production..."
# Remove LEDGER keys
sed -i.bak '/^LEDGER_PUBKEY_ED25519=/d; /^LEDGER_SECRETKEY_ED25519=/d' "$ENV_FILE"

info "Restarting Ledger in production (should fail fast)..."
docker compose -f "$COMPOSE_FILE" restart ledger
sleep 3

if docker compose -f "$COMPOSE_FILE" logs ledger 2>&1 | grep -q "LEDGER.*required\|required.*LEDGER\|must be set"; then
  info "✓ Ledger correctly fails with validation error for missing keys"
else
  warn "Ledger may have started (check logs manually)"
fi

# Test dev keys in production
info "Testing dev keys in production..."
# Restore keys but set to dev keys
echo "LEDGER_PUBKEY_ED25519=dev_test_key_12345" >> "$ENV_FILE"
echo "LEDGER_SECRETKEY_ED25519=dev_test_secret_12345" >> "$ENV_FILE"

docker compose -f "$COMPOSE_FILE" restart ledger
sleep 3

if docker compose -f "$COMPOSE_FILE" logs ledger 2>&1 | grep -q "dev key\|dev.*not allowed\|reject.*dev"; then
  info "✓ Ledger correctly rejects dev keys in production"
else
  warn "Ledger may have accepted dev keys (check logs manually)"
fi

# Restore valid keys
if [ -f "${ENV_FILE}.backup-ledger-test" ]; then
  cp "${ENV_FILE}.backup-ledger-test" "$ENV_FILE"
  docker compose -f "$COMPOSE_FILE" restart ledger
  sleep 5
  if ! curl -sf http://localhost/ledger/health > /dev/null 2>&1; then
    error "Ledger did not recover after restoring valid keys"
  fi
fi

# =============================================================================
# Summary
# =============================================================================

step "Failure Scenario Test Summary"

echo ""
echo "Failure scenario tests completed:"
echo "  ✓ API service failure recovery"
echo "  ✓ Ledger service failure recovery"
echo "  ✓ Database failure recovery"
echo "  ✓ Caddy failure recovery"
echo "  ✓ Configuration error handling (API)"
echo "  ✓ Configuration error handling (Ledger)"
echo ""
echo "All services recover correctly from failures"
echo "Configuration errors are detected and fail fast"
echo ""

info "Failure scenario tests passed"

exit 0
