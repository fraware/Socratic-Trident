# API Container Architecture and Build Process

## Overview

The API container uses a **hoisted dependencies** approach with **build-time Prisma client generation** for optimal performance and reliability.

## Architecture

### Dependency Management

The project uses **pnpm with `node-linker=hoisted`** (configured in `.npmrc`), which means:
- All dependencies are hoisted to the root `node_modules` directory
- No complex symlink management needed
- Standard Node.js module resolution works correctly
- Prisma client is generated at build time, not runtime

### Build Process

The Dockerfile uses a **multi-stage build**:

1. **Builder Stage**:
   - Installs all dependencies (including devDependencies)
   - Builds all TypeScript packages
   - Generates Prisma client at build time
   - Prisma client is generated to `/app/node_modules/.prisma/client`

2. **Runtime Stage**:
   - Installs only production dependencies (`pnpm install --prod`)
   - Copies built artifacts from builder stage
   - Copies generated Prisma client from builder stage
   - Copies Prisma CLI and engines from builder stage (needed for migrations)
   - Verifies Prisma client is accessible before proceeding

### Prisma Client Generation

**Build Time** (in builder stage):
```dockerfile
RUN npx prisma generate --schema=/app/packages/db/prisma/schema.prisma
```

**Runtime Stage** (copied from builder):
```dockerfile
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma/client ./node_modules/@prisma/client
```

**Verification**:
```dockerfile
RUN test -d ./node_modules/.prisma/client || (echo "ERROR: Generated Prisma client not found" && exit 1) && \
    test -f ./node_modules/.prisma/client/index.js || (echo "ERROR: Prisma client index.js not found" && exit 1) && \
    node -e "require.resolve('@prisma/client')" || (echo "ERROR: @prisma/client cannot be resolved" && exit 1)
```

### Entrypoint Script

The entrypoint script (`docker-entrypoint.sh`) is simplified:
- **No runtime Prisma generation**: Client is generated at build time
- **Verification only**: Checks that Prisma client exists and is resolvable
- **Direct CLI usage**: Calls Prisma CLI directly from package (bypasses binary wrapper issues)

Key steps:
1. Verify `@prisma/client` can be resolved via Node.js
2. Verify generated client exists at `/app/node_modules/.prisma/client`
3. Verify Prisma schema file exists
4. Find Prisma CLI entry point
5. Run migrations using Prisma CLI directly

## Common Issues and Solutions

### Issue: "Cannot resolve @prisma/client"

**Cause**: Prisma client was not generated at build time or not copied correctly.

**Solution**:
1. Ensure `.npmrc` has `node-linker=hoisted`
2. Rebuild the image: `docker compose -f docker-compose.pilot.yml build api`
3. Check build logs for Prisma generation step

### Issue: "Generated Prisma client not found"

**Cause**: The `.prisma/client` directory was not copied from builder stage.

**Solution**:
1. Verify the COPY step in Dockerfile includes:
   ```dockerfile
   COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
   ```
2. Rebuild without cache: `docker compose build api --no-cache`

### Issue: "Prisma CLI not found"

**Cause**: Prisma CLI package was not copied from builder stage.

**Solution**:
1. Verify the COPY step includes:
   ```dockerfile
   COPY --from=builder /app/node_modules/prisma ./node_modules/prisma
   COPY --from=builder /app/node_modules/@prisma/engines ./node_modules/@prisma/engines
   ```
2. Rebuild the image

## Files Modified

1. **infra/docker/api/Dockerfile**:
   - Uses hoisted dependencies (via `.npmrc`)
   - Generates Prisma client at build time
   - Copies generated client and CLI from builder stage
   - Verifies Prisma client accessibility

2. **infra/docker/api/docker-entrypoint.sh**:
   - Simplified to verification-only (no runtime generation)
   - Direct Prisma CLI usage (bypasses binary wrapper)
   - Clear error messages

3. **.npmrc**:
   - Configures `node-linker=hoisted` for consistent dependency resolution

## Rebuild Instructions

To rebuild the API container with the current architecture:

```bash
cd infra/compose
docker compose -f docker-compose.pilot.yml build api
docker compose -f docker-compose.pilot.yml up -d api
```

To rebuild without cache (if issues persist):

```bash
docker compose -f docker-compose.pilot.yml build api --no-cache
docker compose -f docker-compose.pilot.yml up -d api
```

## Verification

After rebuilding, verify the container is healthy:

```bash
# Check container status
docker ps --filter "name=trident-pilot-api"

# Check logs for successful startup
docker logs trident-pilot-api --tail 50

# Verify Prisma client is accessible
docker exec trident-pilot-api node -e "require.resolve('@prisma/client')"

# Check health endpoint
curl http://localhost/api/health
```

Expected log output:
- "✓ Prisma client verified"
- "✓ Prisma schema verified"
- "✓ Prisma CLI found"
- "✓ Database migrations completed successfully"
- API server starting successfully
