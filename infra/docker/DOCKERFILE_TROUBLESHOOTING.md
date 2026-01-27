# Docker Build Troubleshooting Guide

## Quick Fixes

### Issue: TypeScript cannot find modules (tweetnacl, canonicalize, ajv, etc.)

**Current Solution**: `.npmrc` with `public-hoist-pattern` (Solution A)

**If that doesn't work, try these in order**:

#### Fix 1: Enable node-linker=hoisted
Edit `.npmrc`:
```ini
# Comment out public-hoist-pattern lines
# public-hoist-pattern[]=*tweetnacl*

# Uncomment this:
node-linker=hoisted
```

#### Fix 2: Use shamefully-hoist
Edit `.npmrc`:
```ini
# Comment out everything else, add:
shamefully-hoist=true
```

#### Fix 3: Use manual symlink script
1. Copy `infra/docker/scripts/ensure-hoisted-deps.sh` into Dockerfile
2. Run it before build commands
3. See `infra/docker/ledger/Dockerfile.alternative` for example

#### Fix 4: Add dependencies to root package.json
Add to root `package.json` `devDependencies`:
```json
{
  "devDependencies": {
    "tweetnacl": "^1.0.3",
    "canonicalize": "^2.1.0",
    "ajv": "^8.12.0",
    "ajv-formats": "^2.1.1"
  }
}
```

---

## Debugging Commands

### Check if dependencies are hoisted
Add to Dockerfile before build:
```dockerfile
RUN ls -la /app/node_modules | grep -E "(tweetnacl|canonicalize|ajv)"
```

### Find dependencies in .pnpm
Add to Dockerfile:
```dockerfile
RUN find /app/node_modules/.pnpm -name "tweetnacl*" -type d
RUN find /app/node_modules/.pnpm -name "canonicalize*" -type d
```

### Check pnpm structure
Add to Dockerfile:
```dockerfile
RUN cat /app/node_modules/.modules.yaml | head -50
```

### Test TypeScript resolution
Add to Dockerfile:
```dockerfile
RUN cd /app/packages/canonical && node -e "console.log(require.resolve('tweetnacl'))"
```

---

## Common Errors and Solutions

### Error: `Cannot find module 'tweetnacl'`

**Cause**: Module not hoisted to root `node_modules`

**Solutions**:
1. Check `.npmrc` has `public-hoist-pattern[]=*tweetnacl*`
2. Try `node-linker=hoisted` in `.npmrc`
3. Use `shamefully-hoist=true` as last resort
4. Manually create symlink (see script in `infra/docker/scripts/`)

### Error: `Cannot find module '/app/packages/canonical/node_modules/typescript/bin/tsc'`

**Cause**: TypeScript binary not found (hoisted to root)

**Solution**: Use `npx tsc` instead of `tsc` (already implemented)

### Error: Module resolution works locally but not in Docker

**Cause**: Different pnpm behavior or missing .npmrc in Docker

**Solution**: Ensure `.npmrc` is copied into Dockerfile before `pnpm install`

---

## Testing Solutions

### Test Solution A (public-hoist-pattern)
```bash
cd infra/compose
docker compose -f docker-compose.pilot.yml build --no-cache ledger
```

### Test Solution D (node-linker=hoisted)
1. Edit `.npmrc` to use `node-linker=hoisted`
2. Rebuild: `docker compose -f docker-compose.pilot.yml build --no-cache`

### Test Solution C (manual script)
1. Use `Dockerfile.alternative` as reference
2. Copy script approach into main Dockerfile
3. Rebuild

---

## Performance Considerations

- **Solution A** (public-hoist-pattern): Fastest, minimal overhead
- **Solution D** (node-linker=hoisted): Slightly slower install, larger node_modules
- **Solution B** (shamefully-hoist): Slowest install, largest node_modules
- **Solution C** (manual script): Adds ~1-2 seconds to build time

---

## When to Use Which Solution

- **Development/CI**: Solution A (public-hoist-pattern) - best balance
- **Legacy tooling**: Solution D (node-linker=hoisted) - maximum compatibility
- **Quick fix needed**: Solution B (shamefully-hoist) - nuclear option
- **Custom requirements**: Solution C (manual script) - maximum control
