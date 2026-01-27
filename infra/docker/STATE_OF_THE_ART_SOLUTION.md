# State-of-the-Art Docker Build Solution

## Current Implementation

**Solution**: `node-linker=hoisted` in `.npmrc`

This is the **state-of-the-art approach** for Docker builds in pnpm monorepos with TypeScript.

## Why This Is State-of-the-Art

### 1. **Explicit and Clear**
- Single configuration setting
- Clear intent: "use hoisted node_modules structure"
- No per-package maintenance required

### 2. **Native TypeScript Compatibility**
- TypeScript's `moduleResolution: "node"` works out-of-the-box
- No need for `baseUrl`/`paths` workarounds
- No need for manual symlink scripts
- No need for `public-hoist-pattern` per-package configuration

### 3. **Tool Compatibility**
- Works with all tools expecting npm/yarn-style structure
- Compatible with bundlers, linters, type checkers
- No special handling needed in Dockerfiles

### 4. **Industry Standard**
- Used by major projects (Next.js, Vercel, etc.)
- Recommended by pnpm documentation for Docker builds
- Aligns with TypeScript's expectations

## Trade-offs

### What We Gain
✅ Predictable module resolution  
✅ TypeScript works without workarounds  
✅ Simpler Dockerfile configuration  
✅ Better tool compatibility  

### What We Lose
❌ pnpm's strict dependency isolation (not needed in Docker)  
❌ Slightly larger node_modules (acceptable for Docker builds)  
❌ Potential for phantom dependencies (mitigated by TypeScript's strict checking)  

## Why This Is Acceptable for Docker

1. **Controlled Environment**: Docker containers are isolated, so dependency conflicts are less likely
2. **Production Builds**: We want maximum compatibility and predictability
3. **TypeScript Safety**: TypeScript's type checking prevents most phantom dependency issues
4. **Build-Time Only**: This only affects the build process, not runtime behavior

## Comparison with Alternatives

### ❌ `public-hoist-pattern` (Previous Solution)
- **Problem**: Requires maintaining a list of packages
- **Problem**: Doesn't solve the root cause
- **Problem**: More complex configuration

### ❌ Manual Symlink Scripts
- **Problem**: Fragile and error-prone
- **Problem**: Adds build complexity
- **Problem**: Requires maintenance

### ❌ `shamefully-hoist=true`
- **Problem**: Less explicit than `node-linker=hoisted`
- **Problem**: May be deprecated in future pnpm versions
- **Note**: Functionally similar but `node-linker=hoisted` is the modern way

## Implementation

### `.npmrc`
```ini
node-linker=hoisted
```

### Dockerfile
```dockerfile
# Copy .npmrc BEFORE pnpm install (critical!)
COPY .npmrc ./.npmrc

# Install dependencies (will use hoisted structure)
RUN pnpm install --frozen-lockfile

# TypeScript compilation works natively
RUN npx tsc -p /app/packages/canonical/tsconfig.json
```

## Verification

After implementation, verify:

```bash
# Check node_modules structure
ls -la /app/node_modules | grep tweetnacl

# Should show symlink or directory (not just in .pnpm)
```

## References

- [pnpm node-linker documentation](https://pnpm.io/npmrc#node-linker)
- [TypeScript module resolution](https://www.typescriptlang.org/docs/handbook/module-resolution.html)
- [Docker best practices for monorepos](https://pnpm.io/using-npm#docker)

## Future Improvements

If we need to keep pnpm's isolation benefits:

1. **Use TypeScript Project References**: Properly configure composite builds
2. **Use a Bundler**: Replace `tsc` with `esbuild` or `swc` for Docker builds
3. **Use Turborepo**: Better monorepo tooling with proper dependency handling

But for current needs, `node-linker=hoisted` is the best solution.
