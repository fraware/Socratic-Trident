# Multi-stage Dockerfile for Socratic Trident API
# Builds only required packages and produces minimal runtime image

# =============================================================================
# Stage 1: Dependencies and Build
# =============================================================================
FROM node:20-alpine AS builder

# Install OpenSSL for Prisma (needed for query engine binaries)
# Prisma needs OpenSSL to detect the correct binary target
# For Alpine 3.17+ (node:20-alpine uses Alpine 3.19+), use 'openssl' (OpenSSL 3.x)
# Prisma 5.22.0 supports OpenSSL 3.x with binaryTargets = ["linux-musl"]
RUN apk add --no-cache openssl

# Install pnpm
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

# Set working directory
WORKDIR /app

# Copy .npmrc FIRST to configure pnpm hoisting behavior before install
COPY .npmrc ./.npmrc

# Copy package files for dependency installation
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/
COPY packages/canonical/package.json ./packages/canonical/
COPY packages/db/package.json ./packages/db/
COPY packages/debate-engine/package.json ./packages/debate-engine/
COPY packages/evidence-pack/package.json ./packages/evidence-pack/
COPY packages/judge/package.json ./packages/judge/
COPY packages/verifier/package.json ./packages/verifier/
COPY packages/common/package.json ./packages/common/
COPY packages/model-providers/package.json ./packages/model-providers/
COPY packages/prompts/package.json ./packages/prompts/
COPY packages/schemas/package.json ./packages/schemas/
COPY packages/spec/package.json ./packages/spec/

# Install dependencies (will use .npmrc configuration)
RUN pnpm install --frozen-lockfile

# Remove node_modules from app/package directories to avoid COPY conflicts
# With node-linker=hoisted, dependencies are in root node_modules
RUN find apps packages -type d -name "node_modules" -depth -exec rm -rf {} + 2>/dev/null || true

# Copy source code for packages that need building
COPY packages/canonical ./packages/canonical
COPY packages/db ./packages/db
COPY packages/debate-engine ./packages/debate-engine
COPY packages/evidence-pack ./packages/evidence-pack
COPY packages/judge ./packages/judge
COPY packages/verifier ./packages/verifier
COPY packages/common ./packages/common
COPY packages/model-providers ./packages/model-providers
COPY packages/prompts ./packages/prompts
COPY packages/schemas ./packages/schemas
COPY packages/spec ./packages/spec

# Copy API source code
COPY apps/api ./apps/api

# Copy TypeScript configs
COPY tsconfig.base.json ./
COPY packages/*/tsconfig.json ./packages/*/
COPY apps/api/tsconfig.json ./apps/api/

# Build packages (in dependency order)
# Solution: Use .npmrc with public-hoist-pattern to force hoisting
# Alternative solutions are documented in infra/docker/scripts/ensure-hoisted-deps.sh
# Note: @trident/db needs prisma generate first
ENV NODE_PATH=/app/node_modules

# Verify dependencies are accessible (debugging)
RUN ls -la /app/node_modules | grep -E "(tweetnacl|canonicalize|ajv)" || echo "Dependencies may need hoisting"

# Ensure workspace packages are linked for TypeScript resolution
# With node-linker=hoisted, pnpm should link them, but we verify and create if needed
RUN mkdir -p /app/node_modules/@trident && \
    ([ -d /app/node_modules/@trident/canonical ] || ln -sf /app/packages/canonical /app/node_modules/@trident/canonical) && \
    ([ -d /app/node_modules/@trident/spec ] || ln -sf /app/packages/spec /app/node_modules/@trident/spec) && \
    ([ -d /app/node_modules/@trident/verifier ] || ln -sf /app/packages/verifier /app/node_modules/@trident/verifier) && \
    ([ -d /app/node_modules/@trident/common ] || ln -sf /app/packages/common /app/node_modules/@trident/common) && \
    ([ -d /app/node_modules/@trident/db ] || ln -sf /app/packages/db /app/node_modules/@trident/db) && \
    ([ -d /app/node_modules/@trident/model-providers ] || ln -sf /app/packages/model-providers /app/node_modules/@trident/model-providers) && \
    ([ -d /app/node_modules/@trident/prompts ] || ln -sf /app/packages/prompts /app/node_modules/@trident/prompts) && \
    ([ -d /app/node_modules/@trident/evidence-pack ] || ln -sf /app/packages/evidence-pack /app/node_modules/@trident/evidence-pack) && \
    ([ -d /app/node_modules/@trident/debate-engine ] || ln -sf /app/packages/debate-engine /app/node_modules/@trident/debate-engine) && \
    ([ -d /app/node_modules/@trident/judge ] || ln -sf /app/packages/judge /app/node_modules/@trident/judge) && \
    echo "Workspace packages linked successfully"

# Run tsc from workspace root with explicit project path
# Build order: dependencies first, then dependents
RUN npx tsc -p /app/packages/canonical/tsconfig.json
RUN npx tsc -p /app/packages/common/tsconfig.json
# Compile spec package (needed for invariants.js export)
RUN npx tsc -p /app/packages/spec/tsconfig.json && \
    test -f /app/packages/spec/dist/invariants.js || (echo "ERROR: spec/dist/invariants.js not found after compilation" && exit 1) && \
    echo "✓ Spec package compiled successfully"
