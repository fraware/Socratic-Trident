#!/usr/bin/env bash
set -euo pipefail

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Configuration
API_URL="${TRIDENT_API_BASE_URL:-http://localhost:4000}"
LEDGER_URL="${TRIDENT_LEDGER_BASE_URL:-http://localhost:4001}"
DB_URL="${DATABASE_URL:-postgresql://trident:trident_dev@localhost:5432/trident}"
TIMEOUT=30
OUTPUT_DIR="${SMOKE_OUTPUT_DIR:-/tmp/smoke-e2e}"

# Cleanup function
cleanup() {
  echo -e "\n${YELLOW}Cleaning up...${NC}"
  if [ -n "${API_PID:-}" ]; then
    kill "${API_PID}" 2>/dev/null || true
  fi
  if [ -n "${LEDGER_PID:-}" ]; then
    kill "${LEDGER_PID}" 2>/dev/null || true
  fi
  # Don't stop postgres - it might be used by other processes
}

trap cleanup EXIT

# Error handling
error() {
  echo -e "${RED}✗ ERROR: $1${NC}" >&2
  exit 1
}

info() {
  echo -e "${GREEN}✓${NC} $1"
}

warn() {
  echo -e "${YELLOW}⚠${NC} $1"
}

# Check if command exists
check_command() {
  if ! command -v "$1" &> /dev/null; then
    error "$1 is not installed. Please install it first."
  fi
}

# Wait for service to be ready
wait_for_service() {
  local url=$1
  local name=$2
  local log_file="${3:-}"
  local max_attempts=$TIMEOUT
  local attempt=0

  info "Waiting for $name to be ready at $url..."
  while [ $attempt -lt $max_attempts ]; do
    if curl -sf "$url/health" > /dev/null 2>&1; then
      info "$name is ready"
      return 0
    fi
    attempt=$((attempt + 1))
    sleep 1
  done

  # Show logs if available
  if [ -n "$log_file" ] && [ -f "$log_file" ]; then
    warn "$name failed to start after ${TIMEOUT}s. Last 50 lines of logs:"
    tail -n 50 "$log_file" | sed 's/^/  /' || true
  fi
  
  error "$name failed to start after ${TIMEOUT}s. Check logs for details."
}

