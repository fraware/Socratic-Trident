# Observability and analytics

This document covers **privacy-safe UI analytics** in `apps/ui` and **API logs, metrics, and health** for `@trident/api`. For day-to-day commands and release checks, see [RUNBOOK.md](RUNBOOK.md).

The UI system is **safe-by-default** and is designed not to leak PII or debate content.

## Overview

The observability system provides:

- **Event tracking**: Track user interactions and system events
- **Privacy-safe**: Automatic redaction of PII and debate content
- **Strict allowlists**: Only approved event names and payload keys
- **Correlation IDs**: X-Request-ID (always), session_id (policy-controlled)
- **Adapter pattern**: Routes to console in dev, provided sink in prod

## Architecture

### Adapter Pattern

The system uses an adapter pattern with three modes:

1. **Disabled** (default): No events tracked
2. **Console** (development): Events logged to browser console
3. **Sink** (production): Events sent to configured analytics service

### Event Flow

```
trackEvent(name, payload)
  ↓
Validate event name (allowlist)
  ↓
Redact payload (remove forbidden keys, validate allowlist)
  ↓
Enrich with correlation IDs (X-Request-ID, session_id if allowed)
  ↓
Route to sink (console in dev, configured sink in prod)
```

## Configuration

### Build-Time Configuration

Set environment variables at build time:

```bash
# Enable observability (default: false)
VITE_ENABLE_OBSERVABILITY=true

# Allow session_id in events (default: false)
VITE_OBSERVABILITY_ALLOW_SESSION_ID=true
```

**Safe-by-default**: Observability is disabled unless explicitly enabled.

### Runtime Configuration

Configure a custom event sink for production:

```typescript
import { configureObservability } from '@/lib/observability';

// Example: Send to custom analytics endpoint
configureObservability({
  send: async (name, payload) => {
    await fetch('/api/analytics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, payload }),
    });
  },
});
```

**Note**: `configureObservability()` only works if `VITE_ENABLE_OBSERVABILITY=true` at build time.

## Event Allowlist

### Allowed Event Names

Only these events can be tracked:

- `run_debate_clicked`: User clicked "Run Debate" button
- `inquiry_completed`: User completed inquiry questions
- `verification_failed`: Receipt verification failed
- `export_bundle_created`: User exported a bundle
- `rate_limited`: User hit rate limit
- `error_displayed`: Error displayed to user
- `session_created`: New session created
- `page_viewed`: User navigated to a page

**Safety**: Attempts to track events not in the allowlist are silently ignored (warned in development).

### Allowed Payload Keys

Each event has a strict allowlist of payload keys:

**Common keys** (available for all events):

- `timestamp`: Event timestamp (auto-added)
- `requestId`: X-Request-ID from API (auto-added if available)
- `sessionId`: Session ID (only if `VITE_OBSERVABILITY_ALLOW_SESSION_ID=true`)

**Event-specific keys**:

- `run_debate_clicked`: `sessionId`
- `inquiry_completed`: `sessionId`, `questionCount`
- `verification_failed`: `sessionId`, `errorCode`, `verificationLevel`
- `export_bundle_created`: `sessionId`, `exportFormat`
- `rate_limited`: (none, only common keys)
- `error_displayed`: `errorCode`
- `session_created`: `sessionId`
- `page_viewed`: `sessionId`, `pageRoute`

**Safety**: Keys not in the allowlist are automatically redacted.

## Privacy Protection

### Automatic Redaction

The system automatically redacts:

1. **Forbidden keys** (always removed):
   - PII: `email`, `name`, `username`, `userId`, `ip`, `ipAddress`
   - Debate content: `query`, `question`, `answer`, `position`, `argument`, `synthesis`, `evidence`, `bundle`, `receipt`, `content`, `text`
   - Sensitive: `token`, `auth`, `password`, `secret`, `key`
   - Error messages: `message`, `errorMessage` (may contain content)

2. **Long strings** (>100 chars): Automatically redacted (likely content)

3. **Session ID**: Only included if `VITE_OBSERVABILITY_ALLOW_SESSION_ID=true`

### What is Never Transmitted

The following are **never** transmitted, even if explicitly provided:

- **Debate content**: Query text, positions, arguments, synthesis, evidence
- **PII**: Email, name, username, user ID, IP address
- **Error messages**: Full error messages (only error codes)
- **Sensitive data**: Tokens, passwords, secrets, keys
- **Long strings**: Any string >100 characters (likely content)

### What is Always Transmitted (if available)

- **X-Request-ID**: Always included if available (for correlation)
- **Event name**: Always included (validated against allowlist)
- **Timestamp**: Always included (auto-generated)
- **Error codes**: Included (not error messages)
- **Session ID**: Only if policy allows (`VITE_OBSERVABILITY_ALLOW_SESSION_ID=true`)

## Usage Examples

