#!/bin/sh
set -euo pipefail

# Docker entrypoint script for Socratic Trident Ledger
# Validates environment, ensures log directory exists, and starts the server

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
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

# =============================================================================
# Environment Validation
# =============================================================================

validate_env() {
  local is_prod=false
  if [ "${NODE_ENV:-}" = "production" ]; then
    is_prod=true
  fi

  info "Validating environment variables..."

  # Production-specific requirements
  if [ "$is_prod" = "true" ]; then
    info "Production mode detected - enforcing strict validation"

    # LEDGER keys are REQUIRED in production
    if [ -z "${LEDGER_PUBKEY_ED25519:-}" ]; then
      error "LEDGER_PUBKEY_ED25519 is required in production but not set. Generate keys using: ./infra/scripts/gen_keys_ed25519.sh"
    fi

    if [ -z "${LEDGER_SECRETKEY_ED25519:-}" ]; then
      error "LEDGER_SECRETKEY_ED25519 is required in production but not set. Generate keys using: ./infra/scripts/gen_keys_ed25519.sh"
    fi

    # Validate keys are not dev keys (check for dev markers)
    # Dev Key Detection Rule: Keys are rejected in production if they start with any of these prefixes:
    #   - dev_ (lowercase)
    #   - test_ (lowercase)
    #   - example_ (lowercase)
    #   - TEST_ (uppercase)
    #   - EXAMPLE_ (uppercase)
    # This ensures production deployments use properly generated Ed25519 keys, not test/development keys.
    local dev_markers="dev_ test_ example_ TEST_ EXAMPLE_"
    for marker in $dev_markers; do
      if echo "${LEDGER_PUBKEY_ED25519}" | grep -q "^${marker}"; then
        error "LEDGER_PUBKEY_ED25519 contains dev key marker '${marker}' but NODE_ENV=production. Dev keys are only allowed in development/test environments."
      fi
      if echo "${LEDGER_SECRETKEY_ED25519}" | grep -q "^${marker}"; then
        error "LEDGER_SECRETKEY_ED25519 contains dev key marker '${marker}' but NODE_ENV=production. Dev keys are only allowed in development/test environments."
      fi
    done
    
    # Validate key format (base64url: A-Z, a-z, 0-9, -, _)
    if ! echo "${LEDGER_PUBKEY_ED25519}" | grep -qE '^[A-Za-z0-9_-]+$'; then
      error "LEDGER_PUBKEY_ED25519 has invalid format (must be base64url-encoded)"
    fi
    
    if ! echo "${LEDGER_SECRETKEY_ED25519}" | grep -qE '^[A-Za-z0-9_-]+$'; then
      error "LEDGER_SECRETKEY_ED25519 has invalid format (must be base64url-encoded)"
    fi
    
    # Never log actual key values - only confirm presence
    info "LEDGER_PUBKEY_ED25519 is set (format validated)"
    info "LEDGER_SECRETKEY_ED25519 is set (format validated)"

    # ALLOWED_ORIGINS is required in production
    if [ -z "${ALLOWED_ORIGINS:-}" ]; then
      error "ALLOWED_ORIGINS is required in production. Set it to a comma-separated list of allowed origins."
    fi

    info "Production validation passed - ledger keys and CORS configured"
  else
    warn "Non-production mode (NODE_ENV=${NODE_ENV:-development}) - using auto-generated dev keys if not provided"
  fi

  info "Environment validation passed"
}

# =============================================================================
# Log Directory Setup
# =============================================================================

setup_log_directory() {
  local log_path="${LEDGER_LOG_PATH:-/app/data/log.jsonl}"
  local log_dir=$(dirname "$log_path")

  info "Setting up ledger log directory..."

  # Create log directory if it doesn't exist
  if [ ! -d "$log_dir" ]; then
    info "Creating log directory: $log_dir"
    mkdir -p "$log_dir"
  fi

  # Ensure log directory is writable
  if [ ! -w "$log_dir" ]; then
    error "Log directory is not writable: $log_dir. Check volume mount permissions."
  fi

  info "Log directory ready: $log_dir"
  info "Log file path: $log_path"
}

# =============================================================================
# Start Server
# =============================================================================

start_server() {
  info "Starting Ledger server..."

  # Change to Ledger directory
  cd /app/apps/ledger

  # Start the server
  exec node dist/server.js
}

# =============================================================================
# Main
# =============================================================================

main() {
  case "${1:-start}" in
    start)
      validate_env
      setup_log_directory
      start_server
      ;;
    validate)
      validate_env
      setup_log_directory
      info "Environment validation passed - ready to start"
      ;;
    *)
      error "Unknown command: $1. Supported commands: start, validate"
      ;;
  esac
}

main "$@"
