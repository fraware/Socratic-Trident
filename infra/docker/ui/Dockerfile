# Multi-stage Dockerfile for Socratic Trident UI
# Builds Vite app and serves with nginx

# =============================================================================
# Stage 1: Build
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
COPY apps/ui/package.json ./apps/ui/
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

# Copy UI source code
COPY apps/ui ./apps/ui

# Copy TypeScript configs
COPY tsconfig.base.json ./
COPY packages/*/tsconfig.json ./packages/*/
COPY apps/ui/tsconfig.*.json ./apps/ui/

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
RUN npx tsc -p /app/packages/canonical/tsconfig.json
RUN npx tsc -p /app/packages/common/tsconfig.json
RUN npx tsc -p /app/packages/spec/tsconfig.json
RUN npx tsc -p /app/packages/verifier/tsconfig.json

# Build UI (Vite will bundle everything)
# Use absolute path to vite binary with NODE_PATH to ensure vite finds its dependencies
# Run from apps/ui so vite config __dirname paths resolve correctly
# Note: VITE_* env vars can be set here for build-time defaults
# Runtime config.json will override these at runtime
RUN cd apps/ui && \
    NODE_PATH=/app/node_modules \
    node /app/node_modules/vite/bin/vite.js build

# =============================================================================
# Stage 2: Runtime (Nginx)
# =============================================================================
FROM nginx:alpine AS runtime

# Copy nginx configuration
COPY infra/docker/ui/nginx.conf /etc/nginx/conf.d/default.conf

# Copy built UI from builder stage
COPY --from=builder /app/apps/ui/dist /usr/share/nginx/html

# Copy entrypoint script
COPY infra/docker/ui/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

# Create directory for runtime config
RUN mkdir -p /usr/share/nginx/html

# Expose port
EXPOSE 80

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --quiet --tries=1 --spider http://localhost/ || exit 1

# Set entrypoint
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]

# Default command
CMD ["nginx", "-g", "daemon off;"]