### Basic Event Tracking

```typescript
import { trackEvent } from '@/lib/observability';

// Track a page view
trackEvent('page_viewed', {
  pageRoute: '/debate',
  sessionId: 'session_123', // Only included if policy allows
});
```

### Convenience Functions

```typescript
import {
  trackDebateClicked,
  trackInquiryCompleted,
  trackVerificationFailed,
  trackExportCreated,
  trackRateLimited,
  trackErrorDisplayed,
  trackPageViewed,
  trackSessionCreated,
} from '@/lib/observability';

// Track debate click
trackDebateClicked('session_123');

// Track inquiry completion
trackInquiryCompleted('session_123', 5);

// Track verification failure (only error code, not message)
trackVerificationFailed('session_123', 'VERIFICATION_FAILED', 'partial');

// Track export creation
trackExportCreated('session_123', 'zip');

// Track rate limit
trackRateLimited();

// Track error display (only error code)
trackErrorDisplayed('RATE_LIMIT');

// Track page view
trackPageViewed('/debate', 'session_123');

// Track session creation
trackSessionCreated('session_123');
```

### Custom Event Sink

```typescript
import { configureObservability } from '@/lib/observability';

// Example: Send to PostHog
configureObservability({
  send: async (name, payload) => {
    if (window.posthog) {
      window.posthog.capture(name, payload);
    }
  },
});

// Example: Send to custom endpoint
configureObservability({
  send: async (name, payload) => {
    try {
      await fetch('/api/analytics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, payload }),
      });
    } catch (error) {
      // Silently fail - observability should never break the app
      console.warn('[Observability] Failed to send event:', error);
    }
  },
});
```

## Data Policy

### Safe-by-Default

- **Observability is disabled by default**: Set `VITE_ENABLE_OBSERVABILITY=true` to enable
- **Session ID is excluded by default**: Set `VITE_OBSERVABILITY_ALLOW_SESSION_ID=true` to include
- **All content is redacted**: Debate content, PII, and sensitive data are never transmitted

### What Gets Tracked

**Always tracked** (if observability enabled):

- Event names (validated against allowlist)
- Timestamps
- X-Request-ID (if available)
- Error codes (not messages)
- Page routes
- Export formats
- Question counts
- Verification levels

**Conditionally tracked**:

- Session ID (only if `VITE_OBSERVABILITY_ALLOW_SESSION_ID=true`)

**Never tracked**:

- Debate content (queries, positions, arguments, synthesis, evidence)
- PII (email, name, username, user ID, IP address)
- Error messages (only error codes)
- Sensitive data (tokens, passwords, secrets, keys)
- Long strings (>100 characters)

### Correlation IDs

**X-Request-ID**:

- Always included if available
- Extracted from API response headers
- Used for correlating events with backend requests

**Session ID**:

- Only included if `VITE_OBSERVABILITY_ALLOW_SESSION_ID=true`
- Policy-controlled for privacy compliance
- Safe-by-default (excluded unless explicitly enabled)

## Development vs Production

### Development Mode

In development (`import.meta.env.DEV === true`):

- Events are logged to browser console
- Warnings shown for invalid event names
- Full payload logged for debugging

### Production Mode

In production:

- Events sent to configured sink (if any)
- No console logging
- Silent failures (observability never breaks the app)

## Testing

### Disable Observability in Tests

```typescript
import { resetObservability } from '@/lib/observability';

beforeEach(() => {
  resetObservability(); // Disables observability
});
```

### Mock Event Sink

```typescript
import { configureObservability, getEventSink } from '@/lib/observability';

const mockSink = {
  send: vi.fn(),
};

configureObservability(mockSink);

// In test
expect(mockSink.send).toHaveBeenCalledWith(
  'page_viewed',
  expect.objectContaining({
    pageRoute: '/debate',
  }),
);
```

## Security Considerations

1. **No PII**: Email, name, username, user ID, IP address are never transmitted
2. **No Content**: Debate content (queries, positions, arguments) is never transmitted
3. **No Sensitive Data**: Tokens, passwords, secrets, keys are never transmitted
4. **Strict Allowlists**: Only approved event names and payload keys are allowed
5. **Automatic Redaction**: Forbidden keys and long strings are automatically removed
6. **Policy-Controlled**: Session ID only included if explicitly enabled
7. **Safe-by-Default**: Observability disabled unless explicitly enabled

## Compliance

The observability system is designed to comply with:

- **GDPR**: No PII transmitted by default
- **CCPA**: User data minimization
- **Privacy-by-Design**: Safe-by-default, explicit opt-in

## Troubleshooting

### Events Not Appearing

1. **Check if observability is enabled**:

   ```typescript
   import { getObservabilityMode } from '@/lib/observability';
   console.log(getObservabilityMode()); // Should be "console" or "sink"
   ```

