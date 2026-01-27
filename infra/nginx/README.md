# Nginx Configuration for Socratic Trident Pilot

This directory contains the nginx reverse proxy configuration for the pilot deployment.

## Architecture

The nginx configuration implements **single-origin path routing**, where all services (UI, API, Ledger) are accessible from the same origin using different path prefixes:

- `/` → UI service (React SPA)
- `/v1/` → API service (e.g., `/v1/sessions`, `/v1/debates`)
- `/ledger/` → Ledger service (e.g., `/ledger/v1/commitments`, `/ledger/health`)

## Benefits

1. **No CORS issues**: All requests are same-origin, eliminating CORS complexity
2. **Simplified configuration**: Single `ALLOWED_ORIGINS` value (the UI origin)
3. **Better security**: Single entry point with centralized security headers
4. **Easier TLS**: One certificate for the entire application

## Configuration Files

- `nginx.conf`: Main nginx configuration (gzip, logging, includes)
- `conf.d/pilot.conf`: Server block with routing rules

## Routing Details

### API Routes (`/v1/`)

- **Path preservation**: `/v1/sessions` → `http://api:4000/v1/sessions`
- **Headers forwarded**: `X-Request-ID`, `X-Forwarded-*` headers
- **Headers exposed**: `X-Request-ID`, `X-API-Version`, `X-Schemas-Version`, `X-RateLimit-*`

### Ledger Routes (`/ledger/`)

- **Path rewriting**: `/ledger/v1/commitments` → `http://ledger:4001/v1/commitments`
- **Headers forwarded**: `X-Request-ID`, `X-Forwarded-*` headers
- **Headers exposed**: `X-Request-ID`

### UI Routes (`/`)

- **SPA routing**: All paths serve the React app (handled by UI's internal nginx)
- **Static assets**: Served directly from UI container

## Security Headers

All responses include:

- `X-Frame-Options: SAMEORIGIN`
- `X-Content-Type-Options: nosniff`
- `X-XSS-Protection: 1; mode=block`
- `Referrer-Policy: strict-origin-when-cross-origin`

When TLS is enabled, also includes:

- `Strict-Transport-Security: max-age=31536000; includeSubDomains`

## Request ID Forwarding

The nginx configuration forwards `X-Request-ID` headers from the browser to backend services:

1. Browser sends request with optional `X-Request-ID` header
2. Nginx forwards it to API/Ledger via `proxy_set_header X-Request-ID $http_x_request_id`
3. Backend services use existing ID or generate new one
4. Response includes `X-Request-ID` header
5. Nginx exposes it to browser via `Access-Control-Expose-Headers`

## CORS Configuration

With single-origin routing, CORS is not needed for same-origin requests. However:

- Backend services still have CORS enabled (for flexibility)
- `ALLOWED_ORIGINS` should be set to exactly the UI origin (e.g., `http://localhost` or `https://yourdomain.com`)
- No wildcards needed since all requests are same-origin

## Gzip Compression

Gzip is enabled in `nginx.conf` for:

- Text files (HTML, CSS, JavaScript, JSON, XML)
- Font files
- RSS feeds

Compression level: 6 (balanced performance/compression ratio)

## TLS/HTTPS

The configuration includes a commented HTTPS server block. To enable:

1. Obtain TLS certificates (Let's Encrypt, etc.)
2. Mount certificates to `/etc/nginx/ssl/` in the nginx container
3. Uncomment the HTTPS server block in `conf.d/pilot.conf`
4. Update `ssl_certificate` and `ssl_certificate_key` paths
5. Update `server_name` to your domain
6. Optionally enable HTTP → HTTPS redirect

## Testing

After deployment, verify:

```bash
# UI loads
curl http://localhost/

# API health
curl http://localhost/v1/health
# or
curl http://localhost/api/health

# Ledger health
curl http://localhost/ledger/health

# Check X-Request-ID header
curl -H "X-Request-ID: test-123" http://localhost/v1/health -v
# Should see X-Request-ID: test-123 in response
```

## Troubleshooting

### CORS Errors

- Verify `ALLOWED_ORIGINS` is set to exactly the UI origin (no trailing slash)
- Check that requests are going through nginx (not directly to services)
- Verify `Access-Control-Expose-Headers` is present in responses

### 404 Errors

- Check nginx logs: `docker logs trident-pilot-nginx`
- Verify service health: `docker compose ps`
- Test direct service access (internal): `docker exec trident-pilot-api curl http://localhost:4000/health`

### X-Request-ID Not Visible

- Check response headers: `curl -v http://localhost/v1/health`
- Verify `Access-Control-Expose-Headers` includes `X-Request-ID`
- Check browser console for CORS errors
