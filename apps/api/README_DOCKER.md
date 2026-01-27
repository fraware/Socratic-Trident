# Docker Deployment Guide

This document describes how to build and run the Socratic Trident API service in a Docker container for production deployment.

## Building the Image

```bash
# Build from repository root
docker build -f infra/docker/api/Dockerfile -t socratic-trident-api:latest .

# Or with a specific tag
docker build -f infra/docker/api/Dockerfile -t socratic-trident-api:v0.1.0-rc.1 .
```

## Running the Container

### Minimal Production Setup

```bash
docker run -d \
  --name trident-api \
  -p 4000:4000 \
  -e NODE_ENV=production \
  -e DATABASE_URL=postgresql://user:password@host:5432/trident \
  -e ALLOWED_ORIGINS=https://app.yourdomain.com \
  -e AUTH_ENABLED=true \
  -e AUTH_TOKENS=your-token-1,your-token-2 \
  -e TRIDENT_API_BASE_URL=https://api.yourdomain.com \
  -e TRIDENT_LEDGER_BASE_URL=https://ledger.yourdomain.com \
  socratic-trident-api:latest
```

### With Docker Compose

See `infra/compose/.env.pilot.example` for complete environment variable configuration.

## Required Environment Variables

### Always Required

- **`DATABASE_URL`** (required)
  - PostgreSQL connection string
  - Format: `postgresql://user:password@host:port/database`
  - Example: `postgresql://trident:password@postgres:5432/trident`

### Required in Production (`NODE_ENV=production`)

- **`ALLOWED_ORIGINS`** (required in production)
  - Comma-separated list of allowed CORS origins
  - Example: `https://app.yourdomain.com,https://www.yourdomain.com`
  - Must be set when `NODE_ENV=production`

- **`AUTH_ENABLED`** and **`AUTH_TOKENS`** (required if `AUTH_ENABLED=true`)
  - `AUTH_ENABLED=true` enables Bearer token authentication
  - `AUTH_TOKENS` must be set to a comma-separated list of valid tokens
  - Example: `AUTH_TOKENS=token1,token2,token3`
  - **Error**: If `AUTH_ENABLED=true` but `AUTH_TOKENS` is empty or missing, container will fail to start

### Optional (with defaults)

- **`NODE_ENV`** (default: `development`)
  - Set to `production` for production deployments
  - Affects validation strictness and CORS behavior

- **`PORT`** (default: `4000`)
  - API server port
  - Container exposes port 4000 by default

- **`TRIDENT_API_BASE_URL`** (default: `http://localhost:4000`)
  - Public API base URL (used for CORS and logging)
  - Should use HTTPS in production
  - Example: `https://api.yourdomain.com`

- **`TRIDENT_LEDGER_BASE_URL`** (default: `http://localhost:4001`)
  - Ledger service base URL
  - Should use HTTPS in production
  - Example: `https://ledger.yourdomain.com`

- **`RUN_MIGRATIONS`** (default: `true`)
  - Set to `false` to skip database migrations on startup
  - Useful if migrations are run separately
  - Example: `RUN_MIGRATIONS=false`

### Model Provider Configuration (Optional)

- **`USE_DEBATE_ENGINE`** (default: `false`)
  - Enable debate engine mode
  - Set to `true` to use real debate engine

- **`USE_REAL_MODELS`** (default: `false`)
  - Enable real LLM providers
  - Requires API keys below

- **`MODEL_PROVIDER`** (default: `stub`)
  - Model provider: `openai`, `anthropic`, or `stub`

- **`MODEL_NAME`** (default: `stub-model`)
  - Model name (e.g., `gpt-4o`, `claude-3-opus`)

- **`OPENAI_API_KEY`** (optional)
  - OpenAI API key for GPT models
  - **Validation**: In production, keys starting with `dev_` are rejected

- **`ANTHROPIC_API_KEY`** (optional)
  - Anthropic API key for Claude models
  - **Validation**: In production, keys starting with `dev_` are rejected

- **`TAVILY_API_KEY`** (optional)
  - Tavily Search API key for evidence retrieval
  - **Validation**: In production, keys starting with `dev_` are rejected

### Rate Limiting (Optional)

- **`RATE_LIMIT_ENABLED`** (default: `true`)
  - Enable rate limiting

- **`RATE_LIMIT_MAX_REQUESTS`** (default: `100`)
  - Maximum requests per window

- **`RATE_LIMIT_WINDOW_MS`** (default: `60000`)
  - Rate limit window in milliseconds

## Ports

- **4000**: API server port (default)
  - Configurable via `PORT` environment variable
  - Exposed by container: `-p 4000:4000`

## Health Check

The container includes a built-in health check that queries the `/health` endpoint:

```bash
# Health check endpoint
GET http://localhost:4000/health

# Expected response
{
  "status": "ok",
  "timestamp": "2026-01-22T12:00:00.000Z"
}
```

**Health Check Configuration:**
- Interval: 30 seconds
- Timeout: 3 seconds
- Start period: 10 seconds (grace period on startup)
- Retries: 3

