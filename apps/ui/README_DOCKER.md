# Docker Deployment Guide

This document describes how to build and run the Socratic Trident UI in a Docker container for production deployment.

## Building the Image

```bash
# Build from repository root
docker build -f infra/docker/ui/Dockerfile -t socratic-trident-ui:latest .

# Or with a specific tag
docker build -f infra/docker/ui/Dockerfile -t socratic-trident-ui:v0.1.0-rc.1 .
```

## Running the Container

### Minimal Production Setup

```bash
docker run -d \
  --name trident-ui \
  -p 8080:80 \
  -e VITE_TRIDENT_API_BASE_URL=https://api.yourdomain.com \
  -e VITE_TRIDENT_LEDGER_BASE_URL=https://ledger.yourdomain.com \
  socratic-trident-ui:latest
```

### With Docker Compose

```yaml
services:
  ui:
    build:
      context: ../..
      dockerfile: infra/docker/ui/Dockerfile
    container_name: trident-ui
    environment:
      VITE_TRIDENT_API_BASE_URL: ${TRIDENT_API_BASE_URL}
      VITE_TRIDENT_LEDGER_BASE_URL: ${TRIDENT_LEDGER_BASE_URL}
      VITE_TRIDENT_AUTH_TOKEN: ${VITE_TRIDENT_AUTH_TOKEN:-}
    ports:
      - "8080:80"
    restart: unless-stopped
```

## Runtime Configuration

The UI uses a **runtime configuration strategy** that allows changing API/Ledger URLs without rebuilding the image.

### How It Works

1. **Build time**: Vite builds the UI with default/placeholder values
2. **Container start**: Entrypoint script generates `config.json` from environment variables
3. **Runtime**: UI loads `config.json` from `/config.json` and uses it (overrides build-time defaults)

### Configuration Priority

The UI reads configuration in this order:
1. **Runtime config.json** (highest priority) - Generated from env vars at container start
2. **Build-time env vars** (VITE_*) - Used if config.json doesn't have the value
3. **Defaults** - Fallback values

## Environment Variables

### Required

- **`VITE_TRIDENT_API_BASE_URL`** (recommended)
  - Base URL for the Trident API server
  - Example: `https://api.yourdomain.com`
  - **Note**: If not set, UI will use default `http://localhost:4000`
  - **Runtime config field**: `apiBaseUrl`

- **`VITE_TRIDENT_LEDGER_BASE_URL`** (recommended)
  - Base URL for the Trident Ledger/Transparency server
  - Example: `https://ledger.yourdomain.com`
  - **Note**: If not set, UI will use default `http://localhost:4001`
  - **Runtime config field**: `ledgerBaseUrl`

### Optional

- **`VITE_TRIDENT_AUTH_TOKEN`** (optional)
  - Bearer token for authenticated API requests
  - When set, sent as `Authorization: Bearer <token>` header
  - **Security**: Never commit to version control
  - **Runtime config field**: `authToken`
  - **Note**: Can be set at runtime via config.json for secure token management

- **`VITE_ENABLE_DEBUG_PANEL`** (default: `false` in production)
  - Enable debug panel in UI
  - Set to `true` to enable, `false` to disable
  - **Runtime config field**: `enableDebugPanel`

- **`VITE_ENABLE_LOCAL_CACHE`** (default: `true`)
  - Enable local caching of debate results
  - **Runtime config field**: `enableLocalCache`

- **`VITE_ENABLE_FULL_VERIFIER`** (default: `true` in production)
  - Enable full receipt verification using `@trident/verifier`
  - **Runtime config field**: `enableFullVerifier`

- **`VITE_VERIFIER_PUBLIC_KEY`** (optional)
  - Ed25519 public key for verifying publisher signatures
  - **Runtime config field**: `verifierPublicKey`

- **`VITE_CACHE_TTL_MS`** (default: `86400000` = 24 hours)
  - TTL for cached debate results in milliseconds
  - **Runtime config field**: `cacheTtlMs`

- **`VITE_REQUEST_TIMEOUT_MS`** (default: `30000` = 30 seconds)
  - API request timeout in milliseconds
  - **Runtime config field**: `requestTimeoutMs`

- **`VITE_BASE_PATH`** (default: `/`)
  - Base path for routing (e.g., `/app` for subdirectory deployments)
  - **Runtime config field**: `basePath`
  - **Note**: Must match nginx base path configuration if using subdirectory

## Runtime Config Fields

The generated `config.json` file contains the following fields (all optional):

```json
{
  "apiBaseUrl": "https://api.yourdomain.com",
  "ledgerBaseUrl": "https://ledger.yourdomain.com",
  "authToken": "your-auth-token",
  "enableDebugPanel": false,
  "enableLocalCache": true,
  "enableFullVerifier": true,
  "verifierPublicKey": "base64-encoded-public-key",
  "cacheTtlMs": 86400000,
  "requestTimeoutMs": 30000,
  "basePath": "/"
}
```