# Generate Prisma client at build time
# With node-linker=hoisted, this generates to /app/node_modules/.prisma/client
RUN npx prisma generate --schema=/app/packages/db/prisma/schema.prisma && \
    test -d /app/node_modules/.prisma/client || (echo "ERROR: Prisma client not generated to expected location" && exit 1) && \
    test -f /app/node_modules/.prisma/client/index.js || (echo "ERROR: Prisma client index.js not found" && exit 1) && \
    echo "✓ Prisma client generated to /app/node_modules/.prisma/client"
RUN npx tsc -p /app/packages/db/tsconfig.json
RUN npx tsc -p /app/packages/verifier/tsconfig.json
RUN npx tsc -p /app/packages/model-providers/tsconfig.json
# Compile prompts package (needed for runtime)
RUN npx tsc -p /app/packages/prompts/tsconfig.json && \
    test -f /app/packages/prompts/dist/index.js || (echo "ERROR: prompts/dist/index.js not found after compilation" && exit 1) && \
    echo "✓ Prompts package compiled successfully"
RUN npx tsc -p /app/packages/evidence-pack/tsconfig.json
RUN npx tsc -p /app/packages/debate-engine/tsconfig.json
RUN npx tsc -p /app/packages/judge/tsconfig.json
RUN npx tsc -p /app/apps/api/tsconfig.json

# =============================================================================
# Stage 2: Runtime
# =============================================================================
FROM node:20-alpine AS runtime

# Install OpenSSL libraries for Prisma query engine runtime
# Prisma requires OpenSSL to connect to PostgreSQL
# For Alpine 3.17+ (node:20-alpine uses Alpine 3.19+), use 'openssl' (OpenSSL 3.x)
# Prisma 5.22.0 supports OpenSSL 3.x with binaryTargets = ["linux-musl"]
RUN apk add --no-cache openssl

# Install pnpm for runtime (needed for Prisma)
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

# Create non-root user
RUN addgroup -g 1001 -S trident && \
    adduser -S trident -u 1001 -G trident

# Set working directory
WORKDIR /app

# Copy package files for runtime dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/
COPY packages/canonical/package.json ./packages/canonical/
COPY packages/db/package.json ./packages/db/
COPY packages/debate-engine/package.json ./packages/debate-engine/
COPY packages/evidence-pack/package.json ./packages/evidence-pack/
COPY packages/judge/package.json ./packages/judge/
COPY packages/verifier/package.json ./packages/verifier/
COPY packages/common/package.json ./packages/common/
COPY packages/model-providers/package.json ./packages/model-providers/
COPY packages/prompts/package.json ./packages/prompts/
COPY packages/schemas/package.json ./packages/schemas/
COPY packages/spec/package.json ./packages/spec/

# Install production dependencies only
# With node-linker=hoisted (.npmrc), dependencies are hoisted to root node_modules
# This means @prisma/client (dependency of @trident/db) will be in /app/node_modules/@prisma/client
# Note: Prisma CLI is needed for migrations, but it's a devDependency
# We'll copy it from builder stage instead of installing it here
RUN pnpm install --frozen-lockfile --prod

# Copy built artifacts from builder stage
COPY --from=builder /app/packages/canonical/dist ./packages/canonical/dist
COPY --from=builder /app/packages/canonical/package.json ./packages/canonical/
COPY --from=builder /app/packages/common/dist ./packages/common/dist
COPY --from=builder /app/packages/common/package.json ./packages/common/
COPY --from=builder /app/packages/db/dist ./packages/db/dist
COPY --from=builder /app/packages/db/prisma ./packages/db/prisma
COPY --from=builder /app/packages/db/package.json ./packages/db/
# Copy generated Prisma client from builder stage
# With node-linker=hoisted, client is generated to /app/node_modules/.prisma/client
# We need both the .prisma directory (generated client) and @prisma/client package
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma/client ./node_modules/@prisma/client
# Verify Prisma client is accessible
RUN test -d ./node_modules/.prisma/client || (echo "ERROR: Generated Prisma client not found" && exit 1) && \
    test -f ./node_modules/.prisma/client/index.js || (echo "ERROR: Prisma client index.js not found" && exit 1) && \
    node -e "require.resolve('@prisma/client')" || (echo "ERROR: @prisma/client cannot be resolved" && exit 1) && \
    echo "✓ Prisma client verified and resolvable"
# Copy Prisma CLI and engines from builder (needed for migrations at runtime)
# Prisma CLI is a devDependency, so it's not installed with --prod
# With node-linker=hoisted, these should be in root node_modules
COPY --from=builder /app/node_modules/prisma ./node_modules/prisma
COPY --from=builder /app/node_modules/@prisma/engines ./node_modules/@prisma/engines
# Verify Prisma CLI is accessible
RUN test -f ./node_modules/prisma/package.json || (echo "ERROR: Prisma package.json not found" && exit 1) && \
    test -d ./node_modules/@prisma/engines || (echo "ERROR: @prisma/engines not found" && exit 1) && \
    echo "✓ Prisma CLI and engines copied successfully"
