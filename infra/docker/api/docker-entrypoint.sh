#!/bin/sh
set -euo pipefail

# Docker entrypoint script for Socratic Trident API
# Validates environment, runs migrations, and starts the server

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

  # Collect all validation errors for aggregated reporting
  local validation_errors=""

  # Always required
  if [ -z "${DATABASE_URL:-}" ]; then
    validation_errors="${validation_errors}DATABASE_URL is required but not set. "
  fi

  # Production-specific requirements
  if [ "$is_prod" = "true" ]; then
    info "Production mode detected - enforcing strict validation"

    # ALLOWED_ORIGINS is required in production
    if [ -z "${ALLOWED_ORIGINS:-}" ]; then
      validation_errors="${validation_errors}ALLOWED_ORIGINS is required in production. Set it to a comma-separated list of allowed origins. "
    fi

    # Safe auth posture: If AUTH_ENABLED is true, AUTH_TOKENS must be set
    if [ "${AUTH_ENABLED:-}" = "true" ]; then
      if [ -z "${AUTH_TOKENS:-}" ]; then
        validation_errors="${validation_errors}AUTH_ENABLED=true but AUTH_TOKENS is not set. Provide at least one token. "
      else
        # Validate tokens are not empty (POSIX-compliant)
        # Check if AUTH_TOKENS contains at least one non-whitespace character
        local trimmed_tokens=$(echo "${AUTH_TOKENS}" | tr -d '[:space:]')
        if [ -z "$trimmed_tokens" ]; then
          validation_errors="${validation_errors}AUTH_ENABLED=true but AUTH_TOKENS contains no valid tokens. Provide at least one non-empty token. "
        else
          # Count tokens (simple comma-separated count)
          local token_count=1
          local remaining="${AUTH_TOKENS}"
          while echo "$remaining" | grep -q ','; do
            token_count=$((token_count + 1))
            remaining=$(echo "$remaining" | cut -d',' -f2-)
          done
          info "Authentication enabled with $token_count token(s)"
        fi
      fi
    fi

    # Validate dev keys are not used in production
    # Dev Key Detection Rule: Keys are rejected in production if they start with any of these prefixes:
    #   - dev_ (lowercase)
    #   - test_ (lowercase)
    #   - example_ (lowercase)
    #   - TEST_ (uppercase)
    #   - EXAMPLE_ (uppercase)
    # This ensures production deployments use properly generated API keys, not test/development keys.
    local dev_markers="dev_ test_ example_ TEST_ EXAMPLE_"
    local dev_key_errors=""
    
    for marker in $dev_markers; do
      if [ -n "${OPENAI_API_KEY:-}" ] && echo "${OPENAI_API_KEY}" | grep -q "^${marker}"; then
        dev_key_errors="${dev_key_errors}OPENAI_API_KEY contains dev key marker '${marker}' but NODE_ENV=production. "
      fi
      if [ -n "${ANTHROPIC_API_KEY:-}" ] && echo "${ANTHROPIC_API_KEY}" | grep -q "^${marker}"; then
        dev_key_errors="${dev_key_errors}ANTHROPIC_API_KEY contains dev key marker '${marker}' but NODE_ENV=production. "
      fi
      if [ -n "${TAVILY_API_KEY:-}" ] && echo "${TAVILY_API_KEY}" | grep -q "^${marker}"; then
        dev_key_errors="${dev_key_errors}TAVILY_API_KEY contains dev key marker '${marker}' but NODE_ENV=production. "
      fi
    done
    
    if [ -n "$dev_key_errors" ]; then
      validation_errors="${validation_errors}${dev_key_errors}Dev keys are only allowed in development/test environments. "
    fi
  else
    warn "Non-production mode (NODE_ENV=${NODE_ENV:-development}) - some validations are relaxed"
  fi

  # Report all validation errors at once (aggregated)
  if [ -n "$validation_errors" ]; then
    error "Environment validation failed: ${validation_errors}"
  fi

  info "Environment validation passed"
}

# =============================================================================
# Database Migrations
# =============================================================================

run_migrations() {
  local run_migrations="${RUN_MIGRATIONS:-true}"

  if [ "$run_migrations" != "true" ]; then
    info "Skipping database migrations (RUN_MIGRATIONS=false)"
    return 0
  fi

  info "Running database migrations..."

  cd /app/packages/db

  # Verify Prisma client is available (should be generated at build time)
  info "Verifying Prisma client setup..."
  if ! node -e "require.resolve('@prisma/client')" 2>/dev/null; then
    error "@prisma/client cannot be resolved. Ensure it was generated at build time."
  fi
  
  # Verify generated client exists
  if [ ! -d "/app/node_modules/.prisma/client" ] || [ ! -f "/app/node_modules/.prisma/client/index.js" ]; then
    error "Generated Prisma client not found at /app/node_modules/.prisma/client. Client must be generated at build time."
  fi
  
  info "✓ Prisma client verified"

  # Verify schema file exists
  if [ ! -f "./prisma/schema.prisma" ]; then
    error "Prisma schema not found at ./prisma/schema.prisma"
  fi
  
  info "✓ Prisma schema verified"

  # Verify Prisma CLI is available
  PRISMA_CLI=""
  if [ -f "/app/node_modules/prisma/build/index.js" ]; then
    PRISMA_CLI="/app/node_modules/prisma/build/index.js"
  elif [ -f "/app/node_modules/prisma/dist/index.js" ]; then
    PRISMA_CLI="/app/node_modules/prisma/dist/index.js"
  else
    error "Prisma CLI not found. Expected at /app/node_modules/prisma/build/index.js or dist/index.js"
  fi
  
  info "✓ Prisma CLI found at: $PRISMA_CLI"

  # Set NODE_PATH to help with module resolution
  export NODE_PATH="/app/node_modules:${NODE_PATH:-}"

  # Run migrations using Prisma CLI directly
  info "Deploying database migrations..."
  if ! node "$PRISMA_CLI" migrate deploy --schema=./prisma/schema.prisma; then
    error "Database migration failed. Check the error above for details."
  fi

  info "✓ Database migrations completed successfully"
  cd /app
}

# =============================================================================
# Start Server
# =============================================================================

start_server() {
  info "Starting API server..."

  # Change to API directory
  cd /app/apps/api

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
      run_migrations
      start_server
      ;;
    migrate)
      validate_env
      run_migrations
      ;;
    validate)
      validate_env
      info "Environment validation passed - ready to start"
      ;;
    *)
      error "Unknown command: $1. Supported commands: start, migrate, validate"
      ;;
  esac
}

main "$@"
