#!/usr/bin/env bash
set -euo pipefail

# Compose Stack Validation Script
# Validates Docker Compose configuration and environment setup
#
# Usage:
#   ./scripts/test/validate-compose-stack.sh
#
# This script validates:
# 1. Compose file syntax
# 2. Environment file exists and is valid
# 3. Key generation script works
# 4. Service definitions are correct
# 5. Volume definitions are correct
# 6. Network definitions are correct
# 7. Health check configurations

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
COMPOSE_DIR="$REPO_ROOT/infra/compose"
COMPOSE_FILE="$COMPOSE_DIR/docker-compose.pilot.yml"
ENV_FILE="$COMPOSE_DIR/.env"
ENV_EXAMPLE="$COMPOSE_DIR/.env.pilot.example"

# Change to repo root
cd "$REPO_ROOT"

echo -e "${GREEN}=== Compose Stack Validation ===${NC}\n"
echo "Compose file: $COMPOSE_FILE"
echo "Environment file: $ENV_FILE"
echo ""

# =============================================================================
# Step 1: Validate Compose File Syntax
# =============================================================================

step "Step 1: Validating compose file syntax"

if [ ! -f "$COMPOSE_FILE" ]; then
  error "Compose file not found: $COMPOSE_FILE"
else
  info "Compose file exists: $COMPOSE_FILE"
  
  # Check Docker Compose command
  COMPOSE_CMD="docker compose"
  if ! docker compose version &> /dev/null 2>&1; then
    COMPOSE_CMD="docker-compose"
    if ! command -v docker-compose &> /dev/null; then
      error "Docker Compose is not installed or not in PATH"
    fi
  fi
  
  # Validate compose file syntax
  cd "$COMPOSE_DIR"
  if $COMPOSE_CMD -f "$COMPOSE_FILE" config > /dev/null 2>&1; then
    info "Compose file syntax is valid"
  else
    error "Compose file syntax validation failed"
    $COMPOSE_CMD -f "$COMPOSE_FILE" config 2>&1 | head -20
  fi
fi

# =============================================================================
# Step 2: Check Service Definitions
# =============================================================================

step "Step 2: Checking service definitions"

EXPECTED_SERVICES=("trident-pilot-postgres" "trident-pilot-ledger" "trident-pilot-api" "trident-pilot-ui" "trident-pilot-caddy")

for service in "${EXPECTED_SERVICES[@]}"; do
  # Extract service name without prefix
  SERVICE_NAME=$(echo "$service" | sed 's/trident-pilot-//')
  
  if grep -qE "^[[:space:]]*${SERVICE_NAME}:" "$COMPOSE_FILE" || \
     grep -qE "^[[:space:]]*${SERVICE_NAME}:" "$COMPOSE_FILE"; then
    info "Service '$service' (${SERVICE_NAME}) found in compose file"
  else
    error "Service '$service' (${SERVICE_NAME}) not found in compose file"
  fi
done

# =============================================================================
# Step 3: Check Volume Definitions
# =============================================================================

step "Step 3: Checking volume definitions"

EXPECTED_VOLUMES=("postgres_data" "ledger_data" "caddy_data" "caddy_config")

for volume in "${EXPECTED_VOLUMES[@]}"; do
  if grep -qE "^[[:space:]]*${volume}:" "$COMPOSE_FILE" || \
     grep -qE "volumes:.*${volume}" "$COMPOSE_FILE"; then
    info "Volume '$volume' found in compose file"
  else
    warn "Volume '$volume' may not be defined in compose file"
  fi
done

# =============================================================================
# Step 4: Check Network Definitions
# =============================================================================

step "Step 4: Checking network definitions"

if grep -qE "^[[:space:]]*networks:" "$COMPOSE_FILE" || \
   grep -qE "networks:.*trident" "$COMPOSE_FILE"; then
  info "Network definitions found in compose file"
else
  warn "Network definitions may be missing (using default network)"
fi

# =============================================================================
# Step 5: Check Health Check Configurations
# =============================================================================

step "Step 5: Checking health check configurations"

