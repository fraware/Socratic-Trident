#!/usr/bin/env bash
set -euo pipefail

# Deployment Validation Script
# Post-deployment validation for deployed Socratic Trident stack
#
# Usage:
#   ./scripts/test/validate-deployment.sh [base_url]
#
# Environment variables:
#   BASE_URL: Base URL for the deployment (default: http://localhost)
#   AUTH_TOKEN: Bearer token for authentication (optional)
#   SKIP_TLS: Skip TLS certificate validation (default: false)
#   SKIP_AUTH: Skip authentication tests (default: false)

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

error() {
  echo -e "${RED}✗ ERROR: $1${NC}" >&2
  ERRORS=$((ERRORS + 1))
}

warn() {
  echo -e "${YELLOW}⚠ WARN: $1${NC}" >&2
  WARNINGS=$((WARNINGS + 1))
}

info() {
  echo -e "${GREEN}✓${NC} $1"
}

step() {
  echo -e "\n${BLUE}==>${NC} $1"
}

# Initialize counters
ERRORS=0
WARNINGS=0

# Get script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# Determine base URL
BASE_URL="${1:-${BASE_URL:-http://localhost}}"
# Remove trailing slash
BASE_URL="${BASE_URL%/}"

echo -e "${GREEN}=== Deployment Validation ===${NC}\n"
echo "Base URL: $BASE_URL"
echo ""

# =============================================================================
# Helper Functions
# =============================================================================

# Make HTTP request
http_request() {
  local method="$1"
  local url="$2"
  local data="${3:-}"
  local headers="${4:-}"
  
  local curl_cmd="curl -s -w '\n%{http_code}' -X $method"
  
  # Add headers
  if [ -n "$headers" ]; then
    curl_cmd="$curl_cmd $headers"
  fi
  
  # Add authentication if provided
  if [ -n "${AUTH_TOKEN:-}" ]; then
    curl_cmd="$curl_cmd -H 'Authorization: Bearer $AUTH_TOKEN'"
  fi
  
  # Skip TLS verification if requested
  if [ "${SKIP_TLS:-false}" = "true" ]; then
    curl_cmd="$curl_cmd -k"
  fi
  
  # Add data for POST/PUT
  if [ -n "$data" ]; then
    curl_cmd="$curl_cmd -H 'Content-Type: application/json' -d '$data'"
  fi
  
  curl_cmd="$curl_cmd '$url'"
  
  eval "$curl_cmd"
}

# Check HTTP endpoint
check_endpoint() {
  local url="$1"
  local expected_status="${2:-200}"
  local description="${3:-$url}"
  
  local response=$(http_request "GET" "$url")
  local status_code=$(echo "$response" | tail -n1)
  local body=$(echo "$response" | head -n-1)
  
  if [ "$status_code" = "$expected_status" ]; then
    info "$description returned $status_code"
    return 0
  else
    error "$description returned $status_code (expected $expected_status)"
    return 1
  fi
}

