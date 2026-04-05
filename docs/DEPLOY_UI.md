# UI Deployment Guide

This guide provides step-by-step instructions for deploying the Socratic Trident UI to production environments.

## Overview

The UI uses a **runtime configuration strategy** that allows the same build artifact to be deployed to multiple environments (staging, production) by changing only the `config.json` file, without rebuilding.

### Architecture

- **Build-time**: Vite environment variables (`VITE_*`) for development and build constants
- **Runtime**: `config.json` file served with static assets for environment-specific values
- **Priority**: Runtime config > Build-time env > Defaults

## Prerequisites

- Node.js 20+ and pnpm 9+
- Access to deployment target (static hosting, CDN, or web server)
- API and Ledger service URLs
- (Optional) Auth token for authenticated API requests

## Quick Start

### Automated Deployment Script

For convenience, use the deployment script:

**PowerShell (Windows):**

```powershell
# Deploy to staging
pnpm --filter @trident/ui deploy:staging

# Deploy to production
pnpm --filter @trident/ui deploy:prod
```

**Bash (Linux/Mac):**

```bash
# Deploy to staging
cd apps/ui
bash scripts/deploy.sh staging

# Deploy to production
bash scripts/deploy.sh production
```

The script builds the UI independently and prepares environment-specific configuration.

**Note**: The UI can be built independently without building the entire monorepo. This is faster and more reliable for deployment.

### Manual Build Process

#### 1. Build the Application

```bash
# From monorepo root
cd apps/ui

# Production build
pnpm build

# Output will be in apps/ui/dist/
```

The build process:

- Compiles TypeScript
- Bundles and minifies assets
- Copies public assets (including `config.json.example`)
- Generates optimized chunks

### 2. Build Output Structure

```
apps/ui/dist/
├── index.html
├── assets/
│   ├── index-[hash].js
│   ├── index-[hash].css
│   └── ...
├── config.json.example  # Template (copy to config.json)
└── [other public assets]
```

## Configuration

### Runtime Configuration File

The UI loads configuration from `/config.json` at runtime. This allows the same build to work across environments.

#### Step 1: Create config.json

Copy the example file and customize for your environment:

```bash
cd apps/ui/dist
cp config.json.example config.json
```

#### Step 2: Configure Environment Values

Edit `config.json` with your environment-specific values:

```json
{
  "apiBaseUrl": "https://api.yourdomain.com",
  "ledgerBaseUrl": "https://ledger.yourdomain.com",
  "authToken": "your-auth-token-here",
  "enableDebugPanel": false,
  "enableLocalCache": true,
  "enableFullVerifier": true,
  "cacheTtlMs": 86400000,
  "requestTimeoutMs": 30000,
  "basePath": "/"
}
```

#### Configuration Options

| Field                | Type    | Description                              | Default                 |
| -------------------- | ------- | ---------------------------------------- | ----------------------- |
| `apiBaseUrl`         | string  | Trident API server URL                   | `http://localhost:4000` |
| `ledgerBaseUrl`      | string  | Ledger/Transparency server URL           | `http://localhost:4001` |
| `authToken`          | string  | Bearer token for API requests (optional) | undefined               |
| `enableDebugPanel`   | boolean | Enable debug panel (production: false)   | false                   |
| `enableLocalCache`   | boolean | Enable localStorage caching              | true                    |
| `enableFullVerifier` | boolean | Enable full receipt verification         | true                    |
| `verifierPublicKey`  | string  | Ed25519 public key for verification      | undefined               |
| `cacheTtlMs`         | number  | Cache TTL in milliseconds                | 86400000 (24h)          |
| `requestTimeoutMs`   | number  | API request timeout in milliseconds      | 30000 (30s)             |
| `basePath`           | string  | Base path for routing (e.g., "/app")     | "/"                     |

**Security Note**: Never commit `config.json` with real tokens to version control. Use environment-specific config files managed outside the repository.

## Deployment Strategies

### Strategy 1: Static Hosting (Recommended)

Deploy to static hosting services like Vercel, Netlify, Cloudflare Pages, or AWS S3 + CloudFront.

#### Vercel

1. **Build Command**: `cd apps/ui && pnpm build`
2. **Output Directory**: `apps/ui/dist`
3. **Environment Variables**: Not needed (use `config.json`)
4. **Deploy**: Push to Git or use Vercel CLI

```bash
# Install Vercel CLI
npm i -g vercel

# Deploy
cd apps/ui
vercel --prod
```

#### Netlify

1. **Build Command**: `cd apps/ui && pnpm build`
2. **Publish Directory**: `apps/ui/dist`
3. **Deploy**: Connect Git repository or use Netlify CLI

```bash
# Install Netlify CLI
npm i -g netlify-cli

# Deploy
cd apps/ui
netlify deploy --prod --dir=dist
```

#### Cloudflare Pages

1. **Build Command**: `cd apps/ui && pnpm build`
2. **Build Output Directory**: `apps/ui/dist`
3. **Deploy**: Connect Git repository or use Wrangler CLI

### Strategy 2: Traditional Web Server

Deploy to Nginx, Apache, or any static file server.

