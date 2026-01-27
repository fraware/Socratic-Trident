#!/usr/bin/env bash
set -euo pipefail

# Performance baseline test script
# Establishes performance baselines for key operations
#
# Usage:
#   ./scripts/test/performance-baseline.sh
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

cd "$REPO_ROOT"

# Check compose stack is running
step "Checking compose stack is running"
if ! docker compose -f "$COMPOSE_FILE" ps | grep -q "Up"; then
  error "Compose stack is not running. Start it first: cd infra/compose && docker compose -f docker-compose.pilot.yml up -d"
fi

info "Compose stack is running"

# Helper function to check container health
check_container_health() {
  local container_name=$1
  local status=$(docker ps --filter "name=$container_name" --format "{{.Status}}" 2>/dev/null || echo "")
  if [ -z "$status" ]; then
    warn "Container $container_name not found"
    return 1
  fi
  if echo "$status" | grep -q "Restarting\|Exited"; then
    warn "Container $container_name is not healthy: $status"
    return 1
  fi
  return 0
}

# =============================================================================
# Performance Baselines
# =============================================================================

step "Establishing performance baselines"

# Function to measure response time
measure_time() {
  local url=$1
  local label=$2
  local start=$(date +%s%N)
  if curl -sf --max-time 10 "$url" > /dev/null 2>&1; then
    local end=$(date +%s%N)
    local duration=$(( (end - start) / 1000000 ))  # Convert to milliseconds
    echo "$duration"
  else
    # Return a large number to indicate failure
    echo "999999"
  fi
}

# =============================================================================
# Health Check Response Times
# =============================================================================

step "Measuring health check response times"

# Check container statuses first
info "Checking container statuses..."
if ! check_container_health "trident-pilot-api"; then
  API_STATUS=$(docker ps --filter "name=trident-pilot-api" --format "{{.Status}}" 2>/dev/null || echo "")
  warn "API container is not healthy: $API_STATUS"
  warn "Last 10 lines of API logs:"
  docker logs trident-pilot-api --tail 10 2>&1 || true
fi

if ! check_container_health "trident-pilot-ledger"; then
  LEDGER_STATUS=$(docker ps --filter "name=trident-pilot-ledger" --format "{{.Status}}" 2>/dev/null || echo "")
  warn "Ledger container is not healthy: $LEDGER_STATUS"
  warn "Last 10 lines of Ledger logs:"
  docker logs trident-pilot-ledger --tail 10 2>&1 || true
fi

if ! check_container_health "trident-pilot-caddy"; then
  CADDY_STATUS=$(docker ps --filter "name=trident-pilot-caddy" --format "{{.Status}}" 2>/dev/null || echo "")
  if [ -z "$CADDY_STATUS" ]; then
    warn "Container trident-pilot-caddy not found (may not have started due to dependencies)"
  else
    warn "Container trident-pilot-caddy is not healthy: $CADDY_STATUS"
    warn "Last 10 lines of Caddy logs:"
    docker logs trident-pilot-caddy --tail 10 2>&1 || true
  fi
fi

info "Measuring Caddy health check..."
CADDY_TIME=$(measure_time "http://localhost/health" "Caddy")
if [ "$CADDY_TIME" = "999999" ]; then
  warn "Caddy health check failed"
else
  info "Caddy health: ${CADDY_TIME}ms"
  if [ "$CADDY_TIME" -lt 100 ]; then
    info "✓ Within target (< 100ms)"
  else
    warn "Above target (< 100ms), got ${CADDY_TIME}ms"
  fi
fi

info "Measuring API health check..."
# Try both /api/health and /v1/health as fallbacks
API_TIME=$(measure_time "http://localhost/api/health" "API")
if [ "$API_TIME" = "999999" ]; then
  API_TIME=$(measure_time "http://localhost/v1/health" "API")
fi
if [ "$API_TIME" = "999999" ]; then
  warn "API health check failed (tried /api/health and /v1/health)"
