#!/usr/bin/env bash
set -euo pipefail

# Stage Smoke Test for Deployed Pilot Stack
# Validates a deployed pilot stack end-to-end:
# 1. Contract tests against deployed API URL
# 2. E2E tests against deployed stack
# 3. Receipt verification using st-verify

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Configuration
BASE_URL="${STAGE_SMOKE_BASE_URL:-}"
API_BASE_URL="${STAGE_SMOKE_API_BASE_URL:-}"
LEDGER_BASE_URL="${STAGE_SMOKE_LEDGER_BASE_URL:-}"
AUTH_TOKEN="${STAGE_SMOKE_AUTH_TOKEN:-}"
OUTPUT_DIR="${STAGE_SMOKE_OUTPUT_DIR:-/tmp/stage-smoke}"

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

step() {
  echo -e "\n${BLUE}==>${NC} $1"
}

# Validate required environment variables
validate_env() {
  if [ -z "$BASE_URL" ] && [ -z "$API_BASE_URL" ]; then
    error "Either STAGE_SMOKE_BASE_URL or STAGE_SMOKE_API_BASE_URL must be set"
  fi

  # If BASE_URL is set, derive API and Ledger URLs
  if [ -n "$BASE_URL" ]; then
    BASE_URL="${BASE_URL%/}"  # Remove trailing slash
    API_BASE_URL="${API_BASE_URL:-${BASE_URL}/v1}"
    LEDGER_BASE_URL="${LEDGER_BASE_URL:-${BASE_URL}/ledger/v1}"
  else
    # API_BASE_URL is required if BASE_URL is not set
    API_BASE_URL="${API_BASE_URL%/}"
    if [ -z "$API_BASE_URL" ]; then
      error "STAGE_SMOKE_API_BASE_URL must be set if STAGE_SMOKE_BASE_URL is not set"
    fi
    # Derive BASE_URL from API_BASE_URL (remove /v1 suffix)
    BASE_URL="${BASE_URL:-$(echo "$API_BASE_URL" | sed 's|/v1$||')}"
    LEDGER_BASE_URL="${LEDGER_BASE_URL:-${BASE_URL}/ledger/v1}"
  fi

  info "Configuration:"
  info "  BASE_URL: $BASE_URL"
  info "  API_BASE_URL: $API_BASE_URL"
  info "  LEDGER_BASE_URL: $LEDGER_BASE_URL"
  if [ -n "$AUTH_TOKEN" ]; then
    info "  AUTH_TOKEN: [REDACTED]"
  else
    warn "  AUTH_TOKEN: not set (auth may fail if required)"
  fi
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
  local max_attempts=30
  local attempt=0

  info "Waiting for $name to be ready at $url..."
  while [ $attempt -lt $max_attempts ]; do
    if curl -sf "$url" > /dev/null 2>&1; then
      info "$name is ready"
      return 0
    fi
    attempt=$((attempt + 1))
    sleep 2
  done

  error "$name failed to respond after $((max_attempts * 2)) seconds"
}

# Step 1: Run contract tests against deployed API
run_contract_tests() {
  step "Step 1: Running contract tests against deployed API"

  # Check if API health endpoint is accessible
  local health_url="${API_BASE_URL%/v1}/api/health"
  if [ "$BASE_URL" != "${API_BASE_URL%/v1}" ]; then
    health_url="${BASE_URL}/api/health"
  fi

  wait_for_service "$health_url" "API"

  # Run contract tests with deployed API URL
  info "Running contract tests..."
  if ! STAGE_SMOKE_API_URL="$API_BASE_URL" \
       STAGE_SMOKE_AUTH_TOKEN="$AUTH_TOKEN" \
       pnpm --filter @trident/spec test:contract:stage; then
    error "Contract tests failed"
  fi

  info "Contract tests passed"
}

# Step 2: Run E2E tests against deployed stack
run_e2e_tests() {
  step "Step 2: Running E2E tests against deployed stack"

  # Check if UI is accessible
  wait_for_service "$BASE_URL" "UI"

  info "Running E2E tests..."
  
  # Set environment variables for E2E tests
  export E2E_REAL_API="true"
  export VITE_TRIDENT_API_BASE_URL="$API_BASE_URL"
  export VITE_TRIDENT_LEDGER_BASE_URL="$LEDGER_BASE_URL"
  if [ -n "$AUTH_TOKEN" ]; then
    export VITE_TRIDENT_AUTH_TOKEN="$AUTH_TOKEN"
  fi

  # Run E2E tests
  if ! pnpm --filter @trident/ui test:e2e:real; then
    error "E2E tests failed"
  fi

  info "E2E tests passed"
}

