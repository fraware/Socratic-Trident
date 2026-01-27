#!/bin/sh
set -euo pipefail

# Docker entrypoint script for Socratic Trident UI
# Generates runtime config.json from environment variables and starts nginx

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
# Generate Runtime Config
# =============================================================================

generate_config() {
  local config_path="/usr/share/nginx/html/config.json"
  
  info "Generating runtime configuration from environment variables..."

  # Build config.json from environment variables
  # Only include fields that are set (don't include null/empty values)
  local config="{"

  # API Base URL
  if [ -n "${VITE_TRIDENT_API_BASE_URL:-}" ]; then
    config="${config}\"apiBaseUrl\":\"${VITE_TRIDENT_API_BASE_URL}\","
  fi

  # Ledger Base URL
  if [ -n "${VITE_TRIDENT_LEDGER_BASE_URL:-}" ]; then
    config="${config}\"ledgerBaseUrl\":\"${VITE_TRIDENT_LEDGER_BASE_URL}\","
  fi

  # Auth Token (optional, for runtime injection)
  if [ -n "${VITE_TRIDENT_AUTH_TOKEN:-}" ]; then
    config="${config}\"authToken\":\"${VITE_TRIDENT_AUTH_TOKEN}\","
  fi

  # Debug Panel
  if [ -n "${VITE_ENABLE_DEBUG_PANEL:-}" ]; then
    local debug_panel="false"
    if [ "${VITE_ENABLE_DEBUG_PANEL}" = "true" ]; then
      debug_panel="true"
    fi
    config="${config}\"enableDebugPanel\":${debug_panel},"
  fi

  # Local Cache
  if [ -n "${VITE_ENABLE_LOCAL_CACHE:-}" ]; then
    local local_cache="true"
    if [ "${VITE_ENABLE_LOCAL_CACHE}" = "false" ]; then
      local_cache="false"
    fi
    config="${config}\"enableLocalCache\":${local_cache},"
  fi

  # Full Verifier
  if [ -n "${VITE_ENABLE_FULL_VERIFIER:-}" ]; then
    local full_verifier="true"
    if [ "${VITE_ENABLE_FULL_VERIFIER}" = "false" ]; then
      full_verifier="false"
    fi
    config="${config}\"enableFullVerifier\":${full_verifier},"
  fi

  # Verifier Public Key
  if [ -n "${VITE_VERIFIER_PUBLIC_KEY:-}" ]; then
    config="${config}\"verifierPublicKey\":\"${VITE_VERIFIER_PUBLIC_KEY}\","
  fi

  # Cache TTL
  if [ -n "${VITE_CACHE_TTL_MS:-}" ]; then
    config="${config}\"cacheTtlMs\":${VITE_CACHE_TTL_MS},"
  fi

  # Request Timeout
  if [ -n "${VITE_REQUEST_TIMEOUT_MS:-}" ]; then
    config="${config}\"requestTimeoutMs\":${VITE_REQUEST_TIMEOUT_MS},"
  fi

  # Base Path
  if [ -n "${VITE_BASE_PATH:-}" ]; then
    config="${config}\"basePath\":\"${VITE_BASE_PATH}\","
  fi

  # Remove trailing comma and close JSON
  # Handle case where no fields were added (empty config)
  if [ "$config" = "{" ]; then
    config="{}"
  else
    config=$(echo "$config" | sed 's/,$//')
    config="${config}}"
  fi

  # Write config.json
  echo "$config" > "$config_path"
  
  # Validate JSON syntax (if jq is available, otherwise basic check)
  if command -v jq >/dev/null 2>&1; then
    if ! jq empty "$config_path" 2>/dev/null; then
      error "Generated config.json is not valid JSON"
    fi
  else
    # Basic validation: check it starts with { and ends with }
    if ! echo "$config" | grep -q "^{.*}$"; then
      error "Failed to generate valid config.json"
    fi
  fi

  info "Runtime configuration generated: $config_path"
  
  # Log config (without sensitive values)
  if command -v jq >/dev/null 2>&1; then
    info "Configuration:"
    jq 'with_entries(if .key == "authToken" then .value = "***REDACTED***" else . end)' "$config_path" | jq -r 'to_entries[] | "  \(.key): \(.value)"'
  else
    info "Configuration generated (use jq to view formatted JSON)"
  fi
}

# =============================================================================
# Start Nginx
# =============================================================================

start_nginx() {
  info "Starting nginx..."

  # Test nginx configuration
  if ! nginx -t; then
    error "Nginx configuration test failed"
  fi

  # Start nginx in foreground
  exec nginx -g "daemon off;"
}

# =============================================================================
# Main
# =============================================================================

main() {
  case "${1:-start}" in
    start)
      generate_config
      start_nginx
      ;;
    generate-config)
      generate_config
      info "Configuration generated - ready to start"
      ;;
    *)
      error "Unknown command: $1. Supported commands: start, generate-config"
      ;;
  esac
}

main "$@"