### Field Descriptions

- **`apiBaseUrl`**: Base URL for the Trident API server
- **`ledgerBaseUrl`**: Base URL for the Trident Ledger/Transparency server
- **`authToken`**: Bearer token for authenticated API requests (optional, never commit to version control)
- **`enableDebugPanel`**: Enable debug panel in UI (default: false in production)
- **`enableLocalCache`**: Enable local caching of debate results (default: true)
- **`enableFullVerifier`**: Enable full receipt verification (default: true in production)
- **`verifierPublicKey`**: Ed25519 public key for verifying publisher signatures
- **`cacheTtlMs`**: TTL for cached debate results in milliseconds (default: 86400000)
- **`requestTimeoutMs`**: API request timeout in milliseconds (default: 30000)
- **`basePath`**: Base path for routing (default: "/")

## Setting API/Ledger URLs

### Method 1: Environment Variables (Recommended)

Set environment variables when starting the container:

```bash
docker run -d \
  -e VITE_TRIDENT_API_BASE_URL=https://api.yourdomain.com \
  -e VITE_TRIDENT_LEDGER_BASE_URL=https://ledger.yourdomain.com \
  socratic-trident-ui:latest
```

The entrypoint script will generate `config.json` from these variables.

### Method 2: Docker Compose

```yaml
services:
  ui:
    environment:
      VITE_TRIDENT_API_BASE_URL: ${TRIDENT_API_BASE_URL}
      VITE_TRIDENT_LEDGER_BASE_URL: ${TRIDENT_LEDGER_BASE_URL}
```

### Method 3: Manual config.json (Advanced)

You can mount a custom `config.json` file:

```bash
docker run -d \
  -v /path/to/config.json:/usr/share/nginx/html/config.json:ro \
  socratic-trident-ui:latest
```

**Note**: If you mount a custom config.json, the entrypoint script will still generate one, but your mounted file will take precedence (nginx serves mounted files over generated ones).

## Auth Token Strategy

### Option 1: Environment Variable (Runtime Injection)

Set `VITE_TRIDENT_AUTH_TOKEN` as an environment variable:

```bash
docker run -d \
  -e VITE_TRIDENT_AUTH_TOKEN=your-token-here \
  socratic-trident-ui:latest
```

The token will be injected into `config.json` at container start.

**Pros:**
- Token not in build artifact
- Can be changed without rebuild
- Works with Docker secrets

**Cons:**
- Token visible in container environment (use Docker secrets for production)

### Option 2: Docker Secrets (Recommended for Production)

```yaml
services:
  ui:
    secrets:
      - ui_auth_token
    environment:
      VITE_TRIDENT_AUTH_TOKEN_FILE: /run/secrets/ui_auth_token

secrets:
  ui_auth_token:
    file: ./secrets/auth_token.txt
```

Then modify the entrypoint script to read from the file if `VITE_TRIDENT_AUTH_TOKEN_FILE` is set.

### Option 3: Manual config.json Mount

Mount a `config.json` file with the token:

```bash
docker run -d \
  -v /secure/path/config.json:/usr/share/nginx/html/config.json:ro \
  socratic-trident-ui:latest
```

**Pros:**
- Token never in environment
- Full control over config

**Cons:**
- Requires managing config file separately
- More complex deployment

### Option 4: No Token (Public Access)

If the API doesn't require authentication, simply don't set `VITE_TRIDENT_AUTH_TOKEN`. The UI will make unauthenticated requests.

## Ports

- **80**: Nginx server port (internal)
  - Expose to host: `-p 8080:80` (or any port)
  - Nginx serves on port 80 inside the container

## Health Check

The container includes a built-in health check:

```bash
# Health check endpoint
GET http://localhost/health

# Expected response
ok
```

**Health Check Configuration:**
- Interval: 30 seconds
- Timeout: 3 seconds
- Start period: 5 seconds (grace period on startup)
- Retries: 3

**Manual Health Check:**
```bash
# From host
curl http://localhost:8080/health

# From container
docker exec trident-ui wget -q -O- http://localhost/health
```

## Changing Configuration Without Rebuild

To change API/Ledger URLs without rebuilding:

1. **Stop container:**
   ```bash
   docker stop trident-ui
   ```

2. **Update environment variables:**
   ```bash
   docker run -d \
     --name trident-ui \
     -p 8080:80 \
     -e VITE_TRIDENT_API_BASE_URL=https://new-api.yourdomain.com \
     -e VITE_TRIDENT_LEDGER_BASE_URL=https://new-ledger.yourdomain.com \
     socratic-trident-ui:latest
   ```