# Step 3: Extract bundle and receipt from E2E test artifacts
extract_artifacts() {
  step "Step 3: Extracting bundle and receipt artifacts"

  # Create output directory
  mkdir -p "$OUTPUT_DIR"

  # E2E tests should have saved bundle/receipt artifacts
  # Check Playwright test results directory
  local test_results_dir="apps/ui/playwright-report"
  local artifacts_found=false

  # Try to find bundle/receipt in test results
  # E2E tests may save artifacts in various locations
  # For now, we'll create a simple API call to get fresh bundle+receipt
  
  info "Creating test session to extract bundle+receipt..."

  # Create session
  local curl_cmd="curl -s -X POST -H \"Content-Type: application/json\""
  if [ -n "$AUTH_TOKEN" ]; then
    curl_cmd="$curl_cmd -H \"Authorization: Bearer $AUTH_TOKEN\""
  fi
  curl_cmd="$curl_cmd -d '{\"query\": \"Stage smoke test query\"}' \"$API_BASE_URL/sessions\""

  local session_response
  session_response=$(eval "$curl_cmd") || error "Failed to create session"

  # Extract session ID
  local session_id
  if command -v jq &> /dev/null; then
    session_id=$(echo "$session_response" | jq -r '.session_id // empty')
  else
    session_id=$(echo "$session_response" | grep -o '"session_id":"[^"]*"' | cut -d'"' -f4)
  fi

  if [ -z "$session_id" ] || [ "$session_id" = "null" ]; then
    error "Failed to extract session_id from response: $session_response"
  fi

  info "Session created: $session_id"

  # Generate inquiry questions
  local curl_cmd="curl -s -X POST -H \"Content-Type: application/json\""
  if [ -n "$AUTH_TOKEN" ]; then
    curl_cmd="$curl_cmd -H \"Authorization: Bearer $AUTH_TOKEN\""
  fi
  curl_cmd="$curl_cmd \"$API_BASE_URL/sessions/$session_id/inquiry/questions\""

  local questions_response
  questions_response=$(eval "$curl_cmd") || error "Failed to generate questions"

  # Extract question IDs and submit answers
  local question_ids
  if command -v jq &> /dev/null; then
    question_ids=$(echo "$questions_response" | jq -r '.questions[]?.q_id // empty' | head -3)
  else
    question_ids=$(echo "$questions_response" | grep -o '"q_id":"[^"]*"' | cut -d'"' -f4 | head -3)
  fi

  if [ -z "$question_ids" ]; then
    warn "No questions found, proceeding with empty answers"
    question_ids=""
  fi

  # Build answers array
  local answers_json="["
  local first=true
  for q_id in $question_ids; do
    if [ "$first" = true ]; then
      first=false
    else
      answers_json="$answers_json,"
    fi
    answers_json="$answers_json{\"q_id\":\"$q_id\",\"answer\":\"Stage smoke test answer\",\"source\":\"stage-smoke\"}"
  done
  answers_json="$answers_json]"

  # Submit answers
  local curl_cmd="curl -s -X POST -H \"Content-Type: application/json\""
  if [ -n "$AUTH_TOKEN" ]; then
    curl_cmd="$curl_cmd -H \"Authorization: Bearer $AUTH_TOKEN\""
  fi
  curl_cmd="$curl_cmd -d '$answers_json' \"$API_BASE_URL/sessions/$session_id/inquiry/answers\""

  eval "$curl_cmd" > /dev/null || error "Failed to submit answers"

  # Run debate
  info "Running debate to generate bundle+receipt..."
  local debate_response
  debate_response=$(curl -s -X POST \
    -H "Content-Type: application/json" \
    $auth_header \
    -d '{"debate_config": {"evidence_strictness": "log_only", "synthesis_style": "minimal"}}' \
    "$API_BASE_URL/sessions/$session_id/debate/run") || error "Failed to run debate"

  # Extract bundle and receipt
  if command -v jq &> /dev/null; then
    echo "$debate_response" | jq '.bundle' > "$OUTPUT_DIR/bundle.json" || error "Failed to extract bundle"
    echo "$debate_response" | jq '.receipt' > "$OUTPUT_DIR/receipt.json" || error "Failed to extract receipt"
  elif command -v python3 &> /dev/null; then
    echo "$debate_response" | python3 -c "import sys, json; print(json.dumps(json.load(sys.stdin)['bundle'], indent=2))" > "$OUTPUT_DIR/bundle.json" || error "Failed to extract bundle"
    echo "$debate_response" | python3 -c "import sys, json; print(json.dumps(json.load(sys.stdin)['receipt'], indent=2))" > "$OUTPUT_DIR/receipt.json" || error "Failed to extract receipt"
  else
    error "jq or python3 required to extract bundle/receipt"
  fi

  # Validate files exist
  if [ ! -f "$OUTPUT_DIR/bundle.json" ] || [ ! -s "$OUTPUT_DIR/bundle.json" ]; then
    error "Bundle file is missing or empty"
  fi

  if [ ! -f "$OUTPUT_DIR/receipt.json" ] || [ ! -s "$OUTPUT_DIR/receipt.json" ]; then
    error "Receipt file is missing or empty"
  fi

  info "Bundle and receipt extracted to $OUTPUT_DIR"
}

# Step 4: Verify receipt using st-verify
verify_receipt() {
  step "Step 4: Verifying receipt with st-verify"

  # Build verifier if needed
  if [ ! -f "packages/verifier/dist/cli.js" ]; then
    info "Building verifier..."
    pnpm --filter @trident/verifier build || error "Failed to build verifier"
  fi

  # Run verification
  info "Running receipt verification..."
  if pnpm --filter @trident/verifier st-verify receipt \
    --bundle "$OUTPUT_DIR/bundle.json" \
    --receipt "$OUTPUT_DIR/receipt.json"; then
    info "Receipt verification PASSED"
  else
    error "Receipt verification FAILED"
  fi
}

# Main execution
main() {
  echo -e "${GREEN}=== Stage Smoke Test for Deployed Pilot Stack ===${NC}\n"

  # Check prerequisites
  check_command "curl"
  check_command "pnpm"
  check_command "node"

  # Validate environment
  validate_env

  # Run all steps
  run_contract_tests
  run_e2e_tests
  extract_artifacts
  verify_receipt

  # Success!
  echo -e "\n${GREEN}=== Stage Smoke Test PASSED ===${NC}"
  echo -e "All artifacts saved to: ${GREEN}$OUTPUT_DIR${NC}"
  echo -e "  - bundle.json"
  echo -e "  - receipt.json"
}

# Run main function
main "$@"
