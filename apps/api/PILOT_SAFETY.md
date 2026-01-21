# Pilot Safety Features

Operational safety features for pilot deployment of Socratic Trident.

## Features

### 1. Structured Logging with Request IDs

All API and Ledger requests include a unique request ID (`X-Request-ID` header) for tracing requests across services.

**Log Format:**
```json
{
  "level": "info",
  "requestId": "a1b2c3d4e5f6g7h8",
  "message": "Request completed",
  "timestamp": "2024-01-01T00:00:00.000Z",
  "method": "POST",
  "url": "/v1/sessions/123/debate/run",
  "statusCode": 200,
  "durationMs": 1234
}
```

**Usage:**
- Request IDs are automatically generated and included in all log entries
- Pass `X-Request-ID` header to maintain request ID across service calls
- Logs include request metadata (method, URL, IP, user agent, duration)

### 2. Metrics Endpoint

**Endpoint:** `GET /metrics`

**Formats:**
- Prometheus format (default): `GET /metrics`
- JSON format: `GET /metrics?format=json`

**Metrics:**
- `debate_run_count` - Total number of debate runs
- `debate_fail_422_count` - Total number of 422 failures (evidence strictness violations)
- `provider_error_count` - Total number of provider errors
- `avg_latency_ms` - Average request latency in milliseconds
- `p50_latency_ms` - 50th percentile latency
- `p95_latency_ms` - 95th percentile latency
- `p99_latency_ms` - 99th percentile latency

**Example Prometheus Output:**
```
# HELP debate_run_count Total number of debate runs
# TYPE debate_run_count counter
debate_run_count 42

# HELP avg_latency_ms Average request latency in milliseconds
# TYPE avg_latency_ms gauge
avg_latency_ms 1234
```

**Example JSON Output:**
```json
{
  "debate_run_count": 42,
  "debate_fail_422_count": 2,
  "provider_error_count": 1,
  "avg_latency_ms": 1234,
  "p50_latency_ms": 1000,
  "p95_latency_ms": 2000,
  "p99_latency_ms": 3000
}
```

### 3. Rate Limiting

Per-IP rate limiting to prevent abuse.

**Configuration:**
- `RATE_LIMIT_ENABLED` - Enable rate limiting (default: `true`)
- `RATE_LIMIT_MAX_REQUESTS` - Maximum requests per window (default: `100`)
- `RATE_LIMIT_WINDOW_MS` - Rate limit window in milliseconds (default: `60000` = 1 minute)

**Headers:**
- `X-RateLimit-Limit` - Maximum requests allowed
- `X-RateLimit-Remaining` - Remaining requests in current window
- `X-RateLimit-Reset` - ISO timestamp when limit resets

**Response (429 Too Many Requests):**
```json
{
  "error": "Rate limit exceeded",
  "message": "Too many requests. Limit: 100 per 60 seconds",
  "retryAfter": 30
}
```

**Disable in Dev:**
```bash
export RATE_LIMIT_ENABLED=false
```

### 4. Pilot Authentication

Bearer token authentication for pilot users.

**Header Format:**
```
Authorization: Bearer <token>
```

**Configuration:**
- `AUTH_ENABLED` - Enable authentication (default: `false` for dev)
- `AUTH_TOKENS` - Comma-separated list of valid tokens

**Usage:**
```bash
curl -H "Authorization: Bearer your-token-here" \
  http://localhost:4000/v1/sessions
```

**JavaScript/Fetch Example:**
```javascript
fetch('http://localhost:4000/v1/sessions', {
  headers: {
    'Authorization': 'Bearer your-token-here',
    'Content-Type': 'application/json'
  }
})
```

**Response (401 Unauthorized):**
```json
{
  "error": "Unauthorized",
  "message": "Missing or invalid Authorization header. Expected: Bearer <token>"
}
```

**Setup:**
```bash
# Enable auth
export AUTH_ENABLED=true

# Set tokens (comma-separated)
export AUTH_TOKENS=token1,token2,token3
```

**Exempt Endpoints:**
- `/health` - Health check (always accessible)
- `/metrics` - Metrics endpoint (always accessible)

## Environment Variables

See `ENV_EXAMPLE.md` for complete configuration.

**Quick Reference:**
```bash
# Rate limiting
RATE_LIMIT_ENABLED=true
RATE_LIMIT_MAX_REQUESTS=100
RATE_LIMIT_WINDOW_MS=60000

# Authentication
AUTH_ENABLED=false  # Set to true for production
AUTH_TOKENS=token1,token2,token3
```

## Development vs Production

**Development (default):**
- Rate limiting: Enabled (can be disabled)
- Authentication: Disabled
- Logging: Structured with request IDs

**Production:**
- Rate limiting: Enabled (required)
- Authentication: Enabled (set `AUTH_ENABLED=true`)
- Logging: Structured with request IDs

## Monitoring

1. **Metrics:** Monitor `/metrics` endpoint for operational health
2. **Logs:** Search logs by `requestId` to trace requests
3. **Rate Limits:** Monitor `429` responses to detect abuse
4. **Auth:** Monitor `401` responses to detect invalid tokens

## Best Practices

1. **Request IDs:** Always include `X-Request-ID` header when calling services
2. **Metrics:** Set up Prometheus scraping for `/metrics` endpoint
3. **Rate Limits:** Adjust limits based on pilot usage patterns
4. **Tokens:** Rotate tokens regularly and use strong random tokens
5. **Logging:** Use structured logs for easier analysis
