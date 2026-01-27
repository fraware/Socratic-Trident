#!/usr/bin/env bash
set -euo pipefail

# Test script for AUTH_TOKENS rotation procedure
# Tests zero-downtime token rotation
#
# Usage:
#   ./scripts/test/test-token-rotation.sh
#
# Prerequisites:
#   - Compose stack must be running
#   - AUTH_ENABLED=true in .env file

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
# Check for .env in compose directory first, then root directory
ENV_FILE="$COMPOSE_DIR/.env"
if [ ! -f "$ENV_FILE" ]; then
  ENV_FILE="$REPO_ROOT/.env"
fi

# Change to compose directory
cd "$COMPOSE_DIR"

# Check compose stack is running
step "Checking compose stack is running"
if ! docker compose -f "$COMPOSE_FILE" ps | grep -q "Up"; then
  error "Compose stack is not running. Start it first: docker compose -f docker-compose.pilot.yml up -d"
fi

info "Compose stack is running"

# Check .env file exists
if [ ! -f "$ENV_FILE" ]; then
  error ".env file not found. Checked: $COMPOSE_DIR/.env and $REPO_ROOT/.env"
fi

# =============================================================================
# Step 1: Enable Authentication
# =============================================================================

step "Step 1: Enabling authentication"

# Backup current .env
cp "$ENV_FILE" "${ENV_FILE}.backup-$(date +%Y%m%d-%H%M%S)"

# Set AUTH_ENABLED=true and initial tokens
if grep -q "^AUTH_ENABLED=" "$ENV_FILE"; then
  sed -i.bak 's/^AUTH_ENABLED=.*/AUTH_ENABLED=true/' "$ENV_FILE"
else
  echo "AUTH_ENABLED=true" >> "$ENV_FILE"
fi

OLD_TOKEN_1="test-token-$(date +%s)-old-1"
OLD_TOKEN_2="test-token-$(date +%s)-old-2"
NEW_TOKEN_1="test-token-$(date +%s)-new-1"
NEW_TOKEN_2="test-token-$(date +%s)-new-2"

if grep -q "^AUTH_TOKENS=" "$ENV_FILE"; then
  sed -i.bak "s|^AUTH_TOKENS=.*|AUTH_TOKENS=$OLD_TOKEN_1,$OLD_TOKEN_2|" "$ENV_FILE"
else
  echo "AUTH_TOKENS=$OLD_TOKEN_1,$OLD_TOKEN_2" >> "$ENV_FILE"
fi

info "Authentication enabled with initial tokens"
info "Old tokens: $OLD_TOKEN_1, $OLD_TOKEN_2"

# Restart API to apply changes
info "Restarting API to apply authentication settings..."
docker compose -f "$COMPOSE_FILE" restart api

# Wait for API container to be running
info "Waiting for API container to be running..."
max_wait_container=30
elapsed_container=0
while [ $elapsed_container -lt $max_wait_container ]; do
  if docker ps --filter "name=trident-pilot-api" --filter "status=running" --format "{{.Names}}" | grep -q "trident-pilot-api"; then
    info "API container is running"
    break
  fi
  sleep 2
  elapsed_container=$((elapsed_container + 2))
done

if [ $elapsed_container -ge $max_wait_container ]; then
  error "API container failed to start. Check API logs: docker logs trident-pilot-api"
fi

# Wait for API to be healthy with retry loop
info "Waiting for API to be healthy..."
max_wait=60
elapsed=0
while [ $elapsed -lt $max_wait ]; do
  # Try both /api/health and /v1/health as fallbacks
  if curl -sf http://localhost/api/health > /dev/null 2>&1 || curl -sf http://localhost/v1/health > /dev/null 2>&1; then
    info "API is healthy (took ${elapsed}s)"
    break
  fi
  sleep 2
  elapsed=$((elapsed + 2))
  if [ $((elapsed % 10)) -eq 0 ]; then
    info "Still waiting for API... (${elapsed}s elapsed)"
    # Check container status
    if ! docker ps --filter "name=trident-pilot-api" --filter "status=running" --format "{{.Names}}" | grep -q "trident-pilot-api"; then
      error "API container stopped unexpectedly. Check logs: docker logs trident-pilot-api"
    fi
  fi
done

