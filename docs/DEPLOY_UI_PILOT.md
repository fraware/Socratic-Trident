# UI Pilot Deployment Guide

This guide describes how to deploy the Socratic Trident UI for pilot deployments with runtime configuration support. The UI can be configured without rebuilding the Docker image by changing environment variables.

## Overview

The UI uses a **runtime configuration strategy** that allows changing API/Ledger URLs and other settings without rebuilding the Docker image:

1. **Build time**: Vite builds the UI with default/placeholder values
2. **Container start**: Entrypoint script generates `/config.json` from environment variables
3. **Runtime**: UI loads `/config.json` and uses it (overrides build-time defaults)

This enables:
- Same Docker image for multiple environments (staging, production)
- Configuration changes via environment variables + container restart (no rebuild)
- Secure token management (tokens injected at runtime, not in image)

## Prerequisites

- Docker 24.0+ installed
- Access to API and Ledger services (running or accessible)
- Domain names configured (or use IP addresses for testing)

## Building the Image

Build the UI Docker image from the repository root:

```bash
# Build from repository root
docker build -f infra/docker/ui/Dockerfile -t socratic-trident-ui:latest .

# Or with a specific tag
docker build -f infra/docker/ui/Dockerfile -t socratic-trident-ui:v0.1.0-rc.1 .
```

**Note**: The build process:
- Compiles TypeScript and bundles assets with Vite
- Produces static files in `dist/` directory
- Copies files to nginx image for serving
- No runtime configuration is embedded (config.json generated at container start)

## Running the Container

### Minimal Production Setup

```bash
docker run -d \
  --name trident-ui \
  -p 8080:80 \
  -e TRIDENT_API_BASE_URL=https://api.yourdomain.com \
  -e TRIDENT_LEDGER_BASE_URL=https://ledger.yourdomain.com \
  socratic-trident-ui:latest
```

### With Authentication Token

```bash
docker run -d \
  --name trident-ui \
  -p 8080:80 \
  -e TRIDENT_API_BASE_URL=https://api.yourdomain.com \
  -e TRIDENT_LEDGER_BASE_URL=https://ledger.yourdomain.com \
  -e TRIDENT_AUTH_TOKEN=your-auth-token-here \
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
      TRIDENT_API_BASE_URL: ${TRIDENT_API_BASE_URL}
      TRIDENT_LEDGER_BASE_URL: ${TRIDENT_LEDGER_BASE_URL}
      TRIDENT_AUTH_TOKEN: ${TRIDENT_AUTH_TOKEN:-}
    ports:
      - "8080:80"
    restart: unless-stopped
```

## Environment Variables

### Required (for Production)

- **`TRIDENT_API_BASE_URL`** (required)
  - Base URL for the Trident API server
  - Example: `https://api.yourdomain.com`
  - **Note**: Must use HTTPS in production
  - **Backward compatibility**: `VITE_TRIDENT_API_BASE_URL` also supported

- **`TRIDENT_LEDGER_BASE_URL`** (required)
  - Base URL for the Trident Ledger/Transparency server
  - Example: `https://ledger.yourdomain.com`
  - **Note**: Must use HTTPS in production
  - **Backward compatibility**: `VITE_TRIDENT_LEDGER_BASE_URL` also supported

### Optional

- **`TRIDENT_AUTH_TOKEN`** (optional)
  - Bearer token for authenticated API requests
  - When set, sent as `Authorization: Bearer <token>` header
  - **Security**: Never commit to version control
  - **Backward compatibility**: `VITE_TRIDENT_AUTH_TOKEN` also supported

- **`ENABLE_DEBUG_PANEL`** (default: `false` in production)
  - Enable debug panel in UI
  - Set to `true` to enable, `false` to disable
  - **Backward compatibility**: `VITE_ENABLE_DEBUG_PANEL` also supported

- **`ENABLE_LOCAL_CACHE`** (default: `true`)
  - Enable local caching of debate results
  - Set to `true` to enable, `false` to disable
  - **Backward compatibility**: `VITE_ENABLE_LOCAL_CACHE` also supported

