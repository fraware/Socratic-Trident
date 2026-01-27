#!/usr/bin/env bash
set -euo pipefail

# Environment Variable Validation Script
# Validates .env file before deployment
#
# Usage:
#   ./scripts/test/validate-env.sh [path/to/.env]
#
# Defaults to: infra/compose/.env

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

# Determine .env file path
ENV_FILE="${1:-$REPO_ROOT/infra/compose/.env}"

# Check if .env file exists
if [ ! -f "$ENV_FILE" ]; then
  error ".env file not found at: $ENV_FILE"
  exit 1
fi

echo -e "${GREEN}=== Environment Variable Validation ===${NC}\n"
echo "Validating: $ENV_FILE"
echo ""

# Source the .env file
set -a
source "$ENV_FILE"
set +a

# Determine environment mode
NODE_ENV="${NODE_ENV:-development}"
IS_PRODUCTION=false
if [ "$NODE_ENV" = "production" ]; then
  IS_PRODUCTION=true
  step "Production mode detected - enforcing strict validation"
else
  step "Non-production mode (NODE_ENV=$NODE_ENV) - some validations relaxed"
fi

# =============================================================================
# Helper Functions
# =============================================================================

# Validate URL format
validate_url() {
  local url="$1"
  local name="$2"
  
  if [[ ! "$url" =~ ^https?:// ]]; then
    error "$name must be a valid URL starting with http:// or https://"
    return 1
  fi
  
  # In production, URLs should use HTTPS
  if [ "$IS_PRODUCTION" = "true" ] && [[ ! "$url" =~ ^https:// ]]; then
    error "$name must use HTTPS in production (found: $url)"
    return 1
  fi
  
  return 0
}

# Validate base64url format (Ed25519 keys)
validate_base64url() {
  local value="$1"
  local name="$2"
  
  # Base64url: A-Z, a-z, 0-9, -, _ (no padding)
  if [[ ! "$value" =~ ^[A-Za-z0-9_-]+$ ]]; then
    error "$name must be base64url-encoded (A-Z, a-z, 0-9, -, _ only, no padding)"
    return 1
  fi
  
  # Ed25519 keys should be 43 characters (32 bytes = 43 base64url chars)
  if [ ${#value} -ne 43 ]; then
    warn "$name length is ${#value} (expected 43 for Ed25519 key)"
  fi
  
  return 0
}

# Validate comma-separated list
validate_comma_separated() {
  local value="$1"
  local name="$2"
  
  if [ -z "$value" ]; then
    error "$name is empty"
    return 1
  fi
  
  # Check for empty entries
  if echo "$value" | grep -qE '^,|,,|,$'; then
    error "$name contains empty entries (double commas or trailing/leading commas)"
    return 1
  fi
  
  return 0
}

# Check for dev markers in production
check_dev_marker() {
  local value="$1"
  local name="$2"
  
  if [ "$IS_PRODUCTION" = "true" ] && [[ "$value" =~ ^dev_ ]]; then
    error "$name contains dev marker but NODE_ENV=production. Dev keys are only allowed in development/test environments."
    return 1
  fi
  
  return 0
}

# Validate PostgreSQL connection string
validate_postgres_url() {
  local url="$1"
  local name="$2"
  
  if [[ ! "$url" =~ ^postgresql:// ]]; then
    error "$name must be a PostgreSQL connection string starting with postgresql://"
    return 1
  fi
  
  # Extract components
  if [[ ! "$url" =~ postgresql://([^:]+):([^@]+)@([^:]+):([^/]+)/(.+) ]]; then
    error "$name must be in format: postgresql://user:password@host:port/database"
    return 1
  fi
  
  return 0
}

# =============================================================================
# Always Required Variables
# =============================================================================

step "Checking always-required variables"

# DATABASE_URL (always required)
if [ -z "${DATABASE_URL:-}" ]; then
  error "DATABASE_URL is required but not set"
else
  validate_postgres_url "$DATABASE_URL" "DATABASE_URL"
  info "DATABASE_URL is set"
fi

# =============================================================================
# Production-Only Requirements
# =============================================================================

if [ "$IS_PRODUCTION" = "true" ]; then
  step "Checking production-only requirements"
  
  # ALLOWED_ORIGINS (required in production)
  if [ -z "${ALLOWED_ORIGINS:-}" ]; then
    error "ALLOWED_ORIGINS is required in production but not set"
  else
    validate_comma_separated "$ALLOWED_ORIGINS" "ALLOWED_ORIGINS"
    # Validate each origin is a valid URL
    IFS=',' read -ra ORIGINS <<< "$ALLOWED_ORIGINS"
    for origin in "${ORIGINS[@]}"; do
      origin=$(echo "$origin" | xargs) # trim whitespace
      if [ -n "$origin" ]; then
        validate_url "$origin" "ALLOWED_ORIGINS entry"
        # In production, origins should use HTTPS
        if [[ ! "$origin" =~ ^https:// ]]; then
          error "ALLOWED_ORIGINS entry must use HTTPS in production: $origin"
        fi
      fi
    done
    info "ALLOWED_ORIGINS is set"
  fi
  
  # LEDGER_PUBKEY_ED25519 (required in production)
  if [ -z "${LEDGER_PUBKEY_ED25519:-}" ]; then
    error "LEDGER_PUBKEY_ED25519 is required in production but not set"
  else
    validate_base64url "$LEDGER_PUBKEY_ED25519" "LEDGER_PUBKEY_ED25519"
    check_dev_marker "$LEDGER_PUBKEY_ED25519" "LEDGER_PUBKEY_ED25519"
    info "LEDGER_PUBKEY_ED25519 is set"
  fi
  
  # LEDGER_SECRETKEY_ED25519 (required in production)
  if [ -z "${LEDGER_SECRETKEY_ED25519:-}" ]; then
    error "LEDGER_SECRETKEY_ED25519 is required in production but not set"
  else
    validate_base64url "$LEDGER_SECRETKEY_ED25519" "LEDGER_SECRETKEY_ED25519"
    check_dev_marker "$LEDGER_SECRETKEY_ED25519" "LEDGER_SECRETKEY_ED25519"
    info "LEDGER_SECRETKEY_ED25519 is set"
  fi
fi

# =============================================================================
# Conditional Requirements
# =============================================================================

step "Checking conditional requirements"

# AUTH_TOKENS (required if AUTH_ENABLED=true)
if [ "${AUTH_ENABLED:-false}" = "true" ]; then
  if [ -z "${AUTH_TOKENS:-}" ]; then
    error "AUTH_ENABLED=true but AUTH_TOKENS is not set"
  else
    validate_comma_separated "$AUTH_TOKENS" "AUTH_TOKENS"
    # Check for non-empty tokens
    IFS=',' read -ra TOKENS <<< "$AUTH_TOKENS"
    local token_count=0
    for token in "${TOKENS[@]}"; do
      token=$(echo "$token" | xargs) # trim whitespace
      if [ -n "$token" ]; then
        token_count=$((token_count + 1))
      fi
    done
    if [ $token_count -eq 0 ]; then
      error "AUTH_TOKENS must contain at least one non-empty token when AUTH_ENABLED=true"
    else
      info "AUTH_TOKENS contains $token_count token(s)"
    fi
  fi
fi

# =============================================================================
# Optional Variables with Format Validation
# =============================================================================

step "Validating optional variable formats"

# TRIDENT_API_BASE_URL
if [ -n "${TRIDENT_API_BASE_URL:-}" ]; then
  validate_url "$TRIDENT_API_BASE_URL" "TRIDENT_API_BASE_URL"
  info "TRIDENT_API_BASE_URL format is valid"
fi

# TRIDENT_LEDGER_BASE_URL
if [ -n "${TRIDENT_LEDGER_BASE_URL:-}" ]; then
  validate_url "$TRIDENT_LEDGER_BASE_URL" "TRIDENT_LEDGER_BASE_URL"
  info "TRIDENT_LEDGER_BASE_URL format is valid"
fi

# VITE_TRIDENT_API_BASE_URL
if [ -n "${VITE_TRIDENT_API_BASE_URL:-}" ]; then
  validate_url "$VITE_TRIDENT_API_BASE_URL" "VITE_TRIDENT_API_BASE_URL"
  info "VITE_TRIDENT_API_BASE_URL format is valid"
fi

# VITE_TRIDENT_LEDGER_BASE_URL
if [ -n "${VITE_TRIDENT_LEDGER_BASE_URL:-}" ]; then
  validate_url "$VITE_TRIDENT_LEDGER_BASE_URL" "VITE_TRIDENT_LEDGER_BASE_URL"
  info "VITE_TRIDENT_LEDGER_BASE_URL format is valid"
fi

# API Keys (check for dev markers in production)
if [ -n "${OPENAI_API_KEY:-}" ]; then
  check_dev_marker "$OPENAI_API_KEY" "OPENAI_API_KEY"
fi

if [ -n "${ANTHROPIC_API_KEY:-}" ]; then
  check_dev_marker "$ANTHROPIC_API_KEY" "ANTHROPIC_API_KEY"
fi

if [ -n "${TAVILY_API_KEY:-}" ]; then
  check_dev_marker "$TAVILY_API_KEY" "TAVILY_API_KEY"
fi

# =============================================================================
# Cross-Service URL Consistency Checks
# =============================================================================

step "Checking cross-service URL consistency"

# In production with single-origin routing, URLs should be consistent
if [ "$IS_PRODUCTION" = "true" ] && [ -n "${ALLOWED_ORIGINS:-}" ]; then
  # Get first origin (primary origin)
  PRIMARY_ORIGIN=$(echo "$ALLOWED_ORIGINS" | cut -d',' -f1 | xargs)
  
  # Check TRIDENT_API_BASE_URL matches primary origin
  if [ -n "${TRIDENT_API_BASE_URL:-}" ]; then
    if [ "$TRIDENT_API_BASE_URL" != "$PRIMARY_ORIGIN" ]; then
      warn "TRIDENT_API_BASE_URL ($TRIDENT_API_BASE_URL) does not match primary ALLOWED_ORIGINS ($PRIMARY_ORIGIN). With single-origin routing, they should match."
    fi
  fi
  
  # Check TRIDENT_LEDGER_BASE_URL matches primary origin
  if [ -n "${TRIDENT_LEDGER_BASE_URL:-}" ]; then
    if [ "$TRIDENT_LEDGER_BASE_URL" != "$PRIMARY_ORIGIN" ]; then
      warn "TRIDENT_LEDGER_BASE_URL ($TRIDENT_LEDGER_BASE_URL) does not match primary ALLOWED_ORIGINS ($PRIMARY_ORIGIN). With single-origin routing, they should match."
    fi
  fi
fi

# =============================================================================
# Summary
# =============================================================================

echo ""
echo -e "${BLUE}=== Validation Summary ===${NC}"
echo "Errors: $ERRORS"
echo "Warnings: $WARNINGS"
echo ""

if [ $ERRORS -eq 0 ] && [ $WARNINGS -eq 0 ]; then
  info "All environment variables validated successfully"
  exit 0
elif [ $ERRORS -eq 0 ]; then
  warn "Validation completed with warnings (non-blocking)"
  exit 0
else
  error "Validation failed with $ERRORS error(s)"
  exit 1
fi