#### Nginx Example

```nginx
server {
    listen 80;
    server_name ui.yourdomain.com;

    root /var/www/trident-ui/dist;
    index index.html;

    # Serve config.json
    location /config.json {
        add_header Cache-Control "no-cache, no-store, must-revalidate";
        add_header Pragma "no-cache";
        add_header Expires "0";
    }

    # SPA routing - serve index.html for all routes
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Cache static assets
    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    # Security headers (see docs/SECURITY.md)
    add_header X-Frame-Options "DENY" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
}
```

#### Apache Example

```apache
<VirtualHost *:80>
    ServerName ui.yourdomain.com
    DocumentRoot /var/www/trident-ui/dist

    <Directory /var/www/trident-ui/dist>
        Options -Indexes +FollowSymLinks
        AllowOverride All
        Require all granted

        # SPA routing
        RewriteEngine On
        RewriteBase /
        RewriteRule ^index\.html$ - [L]
        RewriteCond %{REQUEST_FILENAME} !-f
        RewriteCond %{REQUEST_FILENAME} !-d
        RewriteRule . /index.html [L]
    </Directory>

    # Don't cache config.json
    <FilesMatch "config\.json$">
        Header set Cache-Control "no-cache, no-store, must-revalidate"
    </FilesMatch>
</VirtualHost>
```

### Strategy 3: Docker Container

Package the UI in a Docker container with a lightweight web server.

#### Dockerfile

```dockerfile
FROM node:20-alpine AS builder

WORKDIR /app
COPY . .
RUN corepack enable && corepack prepare pnpm@latest --activate
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @trident/ui build

FROM nginx:alpine
COPY --from=builder /app/apps/ui/dist /usr/share/nginx/html
COPY --from=builder /app/apps/ui/dist/config.json.example /usr/share/nginx/html/config.json.example

# Nginx config for SPA routing
RUN echo 'server { \
    listen 80; \
    root /usr/share/nginx/html; \
    index index.html; \
    location / { \
        try_files $uri $uri/ /index.html; \
    } \
    location /config.json { \
        add_header Cache-Control "no-cache"; \
    } \
}' > /etc/nginx/conf.d/default.conf

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
```

#### Build and Run

```bash
# Build image
docker build -t trident-ui:latest .

# Run container
docker run -d \
  -p 8080:80 \
  -v $(pwd)/config.json:/usr/share/nginx/html/config.json:ro \
  trident-ui:latest
```

## Base Path Support

The UI supports deployment to subdirectories (e.g., `https://example.com/app/`).

### Configuration

Set `basePath` in `config.json`:

```json
{
  "basePath": "/app"
}
```

### Build with Base Path

Alternatively, set base path at build time:

```bash
pnpm build -- --base=/app/
```

**Note**: If using build-time base path, ensure `config.json` also has the same `basePath` value.

## Multi-Environment Deployment

### Same Build, Different Configs

The same build artifact can be deployed to multiple environments by changing only the `config.json` file:

1. **Build once**:

   ```bash
   pnpm build
   ```

2. **Deploy to staging** with `config.staging.json`:

   **PowerShell:**

   ```powershell
   # Copy staging config to dist
   Copy-Item config.staging.json apps/ui/dist/config.json -Force
   # Deploy apps/ui/dist/ to staging
   ```

   **Bash:**

   ```bash
   # Copy staging config to dist
   cp config.staging.json apps/ui/dist/config.json
   # Deploy apps/ui/dist/ to staging
   ```

3. **Deploy to production** with `config.production.json`:

   **PowerShell:**

   ```powershell
   # Copy production config to dist
   Copy-Item config.production.json apps/ui/dist/config.json -Force
   # Deploy apps/ui/dist/ to production
   ```

   **Bash:**

   ```bash
   # Copy production config to dist
   cp config.production.json apps/ui/dist/config.json
   # Deploy apps/ui/dist/ to production
   ```

   **Note**: If `config.staging.json` or `config.production.json` don't exist, you can:
   1. Copy `apps/ui/dist/config.json.example` to `apps/ui/dist/config.json`
   2. Edit `apps/ui/dist/config.json` with environment-specific values
   3. Deploy the `dist/` directory

**Key Benefit**: No rebuild required. The same `dist/` directory works for both environments.

### Environment-Specific Config Files

Create environment-specific config files outside the repository:

```bash
# config.staging.json
{
  "apiBaseUrl": "https://api-staging.example.com",
  "ledgerBaseUrl": "https://ledger-staging.example.com",
  "enableDebugPanel": true
}

# config.production.json
{
  "apiBaseUrl": "https://api.example.com",
  "ledgerBaseUrl": "https://ledger.example.com",
  "enableDebugPanel": false
}
```

## Health Check

The UI includes a health check endpoint at `/health` that:

- Verifies the application is running
- Displays configuration (safe values only, no secrets)
- Shows version information
- Indicates config source (runtime vs build-time)

### Access Health Check

```
https://ui.yourdomain.com/health
```

Or with base path:

```
https://example.com/app/health
```

### Use Cases