- **`ENABLE_FULL_VERIFIER`** (default: `true` in production)
  - Enable full receipt verification using `@trident/verifier`
  - Set to `true` to enable, `false` to disable (fallback mode)
  - **Backward compatibility**: `VITE_ENABLE_FULL_VERIFIER` also supported

- **`VERIFIER_PUBLIC_KEY`** (optional)
  - Ed25519 public key for verifying publisher signatures
  - Required when `ENABLE_FULL_VERIFIER=true`
  - **Backward compatibility**: `VITE_VERIFIER_PUBLIC_KEY` also supported

- **`CACHE_TTL_MS`** (default: `86400000` = 24 hours)
  - TTL for cached debate results in milliseconds
  - **Backward compatibility**: `VITE_CACHE_TTL_MS` also supported

- **`REQUEST_TIMEOUT_MS`** (default: `30000` = 30 seconds)
  - API request timeout in milliseconds
  - **Backward compatibility**: `VITE_REQUEST_TIMEOUT_MS` also supported

- **`BASE_PATH`** (default: `/`)
  - Base path for routing (e.g., `/app` for subdirectory deployments)
  - **Backward compatibility**: `VITE_BASE_PATH` also supported

## Runtime Configuration

### How It Works

1. **Container starts**: Entrypoint script (`docker-entrypoint.sh`) runs
2. **Config generation**: Script reads environment variables and generates `/usr/share/nginx/html/config.json`
3. **Nginx serves**: Nginx serves static files including `config.json` at `/config.json`
4. **UI loads**: UI fetches `/config.json` on startup and uses values (overrides build-time defaults)

### Configuration Priority

The UI reads configuration in this order (highest to lowest priority):

1. **Runtime config.json** - Generated from env vars at container start (highest priority)
2. **Build-time env vars** (VITE_*) - Used if config.json doesn't have the value
3. **Defaults** - Fallback values

### Generated config.json Format

The entrypoint script generates a JSON file with this structure:

```json
{
  "apiBaseUrl": "https://api.yourdomain.com",
  "ledgerBaseUrl": "https://ledger.yourdomain.com",
  "authToken": "your-token-here",
  "enableDebugPanel": false,
  "enableLocalCache": true,
  "enableFullVerifier": true,
  "verifierPublicKey": "base64-encoded-key",
  "cacheTtlMs": 86400000,
  "requestTimeoutMs": 30000,
  "basePath": "/"
}
```

**Note**: Only fields that are set via environment variables are included in the generated config.json.

## Changing Configuration Without Rebuild

To change API/Ledger URLs or other settings:

1. **Update environment variables**:
   ```bash
   # Stop container
   docker stop trident-ui
   
   # Update environment variables (via docker run or docker-compose)
   docker run -d \
     --name trident-ui \
     -p 8080:80 \
     -e TRIDENT_API_BASE_URL=https://new-api.yourdomain.com \
     -e TRIDENT_LEDGER_BASE_URL=https://new-ledger.yourdomain.com \
     socratic-trident-ui:latest
   ```

2. **Or restart with new env vars**:
   ```bash
   # If using docker-compose, update .env file and restart
   docker-compose restart ui
   ```

3. **Verify config.json was regenerated**:
   ```bash
   docker exec trident-ui cat /usr/share/nginx/html/config.json
   ```

4. **Reload browser**: The UI will fetch the new config.json on next page load

**No rebuild required**: The same Docker image works with different configurations.

## Ports

- **80**: Nginx HTTP server port (container internal)
- **8080**: Default host port mapping (configurable)
- Map to host: `-p 8080:80` (or custom: `-p 3000:80`)

## Health Check

The container includes a built-in health check:

```bash
# Health check endpoint
GET http://localhost:8080/health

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
docker exec trident-ui wget --quiet --tries=1 --spider http://localhost/ || exit 1
```

## Verification

### Verify Container is Running

```bash
# Check container status
docker ps | grep trident-ui

# Check logs
docker logs trident-ui

# Verify config.json was generated
docker exec trident-ui cat /usr/share/nginx/html/config.json
```

