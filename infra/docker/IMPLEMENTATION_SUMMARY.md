# Docker Build Fix Implementation Summary

## Problem
TypeScript cannot resolve hoisted dependencies (`tweetnacl`, `canonicalize`, `ajv`, etc.) in Docker builds because pnpm stores packages in `.pnpm` directory and doesn't always create symlinks in root `node_modules`.

## Solution Implemented: State-of-the-Art Solution (node-linker=hoisted)

### What Was Done

1. **Created `.npmrc` file** (root directory)
   - Uses `node-linker=hoisted` for explicit hoisted node_modules structure
   - Creates traditional npm/yarn-style structure that TypeScript understands natively
   - Single setting applies to all packages (no per-package maintenance)
   - Industry-standard approach used by major projects

2. **Updated all Dockerfiles** (`infra/docker/*/Dockerfile`)
   - Copy `.npmrc` BEFORE `pnpm install` (critical!)
   - Removed manual symlink creation code
   - Added debug output to verify dependencies are accessible
   - Run `tsc` from workspace root with explicit project paths

3. **Created alternative solutions** (for fallback)
   - `infra/docker/scripts/ensure-hoisted-deps.sh` - Manual symlink script
   - `infra/docker/ledger/Dockerfile.alternative` - Example using script approach
   - Documentation in `infra/docker/SOLUTIONS.md`

### Key Files Modified

- `.npmrc` - pnpm configuration for hoisting
- `infra/docker/ledger/Dockerfile` - Fixed .npmrc copy order
- `infra/docker/api/Dockerfile` - Fixed .npmrc copy order  
- `infra/docker/ui/Dockerfile` - Fixed .npmrc copy order
- `packages/*/tsconfig.json` - Removed baseUrl/paths (not needed)

### Critical Fix

**The `.npmrc` file MUST be copied BEFORE `pnpm install`** for it to take effect. This was the main issue - the file was being copied after installation.

## Testing

To test the fix:

```bash
cd infra/compose
docker compose -f docker-compose.pilot.yml build --no-cache
```

Expected result: All services build successfully without module resolution errors.

## If This Solution Doesn't Work

See `infra/docker/SOLUTIONS.md` for alternative approaches:

1. **Fallback**: Use `public-hoist-pattern[]` for selective hoisting
2. **Fallback**: Use manual symlink script (`ensure-hoisted-deps.sh`)
3. **Last Resort**: Use `shamefully-hoist=true` (nuclear option)

**Note**: The current solution (`node-linker=hoisted`) is state-of-the-art and should work. If it doesn't, there may be a deeper issue with the Docker setup or pnpm version.

## Debugging

If builds still fail, add to Dockerfile before build:

```dockerfile
RUN ls -la /app/node_modules | grep -E "(tweetnacl|canonicalize)"
RUN find /app/node_modules/.pnpm -name "tweetnacl*" -type d
```

This will show if dependencies are hoisted correctly.