- **Deployment verification**: Check if deployment succeeded
- **Configuration validation**: Verify config.json is loaded correctly
- **Monitoring**: Use as a health check endpoint for load balancers
- **Debugging**: Inspect runtime configuration

## Verification Steps

After deployment, verify:

1. **Application loads**: Visit the root URL
2. **Health check works**: Visit `/health`
3. **Config loaded**: Check health page shows "Runtime (config.json)"
4. **API connectivity**: Create a test session
5. **Routing works**: Navigate between pages
6. **Base path (if used)**: Verify all routes work with base path

## Troubleshooting

### Config Not Loading

**Symptoms**: Health check shows "Using build-time defaults"

**Solutions**:

1. Verify `config.json` exists in `dist/` directory
2. Check file is accessible at `/config.json` URL
3. Verify web server allows JSON files
4. Check browser console for fetch errors

### Routing Not Working

**Symptoms**: 404 errors on page refresh or direct navigation

**Solutions**:

1. Ensure web server is configured for SPA routing (see Nginx/Apache examples)
2. Verify `basePath` in `config.json` matches deployment path
3. Check React Router `basename` is set correctly

### Base Path Issues

**Symptoms**: Assets not loading, routes not working

**Solutions**:

1. Ensure `basePath` in `config.json` matches build-time `--base` flag
2. Verify all asset paths are relative (Vite handles this automatically)
3. Check web server is serving from correct directory

### CORS Errors

**Symptoms**: API requests fail with CORS errors

**Solutions**:

1. Verify `apiBaseUrl` in `config.json` is correct
2. Ensure API server allows requests from UI domain
3. Check API CORS configuration

## Security Considerations

1. \*\*Never commit `config.json` with real tokens
2. **Use environment-specific config files** managed outside repository
3. **Restrict access** to `config.json` if it contains sensitive data
4. **Rotate tokens** regularly
5. **Use HTTPS** in production
6. **Set security headers** (see `docs/SECURITY.md`)

## CI/CD Integration

### GitHub Actions Example

```yaml
name: Deploy UI

on:
  push:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with:
          version: 9
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: 'pnpm'

      - name: Install dependencies
        run: pnpm install --frozen-lockfile

      - name: Build UI
        run: pnpm --filter @trident/ui build

      - name: Deploy to staging
        if: github.ref == 'refs/heads/main'
        run: |
          # Copy staging config
          cp config.staging.json apps/ui/dist/config.json
          # Deploy to staging (example: S3, Vercel, etc.)
          # Your deployment command here
```

## Best Practices

1. **Build once, deploy everywhere**: Use runtime config for environment-specific values
2. **Version control config templates**: Keep `config.json.example` in repository
3. **Separate configs by environment**: Maintain separate config files outside repo
4. **Test deployments**: Verify health check after each deployment
5. **Monitor health endpoint**: Use `/health` for monitoring and alerting
6. **Document environment differences**: Keep notes on environment-specific configurations

## References

- [apps/ui/public/config.json.example](../apps/ui/public/config.json.example) — configuration template
- [apps/ui/src/lib/runtime-config.ts](../apps/ui/src/lib/runtime-config.ts) — runtime config loader
- [apps/ui/src/lib/config.ts](../apps/ui/src/lib/config.ts) — configuration module
- [SECURITY.md](SECURITY.md) — security headers and CSP configuration

## Hosting the UI on Vercel

Vercel fits **`apps/ui`**: static Vite build, CDN, SPA routing. This repo’s root `vercel.json` builds with Turborepo and serves `apps/ui/dist`.

**Not a fit on Vercel alone:** `apps/api` (long-lived Fastify + Postgres), `apps/ledger`, and the database. Run API and ledger on a container host or PaaS; use managed Postgres (Neon, Supabase, RDS, etc.).

**Project settings:** import the repo; **root directory** = repository root; **Framework** = Other (build/output come from `vercel.json`); Node **20.x** in project settings is a safe default.

**UI environment:** Prefer runtime `public/config.json` (see `apps/ui/public/config.json.example`) so API URLs can change without rebuild (`apiBaseUrl`, `ledgerBaseUrl`). Build-time alternatives: `VITE_TRIDENT_API_BASE_URL`, `VITE_TRIDENT_LEDGER_BASE_URL` (see `apps/ui/src/lib/config.ts`).

**CORS:** allow the Vercel UI origin in API `ALLOWED_ORIGINS`.

| Piece | Typical hosting |
|-------|-----------------|
| UI | Vercel (`vercel.json`) |
| API | Railway, Render, Fly.io, Cloud Run, Container Apps, … |
| Ledger | Same class of host as API |
| Postgres | Managed provider |

Run `pnpm db:migrate:deploy` against production `DATABASE_URL` before or as part of API deploy. Production should use **HTTPS** for API and ledger URLs. See [DATABASE_SETUP.md](DATABASE_SETUP.md) for database layout.

## Related documentation

- [Documentation index](README.md)
- [RUNBOOK.md](RUNBOOK.md)
- [DEPLOY_PILOT.md](DEPLOY_PILOT.md) — full stack with Docker Compose (API, ledger, UI, Postgres)
