# Docker Container Architecture

## Overview

Socratic Trident uses Docker containers for deployment with a **hoisted dependencies** approach and **build-time Prisma client generation** for optimal performance and reliability.

## Architecture Principles

### 1. Hoisted Dependencies

The project uses **pnpm with `node-linker=hoisted`** (configured in `.npmrc`):

- All dependencies are hoisted to the root `node_modules` directory
- Standard Node.js module resolution works correctly
- No complex symlink management needed
- Consistent behavior across development and production

### 2. Build-Time Prisma Generation

Prisma client is generated **at build time**, not runtime:

- Faster container startup (no generation delay)
- More reliable (failures occur during build, not deployment)
- Better error messages (build logs show issues immediately)
- Consistent across all environments

### 3. Multi-Stage Builds

All Dockerfiles use multi-stage builds:

- **Builder stage**: Full development environment with all dependencies
- **Runtime stage**: Minimal production image with only necessary files

## API Container Architecture

### Builder Stage

1. **Base Image**: `node:20-alpine`
2. **Dependencies**: Install all dependencies (including devDependencies)
3. **Build**: Compile all TypeScript packages
4. **Prisma Generation**: Generate Prisma client at build time
5. **Output**: Built artifacts, generated Prisma client, Prisma CLI

### Runtime Stage

1. **Base Image**: `node:20-alpine`
2. **Dependencies**: Install only production dependencies (`pnpm install --prod`)
3. **Copy Artifacts**: Copy built packages from builder stage
4. **Copy Prisma**: Copy generated Prisma client and CLI from builder stage
5. **Verification**: Verify Prisma client is accessible before proceeding
6. **Entrypoint**: Simplified verification-only script

### Key Files

- **Dockerfile**: `infra/docker/api/Dockerfile`
- **Entrypoint**: `infra/docker/api/docker-entrypoint.sh`
- **Configuration**: `.npmrc` (configures hoisted dependencies)

## Prisma Client Flow

### Build Time (Builder Stage)

```dockerfile
# Generate Prisma client
RUN npx prisma generate --schema=/app/packages/db/prisma/schema.prisma
```

**Output**: `/app/node_modules/.prisma/client` and `/app/node_modules/@prisma/client`

### Runtime Stage (Copy from Builder)

```dockerfile
# Copy generated Prisma client
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma/client ./node_modules/@prisma/client

# Verify accessibility
RUN test -d ./node_modules/.prisma/client && \
    test -f ./node_modules/.prisma/client/index.js && \
    node -e "require.resolve('@prisma/client')"
```

### Runtime (Entrypoint Script)

```bash
# Verify Prisma client is available (should be generated at build time)
if ! node -e "require.resolve('@prisma/client')" 2>/dev/null; then
  error "@prisma/client cannot be resolved. Ensure it was generated at build time."
fi

# Verify generated client exists
if [ ! -d "/app/node_modules/.prisma/client" ]; then
  error "Generated Prisma client not found. Client must be generated at build time."
fi
```

## Benefits of This Architecture

### Reliability

- **Build-time failures**: Issues are caught during build, not deployment
- **No runtime generation**: Eliminates race conditions and timing issues
- **Verification**: Multiple verification steps ensure correctness

### Performance

- **Faster startup**: No Prisma generation delay at container startup
- **Smaller images**: Only production dependencies in runtime stage
- **Better caching**: Build stages can be cached independently

### Maintainability

- **Simpler code**: No complex symlink management or pnpm store resolution
- **Clear errors**: Build failures provide clear error messages
- **Standard patterns**: Uses standard Node.js module resolution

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

## Related Documentation

- [docs/API_CONTAINER_FIX.md](API_CONTAINER_FIX.md) - Detailed troubleshooting guide
- [REBUILD_INSTRUCTIONS.md](../REBUILD_INSTRUCTIONS.md) - Step-by-step rebuild instructions
- [docs/DEPLOY_PILOT.md](DEPLOY_PILOT.md) - Full deployment guide
