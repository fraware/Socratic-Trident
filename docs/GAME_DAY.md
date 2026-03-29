# Game Day: Pilot Failure Scenarios

## Purpose

Provide reproducible failure scenarios to validate pilot resilience and confirm the UI behaves **fail-closed** (never renders debate results when verification or contract checks fail).

## Audience

Operators and engineers running resilience exercises against a deployed pilot stack.

## Last reviewed

2026-03-29

## Related

- `docs/RUNBOOK.md` (operational workflows; how to run failure-scenario tests)
- `docs/STAGE_SMOKE.md` (deployed-stack validation)
- `docs/TROUBLESHOOTING_UI.md` (UI symptoms and fixes)

This document describes reproducible failure scenarios for testing pilot deployment resilience and UI fail-closed behavior.

## Overview

Game Day scenarios test how the system handles failures and ensure the UI never renders debate results when verification or contracts fail (fail-closed behavior).

## Prerequisites

- Pilot stack running (via `docker compose -f infra/compose/docker-compose.pilot.yml up -d`)
- Access to Docker containers
- `curl` or similar HTTP client
- Browser with developer tools

## Scenario 1: 429 Rate Limit

### Objective

Test UI behavior when API returns 429 Rate Limit errors.

### Steps

1. **Configure rate limiting** (if not already configured):

   ```bash
   # Edit infra/compose/.env
   RATE_LIMIT_ENABLED=true
   RATE_LIMIT_MAX_REQUESTS=5
   RATE_LIMIT_WINDOW_MS=60000
   ```

2. **Restart API service**:

   ```bash
   docker compose -f infra/compose/docker-compose.pilot.yml restart api
   ```

3. **Trigger rate limit**:

   ```bash
   # Make rapid requests to exhaust rate limit
   for i in {1..10}; do
     curl -X POST http://localhost/v1/sessions \
       -H "Content-Type: application/json" \
       -d '{"query": "Test query '$i'"}' \
       -w "\nHTTP Status: %{http_code}\n"
     sleep 0.5
   done
   ```

4. **Observe UI behavior**:
   - Open UI in browser: `http://localhost`
   - Create a session
   - Attempt to run debate
   - Verify:
     - Error message displays "Too Many Requests" (HTTP 429)
     - Request ID is displayed
     - Retry button is available (may be disabled with countdown)
     - No debate results are rendered
     - Error code badge shows "RATE_LIMITED"

5. **Test recovery**:
   - Wait for rate limit window to reset (or restart API to clear rate limit store)
   - Click retry button
   - Verify debate completes successfully

### Expected Behavior

- **UI displays**: Rate limit error with request ID
- **UI does NOT display**: Debate results, bundle, or receipt
- **Recovery**: Retry button available after countdown
- **Request ID**: Visible for debugging

## Scenario 2: 422 Evidence Hard-Fail

### Objective

Test UI behavior when evidence strictness is set to `hard_fail` and violations occur.

### Steps

1. **Set evidence strictness to hard_fail**:
   - Open UI: `http://localhost`
   - On landing page, open Local Settings panel
   - Set "Evidence Strictness" to "Hard fail"
   - Create a new session

2. **Create session with query that triggers violations**:

   ```bash
   SESSION_RESPONSE=$(curl -s -X POST http://localhost/v1/sessions \
     -H "Content-Type: application/json" \
     -d '{"query": "Claim with insufficient evidence"}')

   SESSION_ID=$(echo "$SESSION_RESPONSE" | jq -r '.session_id')
   ```

3. **Complete inquiry**:

   ```bash
   # Get questions
   QUESTIONS=$(curl -s -X POST "http://localhost/v1/sessions/$SESSION_ID/inquiry/questions")

   # Submit minimal answers (may trigger violations)
   curl -s -X POST "http://localhost/v1/sessions/$SESSION_ID/inquiry/answers" \
     -H "Content-Type: application/json" \
     -d '{"answers": [{"q_id": "q1", "answer": "test", "source": "user"}]}'
   ```

4. **Run debate with hard_fail**:

   ```bash
   curl -X POST "http://localhost/v1/sessions/$SESSION_ID/debate/run" \
     -H "Content-Type: application/json" \
     -d '{"debate_config": {"evidence_strictness": "hard_fail"}}' \
     -w "\nHTTP Status: %{http_code}\n"
   ```

5. **Observe UI behavior**:
   - In browser, navigate to debate page
   - Click "Run Debate"
   - Verify:
     - Error message displays "Evidence Discipline Failure" (HTTP 422)
     - Violations list is displayed
     - Request ID is visible
     - "Relax to warning mode" button is available
     - No debate results are rendered
     - Error code badge shows "EVIDENCE_STRICT_FAIL"

6. **Test recovery**:
   - Click "Relax to warning mode" button
   - Verify strictness changes to "warn"
   - Retry debate
   - Verify debate completes with warnings (not failures)