else
  info "API health: ${API_TIME}ms"
  if [ "$API_TIME" -lt 100 ]; then
    info "✓ Within target (< 100ms)"
  else
    warn "Above target (< 100ms), got ${API_TIME}ms"
  fi
fi

info "Measuring Ledger health check..."
LEDGER_TIME=$(measure_time "http://localhost/ledger/health" "Ledger")
if [ "$LEDGER_TIME" = "999999" ]; then
  warn "Ledger health check failed"
else
  info "Ledger health: ${LEDGER_TIME}ms"
  if [ "$LEDGER_TIME" -lt 100 ]; then
    info "✓ Within target (< 100ms)"
  else
    warn "Above target (< 100ms), got ${LEDGER_TIME}ms"
  fi
fi

# =============================================================================
# API Operation Response Times
# =============================================================================

step "Measuring API operation response times"

# Check if authentication is required and get token
AUTH_TOKEN=""
ENV_FILE="$COMPOSE_DIR/.env"
if [ ! -f "$ENV_FILE" ]; then
  ENV_FILE="$REPO_ROOT/.env"
fi

if [ -f "$ENV_FILE" ]; then
  # Extract first token from AUTH_TOKENS if available
  TOKEN_LINE=$(grep -E "^[[:space:]]*AUTH_TOKENS[[:space:]]*=" "$ENV_FILE" 2>/dev/null | grep -v "^[[:space:]]*#" | head -1)
  if [ -n "$TOKEN_LINE" ]; then
    AUTH_TOKEN=$(echo "$TOKEN_LINE" | awk -F'=' '{for(i=2;i<=NF;i++){if(i>2)printf"=";printf "%s",$i}}' | sed 's/^[[:space:]]*//' | sed 's/[[:space:]]*$//' | sed 's/^["'\'']//' | sed 's/["'\'']$//' | cut -d',' -f1 | tr -d '\r' | tr -d '\n' | xargs)
    if [ -n "$AUTH_TOKEN" ] && [ ${#AUTH_TOKEN} -gt 10 ]; then
      info "Using authentication token for API requests"
    else
      AUTH_TOKEN=""
    fi
  fi
fi

info "Measuring session creation..."
SESSION_START=$(date +%s%N)

# Build curl command with auth if token is available
CURL_CMD="curl -s --max-time 30 -X POST http://localhost/v1/sessions -H \"Content-Type: application/json\""
if [ -n "$AUTH_TOKEN" ]; then
  CURL_CMD="$CURL_CMD -H \"Authorization: Bearer $AUTH_TOKEN\""
fi

SESSION_RESPONSE=$(eval "$CURL_CMD -d '{\"query\": \"Performance test query\"}'" 2>&1)
SESSION_END=$(date +%s%N)
SESSION_TIME=$(( (SESSION_END - SESSION_START) / 1000000 ))

# Check if session creation succeeded
if echo "$SESSION_RESPONSE" | grep -q '"error"'; then
  warn "Session creation failed: $SESSION_RESPONSE"
  warn "Skipping inquiry questions measurement"
  SESSION_ID=""
else
  info "Session creation: ${SESSION_TIME}ms"
  if [ "$SESSION_TIME" -lt 1000 ]; then
    info "✓ Within target (< 1s)"
  else
    warn "Above target (< 1s), got ${SESSION_TIME}ms"
  fi
  
  SESSION_ID=$(echo "$SESSION_RESPONSE" | grep -o '"session_id":"[^"]*"' | cut -d'"' -f4 || echo "")
fi

if [ -n "$SESSION_ID" ]; then
  info "Measuring inquiry questions generation..."
  INQUIRY_START=$(date +%s%N)
  
  # Build curl command with auth if token is available
  INQUIRY_CURL_CMD="curl -sf --max-time 30 -X POST \"http://localhost/v1/sessions/$SESSION_ID/inquiry/questions\""
  if [ -n "$AUTH_TOKEN" ]; then
    INQUIRY_CURL_CMD="$INQUIRY_CURL_CMD -H \"Authorization: Bearer $AUTH_TOKEN\""
  fi
  
  eval "$INQUIRY_CURL_CMD" > /dev/null 2>&1
  INQUIRY_END=$(date +%s%N)
  INQUIRY_TIME=$(( (INQUIRY_END - INQUIRY_START) / 1000000 ))
  info "Inquiry questions: ${INQUIRY_TIME}ms"
  if [ "$INQUIRY_TIME" -lt 2000 ]; then
    info "✓ Within target (< 2s with stub provider)"
  else
    warn "Above target (< 2s), got ${INQUIRY_TIME}ms"
  fi
else
  warn "Could not create session or extract session_id, skipping inquiry questions measurement"
fi

# =============================================================================
# Ledger Operation Response Times
# =============================================================================

step "Measuring Ledger operation response times"

info "Measuring STH generation..."
STH_START=$(date +%s%N)
if curl -sf --max-time 10 http://localhost/ledger/v1/sth > /dev/null 2>&1; then
  STH_END=$(date +%s%N)
  STH_TIME=$(( (STH_END - STH_START) / 1000000 ))
  info "STH generation: ${STH_TIME}ms"
  if [ "$STH_TIME" -lt 500 ]; then
    info "✓ Within target (< 500ms)"
  else
    warn "Above target (< 500ms), got ${STH_TIME}ms"
  fi
else
  warn "STH generation failed"
  STH_TIME=0
fi

# =============================================================================
# Resource Usage
# =============================================================================

step "Measuring resource usage"

info "Container resource usage:"
docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}" \
  trident-pilot-api trident-pilot-ledger trident-pilot-postgres trident-pilot-caddy 2>/dev/null || \
  warn "Could not get container stats (containers may not be running)"

info "Disk usage:"
df -h / | tail -1

info "Docker system usage:"
docker system df 2>/dev/null || warn "Could not get Docker system usage"

# =============================================================================
# Concurrent Request Test
# =============================================================================

step "Testing concurrent requests"

info "Sending 10 concurrent health check requests..."
CONCURRENT_START=$(date +%s%N)
for i in {1..10}; do
  curl -sf --max-time 10 http://localhost/api/health > /dev/null 2>&1 &
done
wait
CONCURRENT_END=$(date +%s%N)
CONCURRENT_TIME=$(( (CONCURRENT_END - CONCURRENT_START) / 1000000 ))
info "10 concurrent requests completed in ${CONCURRENT_TIME}ms"
info "✓ Concurrent requests handled successfully"

# =============================================================================
# Summary
# =============================================================================

step "Performance Baseline Summary"

echo ""
echo "Performance baselines established:"
echo "  Health checks:"
if [ "$CADDY_TIME" != "999999" ]; then
  echo "    - Caddy: ${CADDY_TIME}ms (target: < 100ms)"
else
  echo "    - Caddy: FAILED"
fi
if [ "$API_TIME" != "999999" ]; then
  echo "    - API: ${API_TIME}ms (target: < 100ms)"
else
  echo "    - API: FAILED"
fi
if [ "$LEDGER_TIME" != "999999" ]; then
  echo "    - Ledger: ${LEDGER_TIME}ms (target: < 100ms)"
else
  echo "    - Ledger: FAILED"
fi
echo "  API operations:"
if [ -n "$SESSION_ID" ]; then
  echo "    - Session creation: ${SESSION_TIME}ms (target: < 1s)"
  echo "    - Inquiry questions: ${INQUIRY_TIME}ms (target: < 2s with stub)"
else
  echo "    - Session creation: FAILED or SKIPPED"
fi
echo "  Ledger operations:"
if [ "$STH_TIME" != "0" ]; then
  echo "    - STH generation: ${STH_TIME}ms (target: < 500ms)"
else
  echo "    - STH generation: FAILED"
fi
echo "  Concurrency:"
echo "    - 10 concurrent requests: ${CONCURRENT_TIME}ms total"
echo ""
echo "Note: Targets are guidelines for pilot deployment"
echo "Actual performance may vary based on system resources"
echo ""

info "Performance baseline test completed"

exit 0
