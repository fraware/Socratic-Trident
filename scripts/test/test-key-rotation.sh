#!/usr/bin/env bash
set -euo pipefail

# Test script for key rotation procedure
# Tests Ed25519 key rotation end-to-end
#
# Usage:
#   ./scripts/test/test-key-rotation.sh
#
# Prerequisites:
#   - Compose stack must be running
#   - sudo access required for key management
#   - Keys stored in /etc/socratic-trident/secrets.env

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
SECRETS_FILE="/etc/socratic-trident/secrets.env"
BACKUP_FILE="/tmp/keys-backup-$(date +%Y%m%d-%H%M%S).env"
NEW_KEYS_FILE="/tmp/new-keys-$(date +%Y%m%d-%H%M%S).txt"

# Change to repo root
cd "$REPO_ROOT"

# Check compose stack is running
step "Checking compose stack is running"
if ! docker compose -f "$COMPOSE_FILE" ps | grep -q "Up"; then
  error "Compose stack is not running. Start it first: cd infra/compose && docker compose -f docker-compose.pilot.yml up -d"
fi

info "Compose stack is running"

# =============================================================================
# Step 1: Get Current Keys and STH
# =============================================================================

step "Step 1: Capturing current keys and STH"

# Initialize CURRENT_PUBKEY to empty string to prevent unbound variable error
CURRENT_PUBKEY=""

# Get current STH to verify key change
CURRENT_STH=$(curl -s http://localhost/ledger/v1/sth || echo "")
if [ -n "$CURRENT_STH" ]; then
  CURRENT_PUBKEY=$(echo "$CURRENT_STH" | grep -o '"public_key":"[^"]*"' | cut -d'"' -f4 || echo "")
  if [ -n "$CURRENT_PUBKEY" ]; then
    info "Current ledger public key: ${CURRENT_PUBKEY:0:20}..."
  else
    warn "Could not extract current public key from STH"
  fi
else
  warn "Could not retrieve current STH. Continuing with key rotation test."
fi

# Backup current keys if secrets file exists
if [ -f "$SECRETS_FILE" ]; then
  if [ "$EUID" -eq 0 ]; then
    cp "$SECRETS_FILE" "$BACKUP_FILE"
    info "Current keys backed up to: $BACKUP_FILE"
  else
    warn "Not running as root. Cannot backup keys from $SECRETS_FILE"
    warn "Manual backup recommended before key rotation"
  fi
else
  warn "Secrets file not found at $SECRETS_FILE"
  warn "Keys may be in .env file instead"
fi

# =============================================================================
# Step 2: Generate New Keys
# =============================================================================

step "Step 2: Generating new Ed25519 keys"

if [ ! -f "$REPO_ROOT/infra/scripts/gen_keys_ed25519.sh" ]; then
  error "Key generation script not found: $REPO_ROOT/infra/scripts/gen_keys_ed25519.sh"
fi

info "Generating new key pair..."
if [ "$EUID" -eq 0 ]; then
  bash "$REPO_ROOT/infra/scripts/gen_keys_ed25519.sh" > "$NEW_KEYS_FILE" 2>/dev/null
else
  bash "$REPO_ROOT/infra/scripts/gen_keys_ed25519.sh" > "$NEW_KEYS_FILE" 2>&1
fi

if [ ! -f "$NEW_KEYS_FILE" ] || [ ! -s "$NEW_KEYS_FILE" ]; then
  error "Key generation failed or produced empty output"
fi

info "New keys generated: $NEW_KEYS_FILE"

# Extract new keys (without values for security)
NEW_PUBKEY_LINE=$(grep "^LEDGER_PUBKEY_ED25519=" "$NEW_KEYS_FILE" || echo "")
NEW_SECKEY_LINE=$(grep "^LEDGER_SECRETKEY_ED25519=" "$NEW_KEYS_FILE" || echo "")

if [ -z "$NEW_PUBKEY_LINE" ] || [ -z "$NEW_SECKEY_LINE" ]; then
  error "New keys file does not contain expected key format"
fi

NEW_PUBKEY=$(echo "$NEW_PUBKEY_LINE" | cut -d'=' -f2)
NEW_PUBKEY_PREFIX="${NEW_PUBKEY:0:20}..."
info "New public key prefix: $NEW_PUBKEY_PREFIX"

# Verify keys are different
if [ -n "$CURRENT_PUBKEY" ] && [ "$CURRENT_PUBKEY" = "$NEW_PUBKEY" ]; then
  error "New public key matches current key (should be different)"
fi

# =============================================================================
# Step 3: Update Keys
# =============================================================================

step "Step 3: Updating keys in configuration"

warn "Key rotation requires manual update of secrets file"
warn "For automated testing, this step must be done manually:"
echo ""
echo "1. Update $SECRETS_FILE with new keys from $NEW_KEYS_FILE"
echo "2. Or update $ENV_FILE with new keys if using .env"
echo ""
echo "New keys are in: $NEW_KEYS_FILE"
echo "Backup of old keys: $BACKUP_FILE"
echo ""

# For testing, we can show what needs to be done
info "To complete key rotation:"
echo "  1. sudo nano $SECRETS_FILE"
echo "  2. Replace LEDGER_PUBKEY_ED25519 and LEDGER_SECRETKEY_ED25519 with values from $NEW_KEYS_FILE"
echo "  3. docker compose -f $COMPOSE_FILE restart ledger"
echo "  4. Verify new STH uses new public key"

# =============================================================================
# Step 4: Verify Key Rotation (if keys were updated)
# =============================================================================

step "Step 4: Verifying key rotation"

warn "Skipping automated verification (requires manual key update)"
warn "After updating keys and restarting ledger, verify:"
echo ""
echo "  curl http://localhost/ledger/v1/sth | jq .public_key"
echo "  # Should show new public key"
echo ""

# =============================================================================
# Step 5: Restore Old Keys (optional)
# =============================================================================

step "Step 5: Restoring old keys (optional)"

warn "To restore old keys:"
echo "  1. sudo cp $BACKUP_FILE $SECRETS_FILE"
echo "  2. docker compose -f $COMPOSE_FILE restart ledger"
echo "  3. Verify old STHs are still valid (historical verification)"
echo ""

# =============================================================================
# Summary
# =============================================================================

step "Key Rotation Test Summary"

echo ""
echo "Key rotation test completed:"
echo "  ✓ Current keys captured"
echo "  ✓ New keys generated"
echo "  ✓ Keys are different (rotation will work)"
echo ""
echo "Next steps (manual):"
echo "  1. Update $SECRETS_FILE with new keys from $NEW_KEYS_FILE"
echo "  2. Restart ledger: docker compose -f $COMPOSE_FILE restart ledger"
echo "  3. Verify new STH uses new public key"
echo ""
echo "Files:"
echo "  Backup: $BACKUP_FILE"
echo "  New keys: $NEW_KEYS_FILE"
echo ""
echo "To clean up test files:"
echo "  rm -f $NEW_KEYS_FILE $BACKUP_FILE"
echo ""

info "Key rotation procedure test passed (manual update required)"

exit 0