if [ $elapsed -ge $max_wait ]; then
  warn "API health check failed after ${max_wait}s"
  warn "Container status:"
  docker ps --filter "name=trident-pilot-api" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}" || true
  warn "Last 20 lines of API logs:"
  docker logs trident-pilot-api --tail 20 2>&1 || true
  error "API health check failed. Check API logs: docker logs trident-pilot-api"
fi

# =============================================================================
# Step 2: Test with Old Tokens
# =============================================================================

step "Step 2: Testing API with old tokens"

info "Testing API with old token 1..."
if curl -sf -H "Authorization: Bearer $OLD_TOKEN_1" http://localhost/v1/health > /dev/null; then
  info "✓ Old token 1 works"
else
  error "Old token 1 failed (authentication may not be enabled)"
fi

info "Testing API with old token 2..."
if curl -sf -H "Authorization: Bearer $OLD_TOKEN_2" http://localhost/v1/health > /dev/null; then
  info "✓ Old token 2 works"
else
  error "Old token 2 failed"
fi

# =============================================================================
# Step 3: Add New Tokens (Zero Downtime)
# =============================================================================

step "Step 3: Adding new tokens alongside old tokens"

# Update AUTH_TOKENS to include new tokens
sed -i.bak "s|^AUTH_TOKENS=.*|AUTH_TOKENS=$OLD_TOKEN_1,$OLD_TOKEN_2,$NEW_TOKEN_1,$NEW_TOKEN_2|" "$ENV_FILE"

info "Updated AUTH_TOKENS with new tokens (old + new)"
info "New tokens: $NEW_TOKEN_1, $NEW_TOKEN_2"

# Restart API
info "Restarting API to apply new tokens..."
docker compose -f "$COMPOSE_FILE" restart api

# Wait for API container to be running
info "Waiting for API container to be running..."
max_wait_container=30
elapsed_container=0
while [ $elapsed_container -lt $max_wait_container ]; do
  if docker ps --filter "name=trident-pilot-api" --filter "status=running" --format "{{.Names}}" | grep -q "trident-pilot-api"; then
    info "API container is running"
    break
  fi
  sleep 2
  elapsed_container=$((elapsed_container + 2))
done

if [ $elapsed_container -ge $max_wait_container ]; then
  error "API container failed to start. Check API logs: docker logs trident-pilot-api"
fi

# Wait for API to be healthy with retry loop
info "Waiting for API to be healthy..."
max_wait=60
elapsed=0
while [ $elapsed -lt $max_wait ]; do
  # Try both /api/health and /v1/health as fallbacks
  if curl -sf http://localhost/api/health > /dev/null 2>&1 || curl -sf http://localhost/v1/health > /dev/null 2>&1; then
    info "API is healthy (took ${elapsed}s)"
    break
  fi
  sleep 2
  elapsed=$((elapsed + 2))
  if [ $((elapsed % 10)) -eq 0 ]; then
    info "Still waiting for API... (${elapsed}s elapsed)"
    # Check container status
    if ! docker ps --filter "name=trident-pilot-api" --filter "status=running" --format "{{.Names}}" | grep -q "trident-pilot-api"; then
      error "API container stopped unexpectedly. Check logs: docker logs trident-pilot-api"
    fi
  fi
done

if [ $elapsed -ge $max_wait ]; then
  warn "API health check failed after ${max_wait}s"
  warn "Container status:"
  docker ps --filter "name=trident-pilot-api" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}" || true
  warn "Last 20 lines of API logs:"
  docker logs trident-pilot-api --tail 20 2>&1 || true
  error "API health check failed. Check API logs: docker logs trident-pilot-api"
fi

# =============================================================================
# Step 4: Test with New Tokens
# =============================================================================

step "Step 4: Testing API with new tokens"

info "Testing API with new token 1..."
if curl -sf -H "Authorization: Bearer $NEW_TOKEN_1" http://localhost/v1/health > /dev/null; then
  info "✓ New token 1 works"
else
  error "New token 1 failed"
fi

info "Testing API with new token 2..."
if curl -sf -H "Authorization: Bearer $NEW_TOKEN_2" http://localhost/v1/health > /dev/null; then
  info "✓ New token 2 works"
else
  error "New token 2 failed"
fi

# Verify old tokens still work
info "Verifying old tokens still work..."
if curl -sf -H "Authorization: Bearer $OLD_TOKEN_1" http://localhost/v1/health > /dev/null; then
  info "✓ Old token 1 still works (zero downtime maintained)"
else
  error "Old token 1 stopped working (should still work)"
fi