3. **Verify:**
   ```bash
   # Check config.json was generated
   docker exec trident-ui cat /usr/share/nginx/html/config.json
   
   # Test UI loads
   curl http://localhost:8080
   ```

**Note**: The same image can be used across multiple environments by changing only environment variables.

## Entrypoint Commands

The entrypoint script supports multiple commands:

### `start` (default)

Generates config.json and starts nginx:

```bash
docker run socratic-trident-ui:latest start
```

### `generate-config`

Generates config.json only (does not start nginx):

```bash
docker run socratic-trident-ui:latest generate-config
```

Useful for pre-flight checks or debugging.

## Nginx Configuration

The container uses a custom nginx configuration (`infra/docker/ui/nginx.conf`) that:

- Serves static files from `/usr/share/nginx/html`
- Supports SPA routing (all routes serve `index.html`)
- Enables gzip compression
- Sets security headers
- Configures cache control (static assets cached, `config.json` and `index.html` not cached)
- Provides health check endpoint at `/health`

## Troubleshooting

### UI Not Loading

1. **Check container is running:**
   ```bash
   docker ps | grep trident-ui
   ```

2. **Check nginx logs:**
   ```bash
   docker logs trident-ui
   ```

3. **Verify config.json exists:**
   ```bash
   docker exec trident-ui cat /usr/share/nginx/html/config.json
   ```

4. **Test nginx directly:**
   ```bash
   docker exec trident-ui wget -q -O- http://localhost/
   ```

### Config.json Not Generated

1. **Check entrypoint script executed:**
   ```bash
   docker logs trident-ui | grep "Generating runtime configuration"
   ```

2. **Verify environment variables:**
   ```bash
   docker exec trident-ui env | grep VITE_
   ```

3. **Manually generate config:**
   ```bash
   docker exec trident-ui /usr/local/bin/docker-entrypoint.sh generate-config
   ```

### API Connection Issues

1. **Verify config.json has correct URLs:**
   ```bash
   docker exec trident-ui cat /usr/share/nginx/html/config.json | jq
   ```

2. **Check browser console** for CORS or connection errors

3. **Test API URLs directly:**
   ```bash
   curl https://api.yourdomain.com/health
   curl https://ledger.yourdomain.com/health
   ```

### CORS Errors

If you see CORS errors, ensure:

1. **API/Ledger CORS is configured** to allow your UI origin
2. **ALLOWED_ORIGINS** includes your UI domain in API/Ledger services
3. **UI is accessing API/Ledger via correct URLs** (check config.json)

## Security

### Security Headers

The nginx configuration includes security headers:
- `X-Frame-Options: SAMEORIGIN`
- `X-Content-Type-Options: nosniff`
- `X-XSS-Protection: 1; mode=block`
- `Referrer-Policy: strict-origin-when-cross-origin`

### Token Management

**Never commit tokens to version control:**

- Use Docker secrets for production
- Use environment variables with secrets management
- Mount config.json from secure storage
- Rotate tokens regularly

### Production Checklist

- [ ] `VITE_TRIDENT_API_BASE_URL` set to production API URL (HTTPS)
- [ ] `VITE_TRIDENT_LEDGER_BASE_URL` set to production Ledger URL (HTTPS)
- [ ] `VITE_TRIDENT_AUTH_TOKEN` set via Docker secrets (if required)
- [ ] `VITE_ENABLE_DEBUG_PANEL=false` in production
- [ ] TLS/SSL configured (via reverse proxy)
- [ ] CORS configured on API/Ledger services
- [ ] Security headers enabled (default)

## Example Docker Compose

```yaml
services:
  ui:
    build:
      context: ../..
      dockerfile: infra/docker/ui/Dockerfile
    container_name: trident-ui
    environment:
      VITE_TRIDENT_API_BASE_URL: ${TRIDENT_API_BASE_URL:-https://api.yourdomain.com}
      VITE_TRIDENT_LEDGER_BASE_URL: ${TRIDENT_LEDGER_BASE_URL:-https://ledger.yourdomain.com}
      VITE_TRIDENT_AUTH_TOKEN: ${VITE_TRIDENT_AUTH_TOKEN:-}
      VITE_ENABLE_DEBUG_PANEL: "false"
    ports:
      - "8080:80"
    restart: unless-stopped
    depends_on:
      - api
      - ledger
```

## Additional Resources

- Environment variables: `infra/compose/.env.pilot.example`
- Deployment guide: `docs/DEPLOY_PILOT.md`
- Infrastructure overview: `infra/README.md`
- API Docker guide: `apps/api/README_DOCKER.md`
- Ledger Docker guide: `apps/ledger/README_DOCKER.md`
