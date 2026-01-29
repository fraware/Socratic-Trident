# Docker Deployment Guide

This document describes how to build and run the Socratic Trident Ledger service in a Docker container for production deployment.

## Building the Image

```bash
# Build from repository root
docker build -f infra/docker/ledger/Dockerfile -t socratic-trident-ledger:latest .

# Or with a specific tag
docker build -f infra/docker/ledger/Dockerfile -t socratic-trident-ledger:v0.1.0-rc.1 .
```

## Running the Container

### Minimal Production Setup

```bash
docker run -d \
  --name trident-ledger \
  -p 4001:4001 \
  -v ledger-data:/app/data \
  -e NODE_ENV=production \
  -e LEDGER_PUBKEY_ED25519=your-ledger-public-key-base64url \
  -e LEDGER_SECRETKEY_ED25519=your-ledger-secret-key-base64url \
  -e ALLOWED_ORIGINS=https://app.yourdomain.com \
  -e TRIDENT_LEDGER_BASE_URL=https://ledger.yourdomain.com \
  -e LEDGER_LOG_PATH=/app/data/log.jsonl \
  socratic-trident-ledger:latest
```

### With Docker Compose

```yaml
services:
  ledger:
    build:
      context: ../..
      dockerfile: infra/docker/ledger/Dockerfile
    container_name: trident-ledger
    environment:
      NODE_ENV: production
      LEDGER_PUBKEY_ED25519: ${LEDGER_PUBKEY_ED25519}
      LEDGER_SECRETKEY_ED25519: ${LEDGER_SECRETKEY_ED25519}
      ALLOWED_ORIGINS: ${ALLOWED_ORIGINS}
      TRIDENT_LEDGER_BASE_URL: ${TRIDENT_LEDGER_BASE_URL}
      LEDGER_LOG_PATH: /app/data/log.jsonl
    ports:
      - "4001:4001"
    volumes:
      - ledger-data:/app/data
    restart: unless-stopped

volumes:
  ledger-data:
```

## Required Environment Variables

### Required in Production (`NODE_ENV=production`)

- **`LEDGER_PUBKEY_ED25519`** (required in production)
  - Ledger Ed25519 public key (base64url-encoded)
  - **Error**: Container will fail to start if missing in production
  - **Dev Key Rejection**: Keys starting with `dev_`, `test_`, `example_`, `TEST_`, or `EXAMPLE_` are rejected in production
  - Generate using: `pnpm --filter @trident/canonical generate-keypair` or `./infra/scripts/gen_keys_ed25519.sh`
  - **Format**: Must be base64url-encoded (A-Z, a-z, 0-9, -, _ only, no padding)

- **`LEDGER_SECRETKEY_ED25519`** (required in production)
  - Ledger Ed25519 secret key (base64url-encoded)
  - **Error**: Container will fail to start if missing in production
  - **Dev Key Rejection**: Keys starting with `dev_`, `test_`, `example_`, `TEST_`, or `EXAMPLE_` are rejected in production
  - Generate using: `pnpm --filter @trident/canonical generate-keypair` or `./infra/scripts/gen_keys_ed25519.sh`
  - **Format**: Must be base64url-encoded (A-Z, a-z, 0-9, -, _ only, no padding)
  - **Security**: Never commit to version control

- **`ALLOWED_ORIGINS`** (required in production)
  - Comma-separated list of allowed CORS origins
  - Example: `https://app.yourdomain.com,https://api.yourdomain.com`
  - **Error**: Container will fail to start if missing in production

### Optional (with defaults)

- **`NODE_ENV`** (default: `development`)
  - Set to `production` for production deployments
  - Affects validation strictness and key requirements
  - In non-production mode, dev keys are auto-generated if not provided

- **`PORT` or `LEDGER_PORT`** (default: `4001`)
  - Ledger server port
  - Container exposes port 4001 by default
  - Either `PORT` or `LEDGER_PORT` can be used

- **`TRIDENT_LEDGER_BASE_URL`** (default: `http://localhost:4001`)
  - Public Ledger base URL (used for logging)
  - Should use HTTPS in production
  - Example: `https://ledger.yourdomain.com`

