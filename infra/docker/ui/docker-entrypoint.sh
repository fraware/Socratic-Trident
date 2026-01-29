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

# Helper function to escape JSON strings (handles quotes, backslashes, newlines)
json_escape() {
  echo "$1" | sed 's/\\/\\\\/g' | sed 's/"/\\"/g' | sed 's/\n/\\n/g' | sed 's/\r/\\r/g' | sed 's/\t/\\t/g'
}

generate_config() {
  local config_path="/usr/share/nginx/html/config.json"
  
  info "Generating runtime configuration from environment variables..."

  # Build config.json from environment variables
  # Support both VITE_ prefixed (for backward compatibility) and non-prefixed (for runtime clarity)
  # Non-prefixed takes precedence if both are set
  # Only include fields that are set (don't include null/empty values)
  local config="{"

  # API Base URL (support both TRIDENT_API_BASE_URL and VITE_TRIDENT_API_BASE_URL)
  local api_base_url="${TRIDENT_API_BASE_URL:-${VITE_TRIDENT_API_BASE_URL:-}}"
  if [ -n "$api_base_url" ]; then
    local escaped_url=$(json_escape "$api_base_url")
    config="${config}\"apiBaseUrl\":\"${escaped_url}\","
  fi

  # Ledger Base URL (support both TRIDENT_LEDGER_BASE_URL and VITE_TRIDENT_LEDGER_BASE_URL)
  local ledger_base_url="${TRIDENT_LEDGER_BASE_URL:-${VITE_TRIDENT_LEDGER_BASE_URL:-}}"
  if [ -n "$ledger_base_url" ]; then
    local escaped_url=$(json_escape "$ledger_base_url")
    config="${config}\"ledgerBaseUrl\":\"${escaped_url}\","
  fi

  # Auth Token (optional, for runtime injection)
  # Support both TRIDENT_AUTH_TOKEN and VITE_TRIDENT_AUTH_TOKEN
  local auth_token="${TRIDENT_AUTH_TOKEN:-${VITE_TRIDENT_AUTH_TOKEN:-}}"
  if [ -n "$auth_token" ]; then
    local escaped_token=$(json_escape "$auth_token")
    config="${config}\"authToken\":\"${escaped_token}\","
  fi

  # Debug Panel (support both ENABLE_DEBUG_PANEL and VITE_ENABLE_DEBUG_PANEL)
  local enable_debug="${ENABLE_DEBUG_PANEL:-${VITE_ENABLE_DEBUG_PANEL:-}}"
  if [ -n "$enable_debug" ]; then
    local debug_panel="false"
    if [ "$enable_debug" = "true" ]; then
      debug_panel="true"
    fi
    config="${config}\"enableDebugPanel\":${debug_panel},"
  fi

  # Local Cache (support both ENABLE_LOCAL_CACHE and VITE_ENABLE_LOCAL_CACHE)
  local enable_cache="${ENABLE_LOCAL_CACHE:-${VITE_ENABLE_LOCAL_CACHE:-}}"
  if [ -n "$enable_cache" ]; then
    local local_cache="true"
    if [ "$enable_cache" = "false" ]; then
      local_cache="false"
    fi
    config="${config}\"enableLocalCache\":${local_cache},"
  fi

  # Full Verifier (support both ENABLE_FULL_VERIFIER and VITE_ENABLE_FULL_VERIFIER)
  local enable_verifier="${ENABLE_FULL_VERIFIER:-${VITE_ENABLE_FULL_VERIFIER:-}}"
  if [ -n "$enable_verifier" ]; then
    local full_verifier="true"
    if [ "$enable_verifier" = "false" ]; then
      full_verifier="false"
    fi
    config="${config}\"enableFullVerifier\":${full_verifier},"
  fi

  # Verifier Public Key (support both VERIFIER_PUBLIC_KEY and VITE_VERIFIER_PUBLIC_KEY)
  local verifier_key="${VERIFIER_PUBLIC_KEY:-${VITE_VERIFIER_PUBLIC_KEY:-}}"
  if [ -n "$verifier_key" ]; then
    local escaped_key=$(json_escape "$verifier_key")
    config="${config}\"verifierPublicKey\":\"${escaped_key}\","
  fi

  # Cache TTL (support both CACHE_TTL_MS and VITE_CACHE_TTL_MS)
  local cache_ttl="${CACHE_TTL_MS:-${VITE_CACHE_TTL_MS:-}}"
  if [ -n "$cache_ttl" ]; then
    config="${config}\"cacheTtlMs\":${cache_ttl},"
  fi

  # Request Timeout (support both REQUEST_TIMEOUT_MS and VITE_REQUEST_TIMEOUT_MS)
  local request_timeout="${REQUEST_TIMEOUT_MS:-${VITE_REQUEST_TIMEOUT_MS:-}}"
  if [ -n "$request_timeout" ]; then
    config="${config}\"requestTimeoutMs\":${request_timeout},"
  fi

  # Base Path (support both BASE_PATH and VITE_BASE_PATH)
  local base_path="${BASE_PATH:-${VITE_BASE_PATH:-}}"
  if [ -n "$base_path" ]; then
    local escaped_path=$(json_escape "$base_path")
    config="${config}\"basePath\":\"${escaped_path}\","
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