COPY --from=builder /app/packages/verifier/dist ./packages/verifier/dist
COPY --from=builder /app/packages/verifier/package.json ./packages/verifier/
COPY --from=builder /app/packages/model-providers/dist ./packages/model-providers/dist
COPY --from=builder /app/packages/model-providers/package.json ./packages/model-providers/
# Copy prompts package (includes both source .txt files and compiled dist/)
COPY --from=builder /app/packages/prompts ./packages/prompts
# schemas package has no build output (only JSON schema files)
COPY --from=builder /app/packages/schemas/package.json ./packages/schemas/
# Set up workspace package links for runtime (needed for module resolution)
# Node.js needs to resolve @trident/* packages, so we create symlinks in node_modules
RUN mkdir -p ./node_modules/@trident && \
    ([ -d ./node_modules/@trident/canonical ] || ln -sf /app/packages/canonical ./node_modules/@trident/canonical) && \
    ([ -d ./node_modules/@trident/spec ] || ln -sf /app/packages/spec ./node_modules/@trident/spec) && \
    ([ -d ./node_modules/@trident/verifier ] || ln -sf /app/packages/verifier ./node_modules/@trident/verifier) && \
    ([ -d ./node_modules/@trident/common ] || ln -sf /app/packages/common ./node_modules/@trident/common) && \
    ([ -d ./node_modules/@trident/db ] || ln -sf /app/packages/db ./node_modules/@trident/db) && \
    ([ -d ./node_modules/@trident/model-providers ] || ln -sf /app/packages/model-providers ./node_modules/@trident/model-providers) && \
    ([ -d ./node_modules/@trident/prompts ] || ln -sf /app/packages/prompts ./node_modules/@trident/prompts) && \
    ([ -d ./node_modules/@trident/evidence-pack ] || ln -sf /app/packages/evidence-pack ./node_modules/@trident/evidence-pack) && \
    ([ -d ./node_modules/@trident/debate-engine ] || ln -sf /app/packages/debate-engine ./node_modules/@trident/debate-engine) && \
    ([ -d ./node_modules/@trident/judge ] || ln -sf /app/packages/judge ./node_modules/@trident/judge) && \
    echo "✓ Workspace packages linked for runtime"
COPY --from=builder /app/packages/spec/dist ./packages/spec/dist
COPY --from=builder /app/packages/spec/package.json ./packages/spec/
# Verify spec package exports point to compiled files (not TypeScript source)
RUN test -f ./packages/spec/dist/invariants.js || (echo "ERROR: spec/dist/invariants.js not found" && exit 1) && \
    grep -q '"./invariants.js": "./dist/invariants.js"' ./packages/spec/package.json || (echo "ERROR: spec package.json exports not correctly configured" && exit 1) && \
    echo "✓ Spec package exports verified"
COPY --from=builder /app/packages/evidence-pack/dist ./packages/evidence-pack/dist
COPY --from=builder /app/packages/evidence-pack/package.json ./packages/evidence-pack/
COPY --from=builder /app/packages/judge/dist ./packages/judge/dist
COPY --from=builder /app/packages/judge/package.json ./packages/judge/
COPY --from=builder /app/packages/debate-engine/dist ./packages/debate-engine/dist
COPY --from=builder /app/packages/debate-engine/package.json ./packages/debate-engine/
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/package.json ./apps/api/

# Copy entrypoint script and fix line endings (handle Windows CRLF)
# Use tr to remove carriage returns, which is more portable than sed -i
COPY infra/docker/api/docker-entrypoint.sh /tmp/docker-entrypoint.sh
RUN tr -d '\r' < /tmp/docker-entrypoint.sh > /usr/local/bin/docker-entrypoint.sh && \
    rm -f /tmp/docker-entrypoint.sh && \
    chmod +x /usr/local/bin/docker-entrypoint.sh && \
    ls -la /usr/local/bin/docker-entrypoint.sh && \
    test -f /usr/local/bin/docker-entrypoint.sh || (echo "ERROR: Entrypoint script not found after COPY!" && exit 1) && \
    head -1 /usr/local/bin/docker-entrypoint.sh | grep -q "^#!/bin/sh" || (echo "ERROR: Invalid shebang!" && exit 1)

# Create data directory for Prisma (if needed)
RUN mkdir -p /app/data && chown -R trident:trident /app

# Ensure entrypoint is accessible to trident user (verify before USER switch)
RUN ls -la /usr/local/bin/docker-entrypoint.sh && \
    test -x /usr/local/bin/docker-entrypoint.sh || (echo "ERROR: Entrypoint not executable!" && exit 1)

# Switch to non-root user
USER trident

# Expose port
EXPOSE 4000

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "require('http').get('http://localhost:4000/health', (r) => { process.exit(r.statusCode === 200 ? 0 : 1) })"

# Set entrypoint
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]

# Default command
CMD ["start"]