- **`LEDGER_LOG_PATH`** (default: `/app/data/log.jsonl`)
  - Path to the ledger log file (JSONL format)
  - **Must be within a mounted volume for persistence** (see [Volumes](#volumes) section)
  - Default: `/app/data/log.jsonl` (maps to volume mount point)
  - **Note**: Directory will be created automatically if it doesn't exist
  - **Important**: Set this to a path within your volume mount (e.g., `/app/data/log.jsonl` for volume mounted at `/app/data`)

## Volumes

### Ledger Log Persistence

The ledger log **must be persisted** across container restarts using a volume mount. The `LEDGER_LOG_PATH` environment variable controls where the log file is written.

**Volume Mapping:**
- **Default mount point**: `/app/data` (container path)
- **Default log file**: `/app/data/log.jsonl` (set via `LEDGER_LOG_PATH`)
- **Volume mount**: Map a host volume or named volume to `/app/data`

**Example Volume Mounts:**

```bash
# Named volume (recommended for production)
docker run -v ledger-data:/app/data \
  -e LEDGER_LOG_PATH=/app/data/log.jsonl \
  socratic-trident-ledger:latest

# Bind mount (for development or specific host paths)
docker run -v /host/path/to/data:/app/data \
  -e LEDGER_LOG_PATH=/app/data/log.jsonl \
  socratic-trident-ledger:latest

# Custom log path within volume
docker run -v ledger-data:/app/data \
  -e LEDGER_LOG_PATH=/app/data/logs/ledger.jsonl \
  socratic-trident-ledger:latest
```

**Volume Configuration:**
- **Mount point**: `/app/data` (or custom path - ensure `LEDGER_LOG_PATH` matches)
- **Log file**: `log.jsonl` (append-only JSONL format, filename set by `LEDGER_LOG_PATH`)
- **Permissions**: Directory must be writable by UID 1001 (trident user)
- **Persistence**: Log persists across container restarts when volume is mounted

**Important**: 
- The ledger log is append-only and contains all commitment records
- Loss of this file means loss of the transparency log history
- Always use a volume mount in production to ensure persistence
- The log file path (`LEDGER_LOG_PATH`) must be within the mounted volume directory

### Example Volume Setup

```yaml
# docker-compose.yml
volumes:
  ledger-data:
    driver: local
    driver_opts:
      type: none
      o: bind
      device: /var/lib/trident/ledger-data
```

Or use a named volume (managed by Docker):

```yaml
volumes:
  ledger-data:
```

## Ports

- **4001**: Ledger server port (default)
  - Configurable via `PORT` or `LEDGER_PORT` environment variable
  - Exposed by container: `EXPOSE 4001`
  - Map to host: `-p 4001:4001` (or custom host port: `-p 8080:4001`)
  - Used for HTTP API endpoints: `/health`, `/v1/sth`, `/v1/append`, `/v1/inclusion-proof`, `/v1/consistency-proof`

## Health Check

The container includes a built-in health check that queries the `/health` endpoint:

```bash
# Health check endpoint
GET http://localhost:4001/health

# Expected response
{
  "status": "ok"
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
curl http://localhost:4001/health

# From container
docker exec trident-ledger node -e "require('http').get('http://localhost:4001/health', (r) => { process.exit(r.statusCode === 200 ? 0 : 1) })"
```

## Logging Behavior

### Log Format

The Ledger uses Fastify's built-in logger with structured logging:

- **Request logging**: Includes request ID, method, URL, status code, duration
- **Error logging**: Includes stack traces and error details
- **Structured output**: JSON-formatted logs in production (configurable)

### Log Levels

- **Development**: Verbose logging with request/response details
- **Production**: Structured logging with request IDs and errors

### Accessing Logs

```bash
# View logs
docker logs trident-ledger

# Follow logs
docker logs -f trident-ledger

# Last 100 lines
docker logs --tail=100 trident-ledger

# With timestamps
docker logs -t trident-ledger
```

### Request IDs

Every request includes an `X-Request-ID` header for tracing:
- Generated automatically if not provided
- Included in response headers
- Used for log correlation

## Entrypoint Commands

The entrypoint script supports multiple commands:

### `start` (default)

Validates environment, sets up log directory, and starts the server:

```bash
docker run socratic-trident-ledger:latest start
```

### `validate`

Validates environment variables and log directory setup (does not start server):

```bash
docker run socratic-trident-ledger:latest validate
```

Useful for pre-flight checks.

## Error Handling

### Validation Errors

The container will **fail fast** with a clear error message if:

1. **Missing LEDGER keys in production:**
   ```
   ERROR: LEDGER_PUBKEY_ED25519 is required in production but not set. Generate keys using: ./infra/scripts/gen_keys_ed25519.sh
   ```

2. **Missing ALLOWED_ORIGINS in production:**
   ```
   ERROR: ALLOWED_ORIGINS is required in production. Set it to a comma-separated list of allowed origins.
   ```

3. **Dev keys in production:**
   ```
   ERROR: LEDGER_PUBKEY_ED25519 contains dev key marker 'dev_' but NODE_ENV=production. Dev keys are only allowed in development/test environments.
   ```
   
   **Dev Key Detection Rule**: Keys are rejected if they start with any of these prefixes:
   - `dev_` (lowercase)
   - `test_` (lowercase)
   - `example_` (lowercase)
   - `TEST_` (uppercase)
   - `EXAMPLE_` (uppercase)
   
   This ensures production deployments use properly generated Ed25519 keys, not test/development keys.

4. **Log directory not writable:**
   ```
   ERROR: Log directory is not writable: /app/data. Check volume mount permissions.
   ```

## Security

### Non-Root User

The container runs as a non-root user (`trident`, UID 1001) for security.

### Key Management

**Never commit keys to version control:**

- Use Docker secrets or environment variable files (`.env` not committed)
- Use secrets management services (HashiCorp Vault, AWS Secrets Manager, etc.)
- Rotate keys regularly (requires coordination with API service)

**Key Generation:**
```bash
# Generate Ed25519 key pair
pnpm --filter @trident/canonical generate-keypair

# Output will show:
# Public key: <base64url-encoded>
# Secret key: <base64url-encoded>
```

### Production Checklist

- [ ] `NODE_ENV=production` set
- [ ] `LEDGER_PUBKEY_ED25519` and `LEDGER_SECRETKEY_ED25519` set with production keys (not dev keys)
- [ ] Keys do not start with `dev_`, `test_`, `example_`, `TEST_`, or `EXAMPLE_` (dev key detection)
- [ ] `ALLOWED_ORIGINS` configured with exact frontend/API domain(s)
- [ ] Ledger log volume mounted and persistent (e.g., `-v ledger-data:/app/data`)
- [ ] `LEDGER_LOG_PATH` points to volume-mounted directory (default: `/app/data/log.jsonl`)
- [ ] Health check endpoint accessible (`/health` on port 4001)
- [ ] TLS/SSL configured (via reverse proxy)
- [ ] Container runs as non-root user (default: `trident`, UID 1001)

## Troubleshooting

### Container Exits Immediately

1. Check logs: `docker logs trident-ledger`
2. Verify environment variables: `docker run --rm socratic-trident-ledger:latest validate`
3. Check for missing required keys in production mode

### Health Check Failing

1. Verify server is running: `docker exec trident-ledger ps aux`
2. Check port binding: `docker port trident-ledger`
3. Test health endpoint manually: `curl http://localhost:4001/health`

### Log Persistence Issues

1. **Check volume mount:**
   ```bash
   docker inspect trident-ledger | grep -A 10 Mounts
   ```

2. **Verify log directory exists and is writable:**
   ```bash
   docker exec trident-ledger ls -la /app/data
   docker exec trident-ledger touch /app/data/test.txt
   ```

3. **Check log file:**
   ```bash
   docker exec trident-ledger cat /app/data/log.jsonl
   ```

### Permission Errors

The container runs as non-root (UID 1001). If you encounter permission errors:

1. Check volume ownership:
   ```bash
   # On host
   ls -la /var/lib/trident/ledger-data
   sudo chown -R 1001:1001 /var/lib/trident/ledger-data
   ```

2. Ensure data directories are writable by UID 1001
3. Avoid mounting host directories with restrictive permissions

### Key Validation Errors

If you see errors about missing or invalid keys:

1. **Verify keys are set:**
   ```bash
   docker exec trident-ledger env | grep LEDGER_
   ```

2. **Check key format:** Keys should be base64url-encoded Ed25519 keys
3. **Regenerate keys if needed:**
   ```bash
   pnpm --filter @trident/canonical generate-keypair
   ```

## Ledger Log Management

### Backup

```bash
# Backup ledger log
docker exec trident-ledger cat /app/data/log.jsonl > ledger-backup-$(date +%Y%m%d).jsonl

# Or from volume
docker run --rm -v ledger-data:/data -v $(pwd):/backup alpine \
  cp /data/log.jsonl /backup/ledger-backup-$(date +%Y%m%d).jsonl
```

### Restore

```bash
# Restore ledger log (replace existing)
docker exec -i trident-ledger sh -c 'cat > /app/data/log.jsonl' < ledger-backup.jsonl

# Or from volume
docker run --rm -v ledger-data:/data -v $(pwd):/backup alpine \
  cp /backup/ledger-backup.jsonl /data/log.jsonl
```

**Warning**: Restoring a ledger log should only be done in exceptional circumstances. The ledger is designed to be append-only.

### Log Rotation

The ledger log is append-only and grows over time. For production:

1. **Monitor log size:**
   ```bash
   docker exec trident-ledger du -h /app/data/log.jsonl
   ```

2. **Consider log rotation** (future enhancement):
   - Archive old logs
   - Implement log compaction if needed
   - Monitor disk space

## Additional Resources

- Environment variables: `infra/compose/.env.pilot.example`
- Deployment guide: `docs/DEPLOY_PILOT.md`
- Infrastructure overview: `infra/README.md`
- API Docker guide: `apps/api/README_DOCKER.md`
