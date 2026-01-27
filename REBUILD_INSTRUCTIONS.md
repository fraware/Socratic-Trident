# Rebuild Instructions for API Container

## Overview

The API container uses a **hoisted dependencies** approach with **build-time Prisma client generation**. This document explains how to rebuild the container when needed.

## Architecture

- **Dependency Management**: pnpm with `node-linker=hoisted` (configured in `.npmrc`)
- **Prisma Client**: Generated at build time in the builder stage, copied to runtime stage
- **Entrypoint**: Simplified verification-only script (no runtime generation)

## Quick Rebuild

```bash
cd infra/compose
docker compose -f docker-compose.pilot.yml build api
docker compose -f docker-compose.pilot.yml up -d api
```

## Full Rebuild (Without Cache)

If you encounter issues or want a completely clean build:

```bash
cd infra/compose
docker compose -f docker-compose.pilot.yml build api --no-cache
docker compose -f docker-compose.pilot.yml up -d api
```

## Rebuild All Services

To rebuild all services in the stack:

```bash
cd infra/compose
docker compose -f docker-compose.pilot.yml build
docker compose -f docker-compose.pilot.yml up -d
```

## Verification Steps

After rebuilding, verify the container is working:

### 1. Check Container Status

```bash
docker ps --filter "name=trident-pilot-api"
```

Expected: Container should show "healthy" status.

### 2. Check Logs

```bash
docker logs trident-pilot-api --tail 50
```

Expected output:
- "✓ Prisma client verified"
- "✓ Prisma schema verified"
- "✓ Prisma CLI found"
- "✓ Database migrations completed successfully"
- API server starting successfully

### 3. Verify Prisma Client

```bash
docker exec trident-pilot-api node -e "require.resolve('@prisma/client')"
```

Expected: Should output the resolved path without errors.

### 4. Check Health Endpoint

```bash
curl http://localhost/api/health
```

Expected: Should return `{"status":"ok"}` or similar.

## Troubleshooting

### Issue: Build fails with "Prisma client not generated"

**Solution**: Ensure `.npmrc` has `node-linker=hoisted` configured. Check that the builder stage successfully runs `npx prisma generate`.

### Issue: Container fails with "Cannot resolve @prisma/client"

**Solution**: 
1. Verify the COPY steps in Dockerfile are correct
2. Rebuild without cache: `docker compose build api --no-cache`
3. Check that `.prisma/client` directory exists in the builder stage

### Issue: Migrations fail

**Solution**:
1. Verify Prisma CLI was copied: `docker exec trident-pilot-api ls -la /app/node_modules/prisma`
2. Verify Prisma engines were copied: `docker exec trident-pilot-api ls -la /app/node_modules/@prisma/engines`
3. Check database connection: Verify `DATABASE_URL` is set correctly in `.env`

### Issue: Container keeps restarting

**Solution**:
1. Check logs: `docker logs trident-pilot-api --tail 100`
2. Check environment variables: `docker exec trident-pilot-api printenv | grep DATABASE_URL`
3. Verify database is accessible: `docker ps --filter "name=trident-pilot-postgres"`

## What Changed

The current architecture simplifies the previous approach:

**Previous (Complex)**:
- Runtime Prisma client generation
- Complex symlink management for pnpm store
- Multiple fallback mechanisms

**Current (Simplified)**:
- Build-time Prisma client generation
- Hoisted dependencies (no symlink management needed)
- Simple verification-only entrypoint

## Related Documentation

- [docs/API_CONTAINER_FIX.md](docs/API_CONTAINER_FIX.md) - Detailed architecture documentation
- [docs/DEPLOY_PILOT.md](docs/DEPLOY_PILOT.md) - Full deployment guide
- [docs/DEV.md](docs/DEV.md) - Development setup