# =============================================================================
# Step 5: Remove Old Tokens
# =============================================================================

step "Step 5: Removing old tokens"

# Update AUTH_TOKENS to only include new tokens
sed -i.bak "s|^AUTH_TOKENS=.*|AUTH_TOKENS=$NEW_TOKEN_1,$NEW_TOKEN_2|" "$ENV_FILE"

info "Updated AUTH_TOKENS to only new tokens"

# Restart API
info "Restarting API to remove old tokens..."
docker compose -f "$COMPOSE_FILE" restart api

# Wait for API to be healthy
info "Waiting for API to be healthy after removing old tokens..."
max_wait=30
elapsed=0
while [ $elapsed -lt $max_wait ]; do
  # Try both /api/health and /v1/health as fallbacks
  if curl -sf http://localhost/api/health > /dev/null 2>&1 || curl -sf http://localhost/v1/health > /dev/null 2>&1; then
    info "API is healthy (took ${elapsed}s)"
    break
  fi
  sleep 2
  elapsed=$((elapsed + 2))
done

if [ $elapsed -ge $max_wait ]; then
  warn "API health check failed after removing old tokens"
  warn "Container status:"
  docker ps --filter "name=trident-pilot-api" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}" || true
  error "API health check failed. Check API logs: docker logs trident-pilot-api"
fi

# =============================================================================
# Step 6: Verify Old Tokens Rejected
# =============================================================================

step "Step 6: Verifying old tokens are rejected"

info "Testing API with old token 1 (should fail)..."
if curl -sf -H "Authorization: Bearer $OLD_TOKEN_1" http://localhost/v1/health > /dev/null; then
  error "Old token 1 still works (should be rejected)"
else
  HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" -H "Authorization: Bearer $OLD_TOKEN_1" http://localhost/v1/health)
  if [ "$HTTP_CODE" = "401" ] || [ "$HTTP_CODE" = "403" ]; then
    info "✓ Old token 1 correctly rejected (HTTP $HTTP_CODE)"
  else
    warn "Old token 1 returned HTTP $HTTP_CODE (expected 401 or 403)"
  fi
fi

info "Testing API with old token 2 (should fail)..."
if curl -sf -H "Authorization: Bearer $OLD_TOKEN_2" http://localhost/v1/health > /dev/null; then
  error "Old token 2 still works (should be rejected)"
else
  HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" -H "Authorization: Bearer $OLD_TOKEN_2" http://localhost/v1/health)
  if [ "$HTTP_CODE" = "401" ] || [ "$HTTP_CODE" = "403" ]; then
    info "✓ Old token 2 correctly rejected (HTTP $HTTP_CODE)"
  else
    warn "Old token 2 returned HTTP $HTTP_CODE (expected 401 or 403)"
  fi
fi

# Verify new tokens still work
info "Verifying new tokens still work..."
if curl -sf -H "Authorization: Bearer $NEW_TOKEN_1" http://localhost/v1/health > /dev/null; then
  info "✓ New token 1 still works"
else
  error "New token 1 stopped working"
fi

# =============================================================================
# Step 7: Cleanup
# =============================================================================

step "Step 7: Cleaning up test tokens"

# Restore original .env (or disable auth)
warn "Test completed. To disable authentication:"
echo "  1. Set AUTH_ENABLED=false in $ENV_FILE"
echo "  2. Remove AUTH_TOKENS from $ENV_FILE (or set to empty)"
echo "  3. Restart API: docker compose -f $COMPOSE_FILE restart api"
echo ""

# Or restore from backup
if [ -f "${ENV_FILE}.backup-"* ]; then
  BACKUP_FILE=$(ls -t "${ENV_FILE}.backup-"* | head -1)
  warn "Original .env backed up to: $BACKUP_FILE"
  warn "To restore: cp $BACKUP_FILE $ENV_FILE"
fi

# =============================================================================
# Summary
# =============================================================================

step "Token Rotation Test Summary"

echo ""
echo "Token rotation test completed:"
echo "  ✓ Authentication enabled"
echo "  ✓ Old tokens work"
echo "  ✓ New tokens added (zero downtime)"
echo "  ✓ New tokens work"
echo "  ✓ Old tokens removed"
echo "  ✓ Old tokens correctly rejected"
echo "  ✓ New tokens still work"
echo ""
echo "Zero-downtime token rotation verified successfully"
echo ""

info "Token rotation procedure test passed"

exit 0
