# Multi-stage Dockerfile for Socratic Trident Ledger
# Builds only required packages and produces minimal runtime image

# =============================================================================
# Stage 1: Dependencies and Build
# =============================================================================
FROM node:20-alpine AS builder

# Install pnpm
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

# Set working directory
WORKDIR /app

# Copy .npmrc FIRST to configure pnpm hoisting behavior before install
COPY .npmrc ./.npmrc

# Copy package files for dependency installation
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/ledger/package.json ./apps/ledger/
COPY packages/canonical/package.json ./packages/canonical/
COPY packages/verifier/package.json ./packages/verifier/
COPY packages/common/package.json ./packages/common/
COPY packages/schemas/package.json ./packages/schemas/
COPY packages/spec/package.json ./packages/spec/

# Install dependencies (will use .npmrc configuration)
RUN pnpm install --frozen-lockfile

# Remove node_modules from app/package directories to avoid COPY conflicts
# With node-linker=hoisted, dependencies are in root node_modules
RUN find apps packages -type d -name "node_modules" -depth -exec rm -rf {} + 2>/dev/null || true

# Copy source code for packages that need building
COPY packages/canonical ./packages/canonical
COPY packages/verifier ./packages/verifier
COPY packages/common ./packages/common
COPY packages/schemas ./packages/schemas
COPY packages/spec ./packages/spec

# Copy Ledger source code
COPY apps/ledger ./apps/ledger

# Copy TypeScript configs
COPY tsconfig.base.json ./
COPY packages/*/tsconfig.json ./packages/*/
COPY apps/ledger/tsconfig.json ./apps/ledger/

# Build packages (in dependency order)
# Solution: Use .npmrc with public-hoist-pattern to force hoisting
# Alternative solutions are documented in infra/docker/scripts/ensure-hoisted-deps.sh
ENV NODE_PATH=/app/node_modules

# Verify dependencies are accessible (debugging)
RUN ls -la /app/node_modules | grep -E "(tweetnacl|canonicalize)" || echo "Dependencies may need hoisting"

# Ensure workspace packages are linked for TypeScript resolution
# With node-linker=hoisted, pnpm should link them, but we verify and create if needed
RUN mkdir -p /app/node_modules/@trident && \
    ([ -d /app/node_modules/@trident/canonical ] || ln -sf /app/packages/canonical /app/node_modules/@trident/canonical) && \
    ([ -d /app/node_modules/@trident/spec ] || ln -sf /app/packages/spec /app/node_modules/@trident/spec) && \
    ([ -d /app/node_modules/@trident/verifier ] || ln -sf /app/packages/verifier /app/node_modules/@trident/verifier) && \
    ([ -d /app/node_modules/@trident/common ] || ln -sf /app/packages/common /app/node_modules/@trident/common) && \
    echo "Workspace packages linked successfully"

# Run tsc from workspace root with explicit project path
# TypeScript will resolve modules using moduleResolution: "node" which walks up directory tree
RUN npx tsc -p /app/packages/canonical/tsconfig.json
RUN npx tsc -p /app/packages/common/tsconfig.json
RUN npx tsc -p /app/packages/spec/tsconfig.json
RUN npx tsc -p /app/packages/verifier/tsconfig.json
RUN npx tsc -p /app/apps/ledger/tsconfig.json

# =============================================================================
# Stage 2: Runtime
# =============================================================================
FROM node:20-alpine AS runtime

# Install pnpm for runtime
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

# Create non-root user
RUN addgroup -g 1001 -S trident && \
    adduser -S trident -u 1001 -G trident

# Set working directory
WORKDIR /app

# Copy package files for runtime dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/ledger/package.json ./apps/ledger/
COPY packages/canonical/package.json ./packages/canonical/
COPY packages/verifier/package.json ./packages/verifier/
COPY packages/common/package.json ./packages/common/
COPY packages/schemas/package.json ./packages/schemas/
COPY packages/spec/package.json ./packages/spec/

# Install production dependencies only
RUN pnpm install --frozen-lockfile --prod

# Copy built artifacts from builder stage
COPY --from=builder /app/packages/canonical/dist ./packages/canonical/dist
COPY --from=builder /app/packages/canonical/package.json ./packages/canonical/
COPY --from=builder /app/packages/common/dist ./packages/common/dist
COPY --from=builder /app/packages/common/package.json ./packages/common/
COPY --from=builder /app/packages/verifier/dist ./packages/verifier/dist
COPY --from=builder /app/packages/verifier/package.json ./packages/verifier/
# schemas package has no build output (only JSON schema files)
COPY --from=builder /app/packages/schemas/package.json ./packages/schemas/
COPY --from=builder /app/packages/spec/dist ./packages/spec/dist
COPY --from=builder /app/packages/spec/package.json ./packages/spec/
COPY --from=builder /app/apps/ledger/dist ./apps/ledger/dist
COPY --from=builder /app/apps/ledger/package.json ./apps/ledger/

# Copy entrypoint script and fix line endings (handle Windows CRLF)
# Use tr to remove carriage returns, which is more portable than sed -i
COPY infra/docker/ledger/docker-entrypoint.sh /tmp/docker-entrypoint.sh
RUN tr -d '\r' < /tmp/docker-entrypoint.sh > /usr/local/bin/docker-entrypoint.sh && \
    rm -f /tmp/docker-entrypoint.sh && \
    chmod +x /usr/local/bin/docker-entrypoint.sh && \
    ls -la /usr/local/bin/docker-entrypoint.sh && \
    test -f /usr/local/bin/docker-entrypoint.sh || (echo "ERROR: Entrypoint script not found after COPY!" && exit 1) && \
    head -1 /usr/local/bin/docker-entrypoint.sh | grep -q "^#!/bin/sh" || (echo "ERROR: Invalid shebang!" && exit 1)

# Create data directory for ledger log (will be volume-mounted in production)
RUN mkdir -p /app/data && chown -R trident:trident /app

# Ensure entrypoint is accessible to trident user (verify before USER switch)
RUN ls -la /usr/local/bin/docker-entrypoint.sh && \
    test -x /usr/local/bin/docker-entrypoint.sh || (echo "ERROR: Entrypoint not executable!" && exit 1)

# Switch to non-root user
USER trident

# Expose port
EXPOSE 4001

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "require('http').get('http://localhost:4001/health', (r) => { process.exit(r.statusCode === 200 ? 0 : 1) })"

# Set entrypoint
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]

# Default command
CMD ["start"]