SERVICES_WITH_HEALTH=("api" "ledger" "postgres")

for service in "${SERVICES_WITH_HEALTH[@]}"; do
  if grep -A 10 "^[[:space:]]*${service}:" "$COMPOSE_FILE" | grep -qE "healthcheck:|health_check:"; then
    info "Health check configured for service: $service"
  else
    warn "Health check may not be configured for service: $service"
  fi
done

# =============================================================================
# Step 6: Validate Environment File
# =============================================================================

step "Step 6: Validating environment file"

if [ ! -f "$ENV_EXAMPLE" ]; then
  error "Environment example file not found: $ENV_EXAMPLE"
else
  info "Environment example file exists: $ENV_EXAMPLE"
fi

if [ ! -f "$ENV_FILE" ]; then
  warn ".env file not found at $ENV_FILE"
  warn "Create it from example: cp $ENV_EXAMPLE $ENV_FILE"
else
  info ".env file exists: $ENV_FILE"
  
  # Validate environment file using validate-env.sh if available
  if [ -f "$REPO_ROOT/scripts/test/validate-env.sh" ]; then
    info "Running environment validation..."
    if bash "$REPO_ROOT/scripts/test/validate-env.sh" "$ENV_FILE"; then
      info "Environment file validation passed"
    else
      warn "Environment file validation had issues"
    fi
  fi
fi

# =============================================================================
# Step 7: Validate Key Generation Script
# =============================================================================

step "Step 7: Validating key generation script"

KEY_GEN_SCRIPT="$REPO_ROOT/infra/scripts/gen_keys_ed25519.sh"

if [ ! -f "$KEY_GEN_SCRIPT" ]; then
  error "Key generation script not found: $KEY_GEN_SCRIPT"
else
  info "Key generation script exists: $KEY_GEN_SCRIPT"
  
  # Test key generation (capture output)
  if bash "$KEY_GEN_SCRIPT" > /tmp/test-keys-compose.txt 2>&1; then
    if grep -qE "^LEDGER_PUBKEY_ED25519=[A-Za-z0-9_-]+$" /tmp/test-keys-compose.txt && \
       grep -qE "^LEDGER_SECRETKEY_ED25519=[A-Za-z0-9_-]+$" /tmp/test-keys-compose.txt; then
      info "Key generation script produces correct format"
      rm -f /tmp/test-keys-compose.txt
    else
      warn "Key generation script output format may be incorrect"
      rm -f /tmp/test-keys-compose.txt
    fi
  else
    warn "Key generation script execution failed (may require dependencies)"
  fi
fi

# =============================================================================
# Step 8: Check Docker Image Build Contexts
# =============================================================================

step "Step 8: Checking Docker image build contexts"

DOCKERFILES=(
  "$REPO_ROOT/infra/docker/api/Dockerfile"
  "$REPO_ROOT/infra/docker/ledger/Dockerfile"
  "$REPO_ROOT/infra/docker/ui/Dockerfile"
)

for dockerfile in "${DOCKERFILES[@]}"; do
  if [ -f "$dockerfile" ]; then
    info "Dockerfile exists: $(basename $(dirname $dockerfile))/$(basename $dockerfile)"
  else
    error "Dockerfile not found: $dockerfile"
  fi
done

# =============================================================================
# Summary
# =============================================================================

echo ""
echo -e "${BLUE}=== Compose Stack Validation Summary ===${NC}"
echo "Errors: $ERRORS"
echo "Warnings: $WARNINGS"
echo ""

if [ $ERRORS -eq 0 ] && [ $WARNINGS -eq 0 ]; then
  info "All compose stack validation checks passed"
  echo ""
  echo "Compose stack configuration is valid and ready for deployment."
  exit 0
elif [ $ERRORS -eq 0 ]; then
  warn "Compose stack validation completed with warnings"
  echo ""
  echo "Review warnings above. Stack may be functional, but issues should be addressed."
  exit 0
else
  error "Compose stack validation failed with $ERRORS error(s)"
  echo ""
  echo "Fix errors above before proceeding with deployment."
  exit 1
fi