### Verify UI Connects to API/Ledger

1. **Open UI in browser**: `http://localhost:8080` (or your domain)
2. **Check browser console**: Should see `[RuntimeConfig] Loaded configuration from config.json`
3. **Create a session**: UI should successfully connect to API
4. **Check network tab**: API requests should go to configured `TRIDENT_API_BASE_URL`

### Verify Runtime Config Loading

1. **Open browser DevTools** → Console
2. **Look for**: `[RuntimeConfig] Loaded configuration from config.json`
3. **Or check**: `[RuntimeConfig] config.json not found, using build-time defaults` (if config.json missing)

## Troubleshooting

### Config.json Not Generated

**Symptoms**: UI uses build-time defaults, console shows "config.json not found"

**Solution**:
1. Check entrypoint script ran: `docker logs trident-ui | grep "Generating runtime configuration"`
2. Verify environment variables are set: `docker exec trident-ui env | grep TRIDENT`
3. Check config.json exists: `docker exec trident-ui ls -la /usr/share/nginx/html/config.json`
4. Restart container: `docker restart trident-ui`

### UI Not Connecting to API

**Symptoms**: Network errors, CORS errors, 404s

**Solution**:
1. **Verify config.json has correct URLs**:
   ```bash
   docker exec trident-ui cat /usr/share/nginx/html/config.json | jq
   ```

2. **Check API is accessible**:
   ```bash
   curl https://api.yourdomain.com/health
   ```

3. **Check CORS configuration**: API must allow requests from UI origin
4. **Check browser console**: Look for CORS or network errors

### Configuration Not Updating

**Symptoms**: Changes to env vars don't take effect

**Solution**:
1. **Restart container** (not just reload page):
   ```bash
   docker restart trident-ui
   ```

2. **Verify config.json was regenerated**:
   ```bash
   docker exec trident-ui cat /usr/share/nginx/html/config.json
   ```

3. **Clear browser cache**: Hard refresh (Ctrl+Shift+R or Cmd+Shift+R)
4. **Check nginx cache headers**: config.json should have `Cache-Control: no-cache`

## Production Checklist

- [ ] `TRIDENT_API_BASE_URL` set to production API URL (HTTPS)
- [ ] `TRIDENT_LEDGER_BASE_URL` set to production Ledger URL (HTTPS)
- [ ] `TRIDENT_AUTH_TOKEN` set via Docker secrets (if required)
- [ ] TLS/SSL configured (via reverse proxy or nginx)
- [ ] Health check endpoint accessible (`/health` on port 80)
- [ ] CORS configured on API/Ledger to allow UI origin
- [ ] Browser console shows runtime config loaded successfully
- [ ] UI successfully creates sessions and connects to API

## Example Docker Compose Integration

```yaml
services:
  ui:
    build:
      context: ../..
      dockerfile: infra/docker/ui/Dockerfile
    container_name: trident-ui
    environment:
      TRIDENT_API_BASE_URL: ${TRIDENT_API_BASE_URL:-https://api.yourdomain.com}
      TRIDENT_LEDGER_BASE_URL: ${TRIDENT_LEDGER_BASE_URL:-https://ledger.yourdomain.com}
      TRIDENT_AUTH_TOKEN: ${TRIDENT_AUTH_TOKEN:-}
    ports:
      - "8080:80"
    depends_on:
      api:
        condition: service_healthy
      ledger:
        condition: service_healthy
    restart: unless-stopped
    healthcheck:
      test: ["CMD", "wget", "--quiet", "--tries=1", "--spider", "http://localhost/health"]
      interval: 30s
      timeout: 3s
      start_period: 5s
      retries: 3
```

## Additional Resources

- UI Docker guide: `apps/ui/README_DOCKER.md`
- Runtime config implementation: `apps/ui/src/lib/runtime-config.ts`
- Configuration helpers: `apps/ui/src/lib/config.ts`
- Deployment guide: `docs/DEPLOY_PILOT.md`
- Infrastructure overview: `infra/README.md`