# Check TLS certificate
check_tls() {
  local url="$1"
  
  if [[ ! "$url" =~ ^https:// ]]; then
    warn "URL is not HTTPS, skipping TLS check: $url"
    return 0
  fi
  
  if command -v openssl &> /dev/null; then
    local hostname=$(echo "$url" | sed -E 's|^https?://([^/]+).*|\1|')
    if echo | openssl s_client -connect "$hostname:443" -servername "$hostname" 2>/dev/null | grep -q "Verify return code: 0"; then
      info "TLS certificate is valid for $hostname"
      return 0
    else
      error "TLS certificate validation failed for $hostname"
      return 1
    fi
  else
    warn "openssl not available, skipping TLS certificate check"
    return 0
  fi
}

# =============================================================================
# Step 1: Health Endpoints
# =============================================================================

step "Step 1: Checking health endpoints"

# Caddy health
if check_endpoint "$BASE_URL/health" 200 "Caddy health endpoint"; then
  : # Success
else
  error "Caddy health check failed"
fi

# API health
if check_endpoint "$BASE_URL/api/health" 200 "API health endpoint"; then
  : # Success
else
  error "API health check failed"
fi

# Ledger health
if check_endpoint "$BASE_URL/ledger/health" 200 "Ledger health endpoint"; then
  : # Success
else
  error "Ledger health check failed"
fi

# =============================================================================
# Step 2: TLS Certificate Validation
# =============================================================================

if [ "${SKIP_TLS:-false}" != "true" ]; then
  step "Step 2: Validating TLS certificates"
  
  check_tls "$BASE_URL"
else
  warn "Skipping TLS certificate validation (SKIP_TLS=true)"
fi

# =============================================================================
# Step 3: API Endpoints
# =============================================================================

step "Step 3: Testing API endpoints"

# Test API version endpoint
API_VERSION_RESPONSE=$(http_request "GET" "$BASE_URL/v1/" 2>/dev/null || echo "")
if [ -n "$API_VERSION_RESPONSE" ]; then
  local status_code=$(echo "$API_VERSION_RESPONSE" | tail -n1)
  if [ "$status_code" = "200" ] || [ "$status_code" = "404" ]; then
    info "API endpoint is accessible (status: $status_code)"
  else
    error "API endpoint returned unexpected status: $status_code"
  fi
else
  error "API endpoint is not accessible"
fi

# =============================================================================
# Step 4: Ledger Endpoints
# =============================================================================

step "Step 4: Testing Ledger endpoints"

# Test ledger STH endpoint
LEDGER_STH_RESPONSE=$(http_request "GET" "$BASE_URL/ledger/v1/sth" 2>/dev/null || echo "")
if [ -n "$LEDGER_STH_RESPONSE" ]; then
  local status_code=$(echo "$LEDGER_STH_RESPONSE" | tail -n1)
  local body=$(echo "$LEDGER_STH_RESPONSE" | head -n-1)
  
  if [ "$status_code" = "200" ]; then
    info "Ledger STH endpoint is accessible"
    # Check if response contains expected fields
    if echo "$body" | grep -q "tree_size\|public_key\|timestamp"; then
      info "Ledger STH response contains expected fields"
    else
      warn "Ledger STH response may be missing expected fields"
    fi
  else
    error "Ledger STH endpoint returned status: $status_code"
  fi
else
  error "Ledger STH endpoint is not accessible"
fi

# =============================================================================
# Step 5: UI Accessibility
# =============================================================================

step "Step 5: Checking UI accessibility"

UI_RESPONSE=$(http_request "GET" "$BASE_URL/" 2>/dev/null || echo "")
if [ -n "$UI_RESPONSE" ]; then
  local status_code=$(echo "$UI_RESPONSE" | tail -n1)
  local body=$(echo "$UI_RESPONSE" | head -n-1)
  
  if [ "$status_code" = "200" ]; then
    info "UI is accessible"
    # Check if it's HTML
    if echo "$body" | grep -qi "<!DOCTYPE html\|<html"; then
      info "UI returns HTML content"
    else
      warn "UI response may not be HTML"
    fi
  else
    error "UI returned status: $status_code"
  fi
else
  error "UI is not accessible"
fi

# Check config.json
CONFIG_RESPONSE=$(http_request "GET" "$BASE_URL/config.json" 2>/dev/null || echo "")
if [ -n "$CONFIG_RESPONSE" ]; then
  local status_code=$(echo "$CONFIG_RESPONSE" | tail -n1)
  if [ "$status_code" = "200" ]; then
    info "config.json is accessible"
  else
    warn "config.json returned status: $status_code (may be optional)"
  fi
fi

# =============================================================================
# Step 6: Full Workflow Test
# =============================================================================

step "Step 6: Testing full workflow (session creation)"

# Create a session
SESSION_DATA='{"query":"Test deployment validation"}'
SESSION_RESPONSE=$(http_request "POST" "$BASE_URL/v1/sessions" "$SESSION_DATA" 2>/dev/null || echo "")

if [ -n "$SESSION_RESPONSE" ]; then
  local status_code=$(echo "$SESSION_RESPONSE" | tail -n1)
  local body=$(echo "$SESSION_RESPONSE" | head -n-1)
  
  if [ "$status_code" = "200" ] || [ "$status_code" = "201" ]; then
    info "Session creation successful (status: $status_code)"
    
    # Extract session ID if possible
    if echo "$body" | grep -q "session_id\|id"; then
      info "Session response contains session identifier"
    fi
  elif [ "$status_code" = "401" ] || [ "$status_code" = "403" ]; then
    warn "Session creation requires authentication (status: $status_code)"
    if [ "${SKIP_AUTH:-false}" = "true" ]; then
      info "Authentication test skipped as requested"
    else
      warn "Consider providing AUTH_TOKEN environment variable for full testing"
    fi
  else
    error "Session creation failed (status: $status_code)"
  fi
else
  error "Session creation endpoint is not accessible"
fi

# =============================================================================
# Step 7: CORS Headers
# =============================================================================

step "Step 7: Checking CORS headers"

CORS_RESPONSE=$(curl -s -I -X OPTIONS -H "Origin: https://example.com" -H "Access-Control-Request-Method: GET" "$BASE_URL/v1/" 2>/dev/null || echo "")

if [ -n "$CORS_RESPONSE" ]; then
  if echo "$CORS_RESPONSE" | grep -qi "access-control-allow-origin"; then
    info "CORS headers are present"
  else
    warn "CORS headers may be missing"
  fi
else
  warn "Could not check CORS headers"
fi

# =============================================================================
# Step 8: Authentication (if enabled)
# =============================================================================

if [ "${SKIP_AUTH:-false}" != "true" ] && [ -n "${AUTH_TOKEN:-}" ]; then
  step "Step 8: Testing authentication"
  
  # Test authenticated request
  AUTH_RESPONSE=$(http_request "GET" "$BASE_URL/v1/sessions" "" "-H 'Authorization: Bearer $AUTH_TOKEN'" 2>/dev/null || echo "")
  
  if [ -n "$AUTH_RESPONSE" ]; then
    local status_code=$(echo "$AUTH_RESPONSE" | tail -n1)
    if [ "$status_code" = "200" ] || [ "$status_code" = "404" ]; then
      info "Authenticated request successful (status: $status_code)"
    else
      error "Authenticated request failed (status: $status_code)"
    fi
  else
    error "Authenticated request endpoint is not accessible"
  fi
  
  # Test unauthenticated request (should fail if auth is enabled)
  UNAUTH_RESPONSE=$(http_request "GET" "$BASE_URL/v1/sessions" "" 2>/dev/null || echo "")
  if [ -n "$UNAUTH_RESPONSE" ]; then
    local status_code=$(echo "$UNAUTH_RESPONSE" | tail -n1)
    if [ "$status_code" = "401" ] || [ "$status_code" = "403" ]; then
      info "Unauthenticated request correctly rejected (status: $status_code)"
    elif [ "$status_code" = "200" ]; then
      warn "Unauthenticated request succeeded - authentication may not be enabled"
    fi
  fi
else
  info "Skipping authentication tests (SKIP_AUTH=true or AUTH_TOKEN not set)"
fi

# =============================================================================
# Summary
# =============================================================================

echo ""
echo -e "${BLUE}=== Deployment Validation Summary ===${NC}"
echo "Errors: $ERRORS"
echo "Warnings: $WARNINGS"
echo ""

if [ $ERRORS -eq 0 ] && [ $WARNINGS -eq 0 ]; then
  info "All deployment validation checks passed"
  echo ""
  echo "The deployment appears to be healthy and functional."
  exit 0
elif [ $ERRORS -eq 0 ]; then
  warn "Deployment validation completed with warnings"
  echo ""
  echo "Review warnings above. Deployment may be functional, but issues should be addressed."
  exit 0
else
  error "Deployment validation failed with $ERRORS error(s)"
  echo ""
  echo "Fix errors above. The deployment may not be fully functional."
  exit 1
fi