**Manual Health Check:**
```bash
# From host
curl http://localhost:4000/health

# From container
docker exec trident-api node -e "require('http').get('http://localhost:4000/health', (r) => { process.exit(r.statusCode === 200 ? 0 : 1) })"
```

## Logging Behavior

### Log Format

The API uses Fastify's built-in logger with structured logging:

- **Request logging**: Includes request ID, method, URL, status code, duration
- **Error logging**: Includes stack traces and error details
- **Structured output**: JSON-formatted logs in production (configurable)

### Log Levels

- **Development**: Verbose logging with request/response details
- **Production**: Structured logging with request IDs and errors

### Accessing Logs

```bash
# View logs
docker logs trident-api

# Follow logs
docker logs -f trident-api

# Last 100 lines
docker logs --tail=100 trident-api

# With timestamps
docker logs -t trident-api
```

### Request IDs

Every request includes an `X-Request-ID` header for tracing:
- Generated automatically if not provided
- Included in response headers
- Used for log correlation

## Entrypoint Commands

The entrypoint script supports multiple commands:

### `start` (default)

Validates environment, runs migrations, and starts the server:

```bash
docker run socratic-trident-api:latest start
```

### `migrate`

Validates environment and runs migrations only (does not start server):

```bash
docker run socratic-trident-api:latest migrate
```

Useful for running migrations separately or in CI/CD pipelines.

### `validate`

Validates environment variables only (does not run migrations or start server):

```bash
docker run socratic-trident-api:latest validate
```

Useful for pre-flight checks.

## Error Handling

### Validation Errors

The container will **fail fast** with a clear error message if:

1. **Missing required variables:**
   ```
   ERROR: DATABASE_URL is required but not set
   ```

2. **Production mode missing ALLOWED_ORIGINS:**
   ```
   ERROR: ALLOWED_ORIGINS is required in production. Set it to a comma-separated list of allowed origins.
   ```

3. **AUTH_ENABLED=true but no tokens:**
   ```
   ERROR: AUTH_ENABLED=true but AUTH_TOKENS is not set. Provide at least one token.
   ```

4. **Dev keys in production:**
   ```
   ERROR: OPENAI_API_KEY contains dev key but NODE_ENV=production. Dev keys are only allowed in development/test environments.
   ```

### Migration Errors

If database migrations fail, the container will exit with an error:

```
ERROR: Database migration failed
```

Check database connectivity and migration files.

## Security

### Non-Root User

The container runs as a non-root user (`trident`, UID 1001) for security.

### Secrets Management

**Never commit secrets to version control:**

- Use Docker secrets or environment variable files (`.env` not committed)
- Use secrets management services (HashiCorp Vault, AWS Secrets Manager, etc.)
- Rotate keys and tokens regularly

### Production Checklist

- [ ] `NODE_ENV=production` set
- [ ] `ALLOWED_ORIGINS` configured with exact frontend domain(s)
- [ ] `AUTH_ENABLED=true` and `AUTH_TOKENS` set with strong tokens
- [ ] `DATABASE_URL` uses strong password
- [ ] No dev keys (`dev_*`) in production environment
- [ ] TLS/SSL configured (via reverse proxy)
- [ ] Container runs as non-root user (default)

## Troubleshooting

### Container Exits Immediately

1. Check logs: `docker logs trident-api`
2. Verify environment variables: `docker run --rm socratic-trident-api:latest validate`
3. Check database connectivity

### Health Check Failing

1. Verify server is running: `docker exec trident-api ps aux`
2. Check port binding: `docker port trident-api`
3. Test health endpoint manually: `curl http://localhost:4000/health`

### Migration Issues

1. Verify database connection: Check `DATABASE_URL`
2. Check migration files: Ensure Prisma migrations are up to date
3. Run migrations manually: `docker run --rm -e DATABASE_URL=... socratic-trident-api:latest migrate`

### Permission Errors

The container runs as non-root. If you encounter permission errors:

1. Check file ownership in mounted volumes
2. Ensure data directories are writable by UID 1001
3. Avoid mounting host directories with restrictive permissions

## Example Docker Compose

```yaml
services:
  api:
    build:
      context: ../..
      dockerfile: infra/docker/api/Dockerfile
    container_name: trident-api
    environment:
      NODE_ENV: production
      DATABASE_URL: postgresql://trident:password@postgres:5432/trident
      ALLOWED_ORIGINS: https://app.yourdomain.com
      AUTH_ENABLED: "true"
      AUTH_TOKENS: token1,token2
      TRIDENT_API_BASE_URL: https://api.yourdomain.com
      TRIDENT_LEDGER_BASE_URL: https://ledger.yourdomain.com
    ports:
      - "4000:4000"
    depends_on:
      postgres:
        condition: service_healthy
    restart: unless-stopped
```

## Additional Resources

- Environment variables: `infra/compose/.env.pilot.example`
- Deployment guide: `docs/DEPLOY_PILOT.md`
- Infrastructure overview: `infra/README.md`