2. **Check build-time configuration**:
   - Ensure `VITE_ENABLE_OBSERVABILITY=true` is set
   - Check `.env` or `.env.local` files

3. **Check runtime configuration**:
   - Ensure `configureObservability()` is called
   - Check that sink is properly implemented

### Events Being Redacted

If events are missing expected data:

- Check if keys are in the allowlist for that event
- Check if keys are in the forbidden list (always redacted)
- Check if session_id is allowed (`VITE_OBSERVABILITY_ALLOW_SESSION_ID=true`)

### Invalid Event Names

If you see warnings about invalid event names:

- Check that event name is in `ALLOWED_EVENT_NAMES`
- Use convenience functions instead of `trackEvent()` directly
- Contact engineering team to add new event to allowlist

## Future Enhancements

Potential future enhancements:

- Additional event types (with strict allowlist)
- Configurable redaction rules
- Event batching for performance
- Offline event queuing
- Additional correlation IDs

All enhancements will maintain the safe-by-default principle and strict privacy protections.

## API observability

The `@trident/api` service emits **JSON-friendly structured logs** (Fastify/pino), exposes **`GET /metrics`** (Prometheus text by default, `?format=json` for snapshots), and may log **`ops.alert.candidate`** when in-process thresholds are crossed in a sliding window.

### Structured log fields

- **All requests:** `requestId`, `method`, `url`, `statusCode`, `durationMs` (see `apps/api/src/logging.ts`).
- **Debate pipeline** (`debate.run.stage.*`, `debateOpsLog`): `session_id`, `model_provider`, `model_name`, `stage`, `duration_ms`, `request_id`, `event`.
- **Inquiry:** `inquiry.questions.start` / `inquiry.questions.end` with `session_id`, `duration_ms`, `question_count`, model fields.

Search logs for: `event`, `ops.alert.candidate`, `debate.run.stage.error`, `readiness check failed`.

### Metrics endpoint

| Series (examples) | Meaning |
|-------------------|--------|
| `trident_debate_run_duration_ms_p95` / `_p99` | Successful `debate/run` latency |
| `trident_inquiry_questions_duration_ms_p95` / `_p99` | Inquiry handler time |
| `trident_http_responses_total{route,status_class}` | Counts by route and `2xx`/`4xx`/`5xx` |
| `trident_api_semantic_errors_total{code}` | App codes (`EVIDENCE_STRICT_FAIL`, …) |
| `trident_prime_intellect_*` | Provider HTTP, retries, timeouts |
| `trident_db_query_duration_ms_p95`, `trident_db_p1001_total` | DB latency and unreachable errors |

Pool saturation is best monitored at Postgres or the pooler, not only from the API.

### Readiness

- **`GET /health`** — process up (no DB check).
- **`GET /health/ready`** — `SELECT 1` via Prisma; **503** if the database is unreachable.

### In-process alert logs (`ops.alert.candidate`)

When thresholds are exceeded inside a **5-minute sliding window**, the API logs **one line per alert type** (5-minute cooldown per type) with `event: "ops.alert.candidate"`:

| `alert_id` | Default threshold env | Meaning |
|------------|----------------------|--------|
| `sustained_5xx` | `OBS_ALERT_5XX_WINDOW_COUNT` (8) | Many server errors |
| `db_unreachable_p1001` | `OBS_ALERT_DB_P1001_WINDOW_COUNT` (3) | Repeated Prisma P1001 |
| `prime_timeout_spike` | `OBS_ALERT_PRIME_TIMEOUT_WINDOW_COUNT` (6) | Many Prime client timeouts |

Wire your log platform to page on `event="ops.alert.candidate"` and `severity="critical"` as policy allows. For Prometheus-only stacks, scrape `/metrics` and use **Alertmanager** rules.

#### Example Prometheus alert rules (sketch)

```yaml
groups:
  - name: trident-api
    rules:
      - alert: TridentHigh5xxRate
        expr: |
          sum(rate(trident_http_responses_total{status_class="5xx"}[5m])) > 0.05
        for: 5m
        labels:
          severity: warning
        annotations:
          summary: Elevated 5xx rate on Trident API

      - alert: TridentPrimeTimeouts
        expr: increase(trident_prime_intellect_timeout_total[10m]) > 10
        for: 5m
        labels:
          severity: warning

      - alert: TridentDatabaseUnreachable
        expr: increase(trident_db_p1001_total[5m]) > 0
        for: 2m
        labels:
          severity: critical
```

Tune windows to your traffic; low-traffic environments may need longer `for:` durations to avoid noise.

## Related documentation

- [Documentation index](README.md)
- [RUNBOOK.md](RUNBOOK.md) — Operational workflows
- [SECURITY.md](SECURITY.md) — Application security hardening
- [DEPLOY_PILOT.md](DEPLOY_PILOT.md) — Docker Compose evaluation stack
