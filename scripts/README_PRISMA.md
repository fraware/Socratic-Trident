# Prisma Setup Scripts

This directory contains scripts to help with Prisma setup and troubleshooting in the Socratic Trident monorepo.

## Important: This is a pnpm Workspace

**Do NOT use `npm install`** in this repository. This is a pnpm workspace that uses the `workspace:*` protocol, which npm doesn't support.

Use `pnpm` instead:
```bash
# Correct way to install dependencies
pnpm install

# Correct way to add a package
pnpm add <package-name>

# Correct way to add a dev dependency
pnpm add -D <package-name>
```

## Available Scripts

### 1. `setup-prisma.sh`
Sets up and regenerates Prisma Client with correct binary targets for Docker.

**Usage:**
```bash
./scripts/setup-prisma.sh
```

**What it does:**
- Verifies Prisma schema has `binaryTargets = ["native", "linux-musl"]`
- Installs dependencies using pnpm
- Regenerates Prisma Client
- Verifies engines were generated

### 2. `fix-prisma-docker.sh`
Fixes Prisma issues in the Docker container by rebuilding with correct configuration.

**Usage:**
```bash
./scripts/fix-prisma-docker.sh
```

**What it does:**
- Verifies schema configuration
- Regenerates Prisma locally
- Rebuilds Docker container
- Restarts API container
- Shows logs

### 3. `diagnose-prisma.sh`
Diagnoses Prisma issues in a running Docker container.

**Usage:**
```bash
./scripts/diagnose-prisma.sh
```

**What it checks:**
- OpenSSL installation
- Prisma package structure
- Prisma Client location
- Engine binaries
- Schema configuration
- Environment variables
- Container logs

## Prisma Commands in This Workspace

Since this is a monorepo with pnpm workspaces, use these commands:

```bash
# Generate Prisma Client (from repo root)
pnpm db:generate

# Or from packages/db directory
cd packages/db
pnpm db:generate

# Run migrations
pnpm db:migrate

# Deploy migrations (for production)
pnpm db:migrate:deploy

# Open Prisma Studio
pnpm db:studio
```

## Docker Container Issues

If you're seeing Prisma errors in the Docker container:

1. **First, regenerate Prisma locally:**
   ```bash
   pnpm db:generate
   ```

2. **Rebuild the container (with --no-cache to ensure clean build):**
   ```bash
   cd infra/compose
   docker compose -f docker-compose.pilot.yml --env-file .env build api --no-cache
   ```

3. **Restart the container:**
   ```bash
   docker compose -f docker-compose.pilot.yml --env-file .env up -d api
   ```

4. **Check logs:**
   ```bash
   docker logs trident-pilot-api
   ```

5. **Run diagnostics:**
   ```bash
   ./scripts/diagnose-prisma.sh
   ```

## Common Issues

### "Unsupported URL Type 'workspace:': workspace:*"
**Cause:** You're using `npm` instead of `pnpm`.

**Solution:** Use `pnpm install` instead of `npm install`.

### "Error: Could not parse schema engine response"
**Cause:** Prisma engines are missing or incompatible with Alpine Linux.

**Solution:**
1. Ensure schema has `binaryTargets = ["native", "linux-musl"]`
2. Regenerate Prisma: `pnpm db:generate`
3. Rebuild Docker container with `--no-cache`

### "Prisma failed to detect the libssl/openssl version"
**Cause:** OpenSSL libraries missing in Alpine container.

**Solution:** The Dockerfile should install `openssl1.1-compat`. If you see this error, rebuild the container.

## Prisma Schema Configuration

The Prisma schema at `packages/db/prisma/schema.prisma` should include:

```prisma
generator client {
  provider = "prisma-client-js"
  binaryTargets = ["native", "linux-musl"]
}
```

The `binaryTargets` are essential for Docker builds on Alpine Linux.
