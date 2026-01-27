#!/bin/bash
set -euo pipefail

# Generate Ed25519 key pair for Socratic Trident
# Outputs base64url-encoded keys in environment variable format
#
# Usage:
#   ./infra/scripts/gen_keys_ed25519.sh
#   ./infra/scripts/gen_keys_ed25519.sh > keys.txt
#   sudo ./infra/scripts/gen_keys_ed25519.sh | sudo tee -a /etc/socratic-trident/secrets.env

# Colors for output (only for stderr, never for keys)
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

error() {
  echo -e "${RED}ERROR: $1${NC}" >&2
  exit 1
}

warn() {
  echo -e "${YELLOW}WARN: $1${NC}" >&2
}

info() {
  echo -e "${GREEN}INFO:${NC} $1" >&2
}

# Check for required tools
check_dependencies() {
  local missing=()
  
  # Check for Node.js (for key generation)
  if ! command -v node &> /dev/null; then
    missing+=("node")
  fi
  
  # Check for pnpm (for package execution)
  if ! command -v pnpm &> /dev/null; then
    missing+=("pnpm")
  fi
  
  if [ ${#missing[@]} -gt 0 ]; then
    error "Missing required tools: ${missing[*]}. Please install Node.js and pnpm."
  fi
}

# Generate Ed25519 key pair using the canonical package
# Uses tweetnacl (cryptographically secure random number generator)
generate_key_pair() {
  local script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  local repo_root="$(cd "$script_dir/../.." && pwd)"
  local canonical_dir="$repo_root/packages/canonical"
  
  # Check if canonical package exists
  if [ ! -d "$canonical_dir" ]; then
    error "Canonical package not found at $canonical_dir. Run from repository root."
  fi
  
  # Check if package is built
  if [ ! -f "$canonical_dir/dist/ed25519.js" ] && [ ! -f "$canonical_dir/src/ed25519.ts" ]; then
    warn "Canonical package may not be built. Attempting to build..."
    cd "$repo_root"
    pnpm --filter @trident/canonical build || warn "Build failed, trying to use TypeScript directly"
  fi
  
  # Generate keys using Node.js/TypeScript
  # This uses tweetnacl which uses crypto.getRandomValues() (secure)
  cd "$canonical_dir"
  
  # Use tsx directly (handles both built and source, ES modules and CommonJS)
  # This is more reliable than trying to use node with require() or dynamic import
  if command -v tsx &> /dev/null; then
    # Try built version first, fallback to source
    if [ -f "dist/ed25519.js" ]; then
      tsx -e "
        import { ed25519GenerateKeyPair } from './dist/ed25519.js';
        const kp = ed25519GenerateKeyPair();
        console.log('LEDGER_PUBKEY_ED25519=' + kp.publicKeyB64u);
        console.log('LEDGER_SECRETKEY_ED25519=' + kp.secretKeyB64u);
      "
    else
      tsx -e "
        import { ed25519GenerateKeyPair } from './src/ed25519.js';
        const kp = ed25519GenerateKeyPair();
        console.log('LEDGER_PUBKEY_ED25519=' + kp.publicKeyB64u);
        console.log('LEDGER_SECRETKEY_ED25519=' + kp.secretKeyB64u);
      "
    fi
  else
    # Fallback: try with pnpm exec tsx
    if [ -f "dist/ed25519.js" ]; then
      pnpm exec tsx -e "
        import { ed25519GenerateKeyPair } from './dist/ed25519.js';
        const kp = ed25519GenerateKeyPair();
        console.log('LEDGER_PUBKEY_ED25519=' + kp.publicKeyB64u);
        console.log('LEDGER_SECRETKEY_ED25519=' + kp.secretKeyB64u);
      "
    else
      pnpm exec tsx -e "
        import { ed25519GenerateKeyPair } from './src/ed25519.js';
        const kp = ed25519GenerateKeyPair();
        console.log('LEDGER_PUBKEY_ED25519=' + kp.publicKeyB64u);
        console.log('LEDGER_SECRETKEY_ED25519=' + kp.secretKeyB64u);
      "
    fi
  fi
}

# Validate key format (base64url, no padding)
validate_key_format() {
  local key="$1"
  local key_name="$2"
  
  # Check for base64url characters only (A-Z, a-z, 0-9, -, _)
  if ! echo "$key" | grep -qE '^[A-Za-z0-9_-]+$'; then
    error "$key_name contains invalid characters (must be base64url)"
  fi
  
  # Check length (Ed25519 public key: 32 bytes = 43 base64url chars)
  # Secret key: 64 bytes = 86 base64url chars (or 32 bytes = 43 chars for seed)
  local len=${#key}
  if [ "$key_name" = "LEDGER_PUBKEY_ED25519" ]; then
    if [ "$len" -ne 43 ]; then
      error "$key_name has invalid length: $len (expected 43 for Ed25519 public key)"
    fi
  elif [ "$key_name" = "LEDGER_SECRETKEY_ED25519" ]; then
    # Ed25519 secret key can be 32 bytes (seed) or 64 bytes (seed + public key)
    # tweetnacl uses 64 bytes, so base64url is 86 chars (or 88 with padding, but we strip it)
    if [ "$len" -ne 86 ] && [ "$len" -ne 43 ]; then
      warn "$key_name has length $len (expected 86 or 43 for Ed25519 secret key)"
    fi
  fi
}

# Main execution
main() {
  # Check dependencies
  check_dependencies
  
  # Generate key pair
  info "Generating Ed25519 key pair using secure random number generator..."
  local output
  output=$(generate_key_pair)
  
  if [ -z "$output" ]; then
    error "Key generation failed"
  fi
  
  # Extract keys from output
  local pubkey_line
  local seckey_line
  pubkey_line=$(echo "$output" | grep "^LEDGER_PUBKEY_ED25519=")
  seckey_line=$(echo "$output" | grep "^LEDGER_SECRETKEY_ED25519=")
  
  if [ -z "$pubkey_line" ] || [ -z "$seckey_line" ]; then
    error "Key generation output format invalid"
  fi
  
  # Extract key values (everything after =)
  local pubkey="${pubkey_line#LEDGER_PUBKEY_ED25519=}"
  local seckey="${seckey_line#LEDGER_SECRETKEY_ED25519=}"
  
  # Validate key format
  validate_key_format "$pubkey" "LEDGER_PUBKEY_ED25519"
  validate_key_format "$seckey" "LEDGER_SECRETKEY_ED25519"
  
  # Output keys to stdout (for redirection)
  # Never output to stderr to avoid logging secrets
  echo "# Ed25519 Keys for Socratic Trident"
  echo "# Generated: $(date -u +"%Y-%m-%d %H:%M:%S UTC")"
  echo "# NEVER COMMIT THIS FILE TO VERSION CONTROL"
  echo ""
  echo "$pubkey_line"
  echo "$seckey_line"
  
  # Success message to stderr (not stdout)
  info "Keys generated successfully" >&2
  info "Public key length: ${#pubkey} characters" >&2
  info "Secret key length: ${#seckey} characters" >&2
  warn "SECURITY: Never commit these keys to version control" >&2
  warn "SECURITY: Never paste these keys in issues, PRs, or chat" >&2
}

# Run main function
main "$@"