# Check database connection
check_database() {
  info "Checking database connection..."
  
  # Extract connection details from DATABASE_URL
  if [[ "$DB_URL" =~ postgresql://([^:]+):([^@]+)@([^:]+):([^/]+)/(.+) ]]; then
    local user="${BASH_REMATCH[1]}"
    local password="${BASH_REMATCH[2]}"
    local host="${BASH_REMATCH[3]}"
    local port="${BASH_REMATCH[4]}"
    local db="${BASH_REMATCH[5]}"
    
    # Try to connect using psql if available
    if command -v psql &> /dev/null; then
      if PGPASSWORD="$password" psql -h "$host" -p "$port" -U "$user" -d "$db" -c "SELECT 1;" > /dev/null 2>&1; then
        info "Database connection successful"
        return 0
      fi
    fi
    
    # Fallback: check if postgres container is running
    if docker ps --format '{{.Names}}' | grep -q "^socratic-trident-postgres$"; then
      info "PostgreSQL container is running"
      return 0
    fi
    
    # Fallback: check if port is open
    if command -v nc &> /dev/null; then
      if nc -z "$host" "$port" 2>/dev/null; then
        info "PostgreSQL port $port is open"
        return 0
      fi
    fi
    
    warn "Cannot verify database connection. Proceeding anyway..."
    return 0
  else
    warn "Cannot parse DATABASE_URL. Proceeding anyway..."
    return 0
  fi
}

# Start postgres if not running
start_postgres() {
  info "Checking PostgreSQL..."
  
  if docker ps --format '{{.Names}}' | grep -q "^socratic-trident-postgres$"; then
    info "PostgreSQL container is already running"
    return 0
  fi
  
  if docker ps -a --format '{{.Names}}' | grep -q "^socratic-trident-postgres$"; then
    info "Starting existing PostgreSQL container..."
    docker start socratic-trident-postgres
    sleep 2
    return 0
  fi
  
  info "Starting PostgreSQL with docker-compose..."
  docker-compose up -d postgres
  
  # Wait for postgres to be ready
  local max_attempts=30
  local attempt=0
  while [ $attempt -lt $max_attempts ]; do
    if docker exec socratic-trident-postgres pg_isready -U trident > /dev/null 2>&1; then
      info "PostgreSQL is ready"
      return 0
    fi
    attempt=$((attempt + 1))
    sleep 1
  done
  
  error "PostgreSQL failed to start"
}

# Start ledger service
start_ledger() {
  info "Starting Ledger service..."
  
  # Check if already running
  if curl -sf "$LEDGER_URL/health" > /dev/null 2>&1; then
    info "Ledger is already running"
    return 0
  fi
  
  # Ensure NODE_ENV is set to development for smoke tests
  export NODE_ENV="${NODE_ENV:-development}"
  
  # Start ledger in background
  LEDGER_LOG="/tmp/ledger.log"
  pnpm --filter @trident/ledger dev > "$LEDGER_LOG" 2>&1 &
  LEDGER_PID=$!
  
  # Give it a moment to start
  sleep 2
  
  # Check if process is still running
  if ! kill -0 "$LEDGER_PID" 2>/dev/null; then
    warn "Ledger process exited immediately. Checking logs..."
    if [ -f "$LEDGER_LOG" ]; then
      cat "$LEDGER_LOG" | sed 's/^/  /'
    fi
    error "Ledger service failed to start. Check logs above for details."
  fi
  
  wait_for_service "$LEDGER_URL" "Ledger" "$LEDGER_LOG"
}

# Start API service
start_api() {
  info "Starting API service..."
  
  # Check if already running
  if curl -sf "$API_URL/health" > /dev/null 2>&1; then
    info "API is already running"
    return 0
  fi
  
  # Ensure database migrations are run
  info "Running database migrations..."
  pnpm db:migrate:deploy || warn "Migration failed, continuing anyway..."
  
  # Ensure NODE_ENV is set to development for smoke tests
  export NODE_ENV="${NODE_ENV:-development}"
  
  # Start API in background
  API_LOG="/tmp/api.log"
  pnpm --filter @trident/api dev > "$API_LOG" 2>&1 &
  API_PID=$!
  
  # Give it a moment to start
  sleep 2
  
  # Check if process is still running
  if ! kill -0 "$API_PID" 2>/dev/null; then
    warn "API process exited immediately. Checking logs..."
    if [ -f "$API_LOG" ]; then
      cat "$API_LOG" | sed 's/^/  /'
    fi
    error "API service failed to start. Check logs above for details."
  fi
  
  wait_for_service "$API_URL" "API" "$API_LOG"
}

# Make API call and check response
api_call() {
  local method=$1
  local url=$2
  local data="${3:-}"
  local expected_status="${4:-200}"
  
  local response
  local status_code
  
  if [ -n "$data" ]; then
    response=$(curl -s -w "\n%{http_code}" -X "$method" \
      -H "Content-Type: application/json" \
      -d "$data" \
      "$url") || error "Failed to call $method $url"
  else
    response=$(curl -s -w "\n%{http_code}" -X "$method" \
      -H "Content-Type: application/json" \
      "$url") || error "Failed to call $method $url"
  fi
  
  status_code=$(echo "$response" | tail -n1)
  body=$(echo "$response" | sed '$d')
  
  if [ "$status_code" != "$expected_status" ]; then
    error "API call failed: $method $url\nExpected status $expected_status, got $status_code\nResponse: $body"
  fi
  
  echo "$body"
}

# Main execution
main() {
  echo -e "${GREEN}=== Socratic Trident End-to-End Smoke Test ===${NC}\n"
  
  # Check prerequisites
  check_command "curl"
  check_command "pnpm"
  check_command "docker"
  
  # Create output directory
  mkdir -p "$OUTPUT_DIR"
  info "Output directory: $OUTPUT_DIR"
  
  # Start services
  start_postgres
  check_database
  start_ledger
  start_api
  
  # Run migrations if needed
  info "Ensuring database schema is up to date..."
  pnpm db:migrate:deploy || warn "Migration check failed, continuing..."
  
  # Step 1: Create session
  info "Step 1: Creating session..."
  SESSION_RESPONSE=$(api_call "POST" "$API_URL/v1/sessions" '{"query": "Should we invest in renewable energy?"}')
  SESSION_ID=$(echo "$SESSION_RESPONSE" | grep -o '"session_id":"[^"]*"' | cut -d'"' -f4)
  
  if [ -z "$SESSION_ID" ]; then
    error "Failed to extract session_id from response: $SESSION_RESPONSE"
  fi
  
  info "Session created: $SESSION_ID"
  echo "$SESSION_RESPONSE" > "$OUTPUT_DIR/session.json"
  
  # Step 2: Generate inquiry questions
  info "Step 2: Generating inquiry questions..."
  QUESTIONS_RESPONSE=$(api_call "POST" "$API_URL/v1/sessions/$SESSION_ID/inquiry/questions")
  
  # Validate questions response
  if ! echo "$QUESTIONS_RESPONSE" | grep -q '"questions"'; then
    error "Invalid questions response: $QUESTIONS_RESPONSE"
  fi
  
  info "Questions generated"
  echo "$QUESTIONS_RESPONSE" > "$OUTPUT_DIR/questions.json"
  
  # Extract question IDs for answers
  QUESTION_IDS=$(echo "$QUESTIONS_RESPONSE" | grep -o '"q_id":"[^"]*"' | cut -d'"' -f4)
  if [ -z "$QUESTION_IDS" ]; then
    error "Failed to extract question IDs"
  fi
  
  # Step 3: Submit inquiry answers
  info "Step 3: Submitting inquiry answers..."
  
  # Build answers array
  ANSWERS_JSON="["
  FIRST=true
  for q_id in $QUESTION_IDS; do
    if [ "$FIRST" = true ]; then
      FIRST=false
    else
      ANSWERS_JSON="$ANSWERS_JSON,"
    fi
    ANSWERS_JSON="$ANSWERS_JSON{\"q_id\":\"$q_id\",\"answer\":\"Test answer for smoke test\",\"source\":\"smoke-test\"}"
  done
  ANSWERS_JSON="$ANSWERS_JSON]"
  
  ANSWERS_RESPONSE=$(api_call "POST" "$API_URL/v1/sessions/$SESSION_ID/inquiry/answers" "$ANSWERS_JSON")
  
  # Validate answers response
  if ! echo "$ANSWERS_RESPONSE" | grep -q '"gate"'; then
    error "Invalid answers response: $ANSWERS_RESPONSE"
  fi
  
  info "Answers submitted"
  echo "$ANSWERS_RESPONSE" > "$OUTPUT_DIR/answers.json"
  
  # Step 4: Run debate
  info "Step 4: Running debate..."
  DEBATE_RESPONSE=$(api_call "POST" "$API_URL/v1/sessions/$SESSION_ID/debate/run" '{"debate_config": {"evidence_strictness": "log_only", "synthesis_style": "minimal"}}')
  
  # Validate debate response
  if ! echo "$DEBATE_RESPONSE" | grep -q '"bundle"'; then
    error "Invalid debate response (missing bundle): $DEBATE_RESPONSE"
  fi
  
  if ! echo "$DEBATE_RESPONSE" | grep -q '"receipt"'; then
    error "Invalid debate response (missing receipt): $DEBATE_RESPONSE"
  fi
  
  info "Debate completed"
  echo "$DEBATE_RESPONSE" > "$OUTPUT_DIR/debate.json"
  
  # Extract bundle and receipt
  # Try using jq if available (most reliable)
  if command -v jq &> /dev/null; then
    echo "$DEBATE_RESPONSE" | jq '.bundle' > "$OUTPUT_DIR/bundle.json" || \
      error "Failed to extract bundle using jq"
    echo "$DEBATE_RESPONSE" | jq '.receipt' > "$OUTPUT_DIR/receipt.json" || \
      error "Failed to extract receipt using jq"
  else
    # Fallback: use Python if available
    if command -v python3 &> /dev/null; then
      echo "$DEBATE_RESPONSE" | python3 -c "import sys, json; print(json.dumps(json.load(sys.stdin)['bundle'], indent=2))" > "$OUTPUT_DIR/bundle.json" || \
        error "Failed to extract bundle using Python"
      echo "$DEBATE_RESPONSE" | python3 -c "import sys, json; print(json.dumps(json.load(sys.stdin)['receipt'], indent=2))" > "$OUTPUT_DIR/receipt.json" || \
        error "Failed to extract receipt using Python"
    else
      # Last resort: save full response and let verifier handle it
      warn "jq and python3 not available. Saving full response."
      echo "$DEBATE_RESPONSE" > "$OUTPUT_DIR/debate.json"
      # Try to extract using basic text processing (fragile but works for simple cases)
      # This is a fallback - recommend installing jq
      if echo "$DEBATE_RESPONSE" | grep -q '"bundle"'; then
        # Extract bundle using sed (basic approach)
        echo "$DEBATE_RESPONSE" | sed -n 's/.*"bundle":\(.*\),"receipt".*/\1/p' | sed 's/^ *//' > "$OUTPUT_DIR/bundle.json" || true
        echo "$DEBATE_RESPONSE" | sed -n 's/.*"receipt":\(.*\)}/\1/p' | sed 's/^ *//' > "$OUTPUT_DIR/receipt.json" || true
      fi
    fi
  fi
  
  # Validate files exist
  if [ ! -f "$OUTPUT_DIR/bundle.json" ] || [ ! -s "$OUTPUT_DIR/bundle.json" ]; then
    error "Bundle file is missing or empty"
  fi
  
  if [ ! -f "$OUTPUT_DIR/receipt.json" ] || [ ! -s "$OUTPUT_DIR/receipt.json" ]; then
    error "Receipt file is missing or empty"
  fi
  
  info "Bundle and receipt saved"
  
  # Step 5: Verify receipt
  info "Step 5: Verifying receipt..."
  
  # Build verifier first if needed
  if [ ! -f "packages/verifier/dist/cli.js" ]; then
    info "Building verifier..."
    pnpm --filter @trident/verifier build || error "Failed to build verifier"
  fi
  
  # Run verification
  if pnpm --filter @trident/verifier st-verify receipt \
    --bundle "$OUTPUT_DIR/bundle.json" \
    --receipt "$OUTPUT_DIR/receipt.json"; then
    info "Receipt verification PASSED"
  else
    error "Receipt verification FAILED"
  fi
  
  # Success!
  echo -e "\n${GREEN}=== Smoke Test PASSED ===${NC}"
  echo -e "All artifacts saved to: ${GREEN}$OUTPUT_DIR${NC}"
  echo -e "  - bundle.json"
  echo -e "  - receipt.json"
  echo -e "  - session.json"
  echo -e "  - questions.json"
  echo -e "  - answers.json"
  echo -e "  - debate.json"
}

# Run main function
main "$@"