### Expected Behavior

- **UI displays**: Evidence discipline failure with violations list
- **UI does NOT display**: Debate results, bundle, or receipt
- **Recovery**: "Relax to warning mode" button available
- **Request ID**: Visible for debugging

## Scenario 3: Ledger Offline

### Objective

Test UI behavior when ledger service is unavailable.

### Steps

1. **Stop ledger service**:

   ```bash
   docker compose -f infra/compose/docker-compose.pilot.yml stop ledger
   ```

2. **Verify ledger is offline**:

   ```bash
   curl http://localhost/ledger/health
   # Should fail or timeout
   ```

3. **Create session and run debate**:
   - Open UI: `http://localhost`
   - Create a session
   - Complete inquiry
   - Run debate

4. **Observe API behavior**:

   ```bash
   # Check API logs
   docker compose -f infra/compose/docker-compose.pilot.yml logs api | tail -20
   ```

5. **Observe UI behavior**:
   - Verify:
     - Error message displays "Service unavailable" or "Connection failed"
     - Request ID is displayed
     - Retry button is available
     - No debate results are rendered
     - Error indicates ledger connectivity issue

6. **Test recovery**:

   ```bash
   # Restart ledger
   docker compose -f infra/compose/docker-compose.pilot.yml start ledger

   # Wait for ledger to be healthy
   sleep 5
   curl http://localhost/ledger/health
   ```

   - In UI, click retry
   - Verify debate completes successfully

### Expected Behavior

- **UI displays**: Service unavailable error with request ID
- **UI does NOT display**: Debate results, bundle, or receipt
- **Recovery**: Retry button available
- **Request ID**: Visible for debugging

## Scenario 4: API Restart Mid-Session

### Objective

Test UI behavior when API service restarts during an active session.

### Steps

1. **Create session and start debate**:
   - Open UI: `http://localhost`
   - Create a session
   - Complete inquiry
   - Click "Run Debate"
   - Immediately proceed to next step

2. **Restart API service mid-request**:

   ```bash
   # While debate is running, restart API
   docker compose -f infra/compose/docker-compose.pilot.yml restart api
   ```

3. **Observe UI behavior**:
   - Verify:
     - Request fails (timeout or connection error)
     - Error message displays "Connection failed" or "Request timed out"
     - Request ID is displayed (if available)
     - Retry button is available
     - No partial debate results are rendered
     - Session state is preserved (can retry)

4. **Test recovery**:
   - Wait for API to restart (check health: `curl http://localhost/api/health`)
   - Click retry button
   - Verify debate completes successfully

### Expected Behavior

- **UI displays**: Connection error or timeout with request ID (if available)
- **UI does NOT display**: Partial debate results, incomplete bundle, or receipt
- **Recovery**: Retry button available
- **Session state**: Preserved (can retry without recreating session)

## Verification Checklist

For each scenario, verify:

- [ ] **Fail-Closed Behavior**: No debate results rendered when errors occur
- [ ] **Request ID Display**: Request ID is visible in error message
- [ ] **Actionable Recovery**: Retry button or recovery action is available
- [ ] **Error Clarity**: Error message clearly explains what went wrong
- [ ] **Status Information**: HTTP status code and error code are displayed
- [ ] **No Partial State**: UI does not show partial or incomplete results

## Testing with Playwright

Automated tests are available for scenarios 1 and 3:

```bash
# Run rate limit test
pnpm --filter @trident/ui test:e2e e2e/failure-scenarios.spec.ts -g "rate limit"

# Run ledger offline test
pnpm --filter @trident/ui test:e2e e2e/failure-scenarios.spec.ts -g "ledger offline"
```

## Troubleshooting

### Rate Limit Not Triggering

- Check `RATE_LIMIT_ENABLED=true` in `.env`
- Verify rate limit headers in response: `X-RateLimit-Remaining`
- Check API logs for rate limit middleware execution

### Evidence Violations Not Triggering

- Ensure `evidence_strictness: "hard_fail"` in debate config
- Use a query that naturally lacks evidence
- Check API logs for evidence validation failures

### Ledger Offline Not Detected

- Verify ledger container is stopped: `docker ps | grep ledger`
- Check API logs for ledger connection errors
- Verify API health endpoint: `curl http://localhost/api/health`

### API Restart Not Simulating Failure

- Restart API during active HTTP request (not between requests)
- Use browser network throttling to slow requests
- Check API logs for connection resets

## Related Documentation

- [Error Handling](../apps/ui/src/lib/errors.ts) - UI error taxonomy
- [Rate Limiting](../apps/api/src/rate-limit.ts) - API rate limiting implementation
- [Evidence Discipline](../apps/api/README.md#evidence-strictness) - Evidence validation modes
- [Fail-Closed Verification](../apps/ui/src/pages/DebatePage.tsx) - UI verification checks
