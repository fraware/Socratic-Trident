#!/bin/bash
set -euo pipefail

# Pilot deployment startup script
# Starts the Socratic Trident pilot stack with Docker Compose

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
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

step() {
  echo -e "\n${BLUE}==>${NC} $1"
}

# Get script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
COMPOSE_DIR="$REPO_ROOT/infra/compose"
COMPOSE_FILE="$COMPOSE_DIR/docker-compose.pilot.yml"
ENV_FILE="$COMPOSE_DIR/.env"

# Change to compose directory
cd "$COMPOSE_DIR"

# Check if .env file exists
if [ ! -f "$ENV_FILE" ]; then
  warn ".env file not found at $ENV_FILE"
  info "Copying .env.pilot.example to .env..."
  if [ -f "$ENV_FILE.example" ] || [ -f ".env.pilot.example" ]; then
    cp .env.pilot.example "$ENV_FILE" 2>/dev/null || cp "$ENV_FILE.example" "$ENV_FILE" 2>/dev/null || true
    warn "Please edit $ENV_FILE and configure your environment variables before continuing"
    warn "Required: DATABASE_URL, ALLOWED_ORIGINS, LEDGER keys (if NODE_ENV=production)"
    read -p "Press Enter to continue with defaults (may fail in production) or Ctrl+C to abort..."
  else
    error ".env file not found and no example file available. Create $ENV_FILE with required configuration."
  fi
fi

step "Starting Socratic Trident Pilot Stack"

# Check Docker and Docker Compose
if ! command -v docker &> /dev/null; then
  error "Docker is not installed. Please install Docker first."
fi

if ! docker compose version &> /dev/null && ! docker-compose version &> /dev/null; then
  error "Docker Compose is not installed. Please install Docker Compose first."
fi

# Use docker compose (v2) if available, fallback to docker-compose (v1)
COMPOSE_CMD="docker compose"
if ! docker compose version &> /dev/null; then
  COMPOSE_CMD="docker-compose"
fi

info "Using: $COMPOSE_CMD"

# Build and start services
step "Building and starting services..."
if ! $COMPOSE_CMD -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d --build; then
  error "Failed to start services"
fi

# Wait for services to be healthy
step "Waiting for services to be healthy..."
max_wait=120
elapsed=0
while [ $elapsed -lt $max_wait ]; do
  if $COMPOSE_CMD -f "$COMPOSE_FILE" ps | grep -q "unhealthy"; then
    warn "Some services are unhealthy. Waiting..."
    sleep 5
    elapsed=$((elapsed + 5))
  else
    info "All services are healthy"
    break
  fi
done

if [ $elapsed -ge $max_wait ]; then
  error "Services did not become healthy within ${max_wait}s. Check logs: $COMPOSE_CMD -f $COMPOSE_FILE logs"
fi

# Get caddy IP/port
CADDY_IP=$(docker inspect trident-pilot-caddy --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' 2>/dev/null || echo "localhost")
CADDY_PORT=$(docker port trident-pilot-caddy 80 2>/dev/null | cut -d: -f2 || echo "80")

# Print endpoints
echo ""
echo -e "${GREEN}=== Pilot Stack Started Successfully ===${NC}"
echo ""
echo "Service Endpoints:"
echo "  ${GREEN}UI:${NC}              http://localhost:${CADDY_PORT}/"
echo "  ${GREEN}API Health:${NC}      http://localhost:${CADDY_PORT}/api/health"
echo "  ${GREEN}Ledger Health:${NC}    http://localhost:${CADDY_PORT}/ledger/health"
echo "  ${GREEN}Caddy Health:${NC}    http://localhost:${CADDY_PORT}/health"
echo ""
echo "API Endpoints (via Caddy):"
echo "  ${GREEN}API Base:${NC}        http://localhost:${CADDY_PORT}/v1/"
echo "  ${GREEN}Ledger Base:${NC}     http://localhost:${CADDY_PORT}/ledger/v1/"
echo ""
echo "Direct Service Access (internal only):"
echo "  ${GREEN}API:${NC}              http://api:4000 (internal)"
echo "  ${GREEN}Ledger:${NC}           http://ledger:4001 (internal)"
echo "  ${GREEN}UI:${NC}               http://ui:80 (internal)"
echo ""
echo "TLS Configuration:"
echo "  ${YELLOW}For production with TLS:${NC}"
echo "  1. Update infra/caddy/Caddyfile with your domain"
echo "  2. Set email in Caddyfile global options"
echo "  3. Uncomment HTTPS server block"
echo "  4. Update .env with HTTPS URLs"
echo "  5. See docs/TLS_PILOT_VM.md for details"
echo ""
echo "Useful Commands:"
echo "  ${BLUE}View logs:${NC}        $COMPOSE_CMD -f $COMPOSE_FILE logs -f"
echo "  ${BLUE}Stop stack:${NC}       ./infra/scripts/pilot_down.sh"
echo "  ${BLUE}Check status:${NC}     $COMPOSE_CMD -f $COMPOSE_FILE ps"
echo "  ${BLUE}Caddy logs:${NC}       $COMPOSE_CMD -f $COMPOSE_FILE logs caddy"
echo ""
echo "Next Steps:"
echo "  1. Verify UI loads: curl http://localhost:${CADDY_PORT}/"
echo "  2. Check API health: curl http://localhost:${CADDY_PORT}/api/health"
echo "  3. Check Ledger health: curl http://localhost:${CADDY_PORT}/ledger/health"
echo "  4. Configure TLS (see docs/TLS_PILOT_VM.md)"
echo "  5. Run smoke test: pnpm smoke-e2e"
echo ""
