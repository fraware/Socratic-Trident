# Local Development Setup

## Prerequisites

- **Node.js**: 20+ (64-bit recommended)
- **pnpm**: 9.15.4+ (enforced via `packageManager` field)
- **PostgreSQL**: 16+ (or use Docker Compose)
- **Docker**: For running PostgreSQL container (optional)

## Initial Setup

### 1. Install Dependencies

```bash
pnpm install
```

This installs all dependencies and sets up workspace symlinks automatically (with `node-linker=hoisted`).

### 2. Build All Packages

**Important**: You must build all packages before running any services.

#### Option A: Standard Build (Linux/Mac)

```bash
pnpm build
```

#### Option B: Windows Build (Handles NODIST_PREFIX)

On Windows, if you encounter `NODIST_PREFIX` warnings causing exit code 40:

```bash
# Use the Windows-friendly build script
bash scripts/build-windows.sh
```

Or build packages individually:

```bash
# Build in dependency order
pnpm --filter @trident/canonical build
pnpm --filter @trident/common build
pnpm --filter @trident/prompts build
pnpm --filter @trident/debate-engine build
# ... continue with other packages
```

**Why**: Some packages (like `@trident/prompts`) export compiled JavaScript from `dist/`, which other packages import at runtime. The build must complete successfully for services to start.

### 3. Database Setup

#### Option A: Docker Compose (Recommended)

```bash
# Start PostgreSQL container
docker-compose up postgres -d

# Wait for database to be ready
bash scripts/wait-for-db.sh

# Run migrations
# Windows: Use Docker-based script (bypasses networking issues)
bash scripts/migrate-docker.sh

# Linux/Mac: Can use direct pnpm command
# export DATABASE_URL="postgresql://trident:trident_dev@localhost:5432/trident"
# pnpm db:migrate

# (Optional) Seed database
# Windows: Use Docker-based script
bash scripts/db-seed-windows.sh

# Linux/Mac: Can use direct pnpm command
# export DATABASE_URL="postgresql://trident:trident_dev@localhost:5432/trident"
# pnpm db:seed
```

**Note**: If you get authentication errors, the database volume may have been initialized with different credentials. Reset it:
```bash
docker-compose down -v  # Removes volumes (WARNING: deletes all data)
docker-compose up postgres -d
bash scripts/wait-for-db.sh
```

#### Option B: Local PostgreSQL

1. Install PostgreSQL 16+
2. Create database and user:
   ```sql
   CREATE DATABASE trident;
   CREATE USER trident WITH PASSWORD 'trident_dev';
   GRANT ALL PRIVILEGES ON DATABASE trident TO trident;
   ```
3. Set environment variable and run migrations:
   ```bash
   export DATABASE_URL="postgresql://trident:trident_dev@localhost:5432/trident"
   pnpm db:migrate
   ```

### 4. Start Services

Run each service in a separate terminal:

```bash
# Terminal 1: Ledger Service
pnpm --filter=@trident/ledger dev

# Terminal 2: API Service
export DATABASE_URL="postgresql://trident:trident_dev@localhost:5432/trident"
pnpm --filter=@trident/api dev

# Terminal 3: UI Service
pnpm --filter=@trident/ui dev
```

## Common Issues

### Issue: "Cannot find module '@trident/prompts/dist/index.js'"

**Cause**: Packages haven't been built yet.

**Solution**:
```bash
pnpm build
```

This compiles all TypeScript packages to their `dist/` directories.

### Issue: "Authentication failed against database server"

**Windows Users**: This is a known Windows/Docker Desktop networking limitation. Use Docker-based scripts instead:
```bash
# For migrations
bash scripts/migrate-docker.sh

# For seeding
bash scripts/db-seed-windows.sh
```

**Linux/Mac Users**: If authentication fails:

**Cause**: Database credentials don't match or database volume was initialized with different credentials.

**Solution**:

1. **Reset database volume** (most common fix):
   ```bash
   docker-compose down -v  # Removes volumes (WARNING: deletes all data)
   docker-compose up postgres -d
   bash scripts/wait-for-db.sh
   ```

2. **Verify PostgreSQL container is running**:
   ```bash
   docker ps --filter "name=postgres"
   ```

3. **Check container logs**:
   ```bash
   docker logs socratic-trident-postgres --tail 50
   ```

4. **Verify credentials match `docker-compose.yml`**:
   - User: `trident`
   - Password: `trident_dev`
   - Database: `trident`

5. **Wait for database to be ready**:
   ```bash
   bash scripts/wait-for-db.sh
   ```

6. **Run diagnostics**:
   ```bash
   bash scripts/diagnose-postgres.sh
   ```

7. **Fix authentication** (if needed):
   ```bash
   bash scripts/fix-postgres-auth.sh
   ```

### Issue: "Module not found" errors

**Cause**: Workspace packages aren't properly linked or built.

**Solution**:
1. Reinstall dependencies: `pnpm install`
2. Rebuild all packages:
   - **Windows**: `bash scripts/build-windows.sh` (handles NODIST_PREFIX)
   - **Linux/Mac**: `pnpm build`
3. Verify workspace symlinks exist: `ls -la node_modules/@trident/`
4. Verify specific package was built: `ls -la packages/prompts/dist/`

### Issue: Build fails with "NODIST_PREFIX" warning (exit code 40)

**Cause**: Windows-specific issue with dependency postinstall scripts checking for nodist.

**Solution**:
1. **If not using nodist**: Use the Windows build script: `bash scripts/build-windows.sh`
2. **If using nodist**: Set the environment variable:
   ```powershell
   $env:NODIST_PREFIX = "C:\path\to\nodist"
   pnpm build
   ```
3. **Alternative**: Build packages individually (script handles this automatically)

## Development Workflow

### Making Changes

1. **Edit source code** in any package
2. **Rebuild affected packages**: `pnpm build` (or use `pnpm --filter=<package> build` for specific package)
3. **Restart services** if needed (dev mode usually auto-reloads)

### Adding Dependencies

```bash
# Add to root (shared dependency)
pnpm add <package-name>

# Add to specific package
pnpm --filter=@trident/api add <package-name>
```

### Running Tests

```bash
# All tests
pnpm test

# Specific package
pnpm --filter=@trident/api test
```

### Type Checking

```bash
# All packages
pnpm typecheck

# Specific package
pnpm --filter=@trident/api typecheck
```

## Workspace Package Resolution

With `node-linker=hoisted` (configured in `.npmrc`):

- All dependencies are hoisted to root `node_modules`
- Workspace packages (`@trident/*`) are automatically symlinked to `node_modules/@trident/*`
- Standard Node.js module resolution works correctly
- No manual symlink management needed

## Hot Reload

- **API/Ledger**: Uses `tsx watch` for automatic TypeScript reloading
- **UI**: Uses Vite HMR (Hot Module Replacement) for instant updates

## Environment Variables

Create a `.env` file in the root directory (optional):

```bash
DATABASE_URL="postgresql://trident:trident_dev@localhost:5432/trident"
NODE_ENV=development
```

Or export them in your shell:

```bash
export DATABASE_URL="postgresql://trident:trident_dev@localhost:5432/trident"
export NODE_ENV=development
```

## Related Documentation

- [docs/RUNBOOK.md](RUNBOOK.md) - Complete operational runbook
- [DATABASE_SETUP.md](../DATABASE_SETUP.md) - Detailed database setup
- [docs/DOCKER_ARCHITECTURE.md](DOCKER_ARCHITECTURE.md) - Docker container architecture
