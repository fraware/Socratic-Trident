# Docker Build Solutions for TypeScript Module Resolution

This document outlines multiple solutions to resolve TypeScript module resolution issues in Docker builds with pnpm monorepos.

## Problem

TypeScript cannot find hoisted dependencies (`tweetnacl`, `canonicalize`, `ajv`, etc.) because pnpm stores packages in `.pnpm` directory and doesn't always create symlinks in the root `node_modules`.

## Solution A: Use .npmrc with public-hoist-pattern (RECOMMENDED)

**Status**: Currently implemented

This solution forces pnpm to hoist specific packages to the root `node_modules` where TypeScript can find them.

**How it works**:
- `.npmrc` file contains `public-hoist-pattern[]` entries for each problematic package
- pnpm will create symlinks in root `node_modules` for matching packages
- TypeScript's `moduleResolution: "node"` can then find them

**Pros**:
- Clean, declarative solution
- No manual symlink creation needed
- Works automatically after `pnpm install`

**Cons**:
- Requires maintaining `.npmrc` file
- May hoist more packages than strictly necessary

**Files modified**:
- `.npmrc` (root)
- All Dockerfiles (copy .npmrc)

---

## Solution B: Use shamefully-hoist (AGGRESSIVE)

**Status**: Alternative, commented out in .npmrc

This forces pnpm to hoist ALL dependencies, similar to npm/yarn behavior.

**How to enable**:
1. Edit `.npmrc` and uncomment: `shamefully-hoist=true`
2. Comment out the `public-hoist-pattern[]` lines

**Pros**:
- Simple, one-line change
- Guarantees all dependencies are hoisted
- Most compatible with tools expecting npm-style structure

**Cons**:
- Hoists everything, potentially causing version conflicts
- Defeats pnpm's main advantage (strict dependency isolation)
- Larger `node_modules` directory

---

## Solution C: Manual Symlink Script

**Status**: Script created at `infra/docker/scripts/ensure-hoisted-deps.sh`

This solution uses a shell script to create symlinks for missing dependencies.

**How to use**:
1. Copy the script into Dockerfile before build commands:
   ```dockerfile
   COPY infra/docker/scripts/ensure-hoisted-deps.sh /tmp/ensure-hoisted-deps.sh
   RUN chmod +x /tmp/ensure-hoisted-deps.sh && /tmp/ensure-hoisted-deps.sh
   ```

**Pros**:
- More control over which packages get symlinked
- Can add custom logic for edge cases
- Works even if .npmrc is not effective

**Cons**:
- More complex
- Requires maintaining the script
- Adds build time overhead

---

## Solution D: Use node-linker=hoisted

**Status**: Alternative, can be added to .npmrc

This tells pnpm to use a hoisted node_modules structure (like npm/yarn).

**How to enable**:
Add to `.npmrc`:
```
node-linker=hoisted
```

**Pros**:
- Simple configuration
- Creates traditional node_modules structure
- Most compatible with TypeScript and other tools

**Cons**:
- Loses pnpm's dependency isolation benefits
- May cause phantom dependencies issues
- Larger node_modules

---

## Solution E: Install Dependencies at Root Level

**Status**: Not implemented

Add problematic dependencies to root `package.json` as `devDependencies`.

**How to implement**:
1. Add to root `package.json`:
   ```json
   "devDependencies": {
     "tweetnacl": "^1.0.3",
     "canonicalize": "^2.1.0",
     "ajv": "...",
     "ajv-formats": "..."
   }
   ```
2. Run `pnpm install` - these will be hoisted automatically

**Pros**:
- Simple, no Dockerfile changes needed
- Dependencies guaranteed to be at root

**Cons**:
- Pollutes root package.json with transitive dependencies
- Need to keep versions in sync with actual dependencies
- Not ideal for monorepo best practices

---

## Solution F: Use TypeScript Project References

**Status**: Not implemented

Use TypeScript's project references feature to handle inter-package dependencies.

**How to implement**:
1. Add to `tsconfig.base.json`:
   ```json
   {
     "compilerOptions": {
       "composite": true
     }
   }
   ```
2. Add `references` to each package's tsconfig.json
3. Build with `tsc --build`

**Pros**:
- TypeScript-native solution
- Better incremental builds
- Handles dependencies correctly

**Cons**:
- Requires restructuring build process
- More complex setup
- May not solve the module resolution issue directly

---

## Solution G: Use moduleResolution: "bundler" or "node16"

**Status**: Alternative, requires tsconfig changes

Change TypeScript's module resolution strategy.

**How to implement**:
1. Change `tsconfig.base.json`:
   ```json
   {
     "compilerOptions": {
       "moduleResolution": "bundler"  // or "node16"
     }
   }
   ```
2. May need to adjust `module` setting as well

**Pros**:
- Different resolution algorithm might work better
- `bundler` is designed for modern tooling

**Cons**:
- May break existing code
- `bundler` requires `module: "ESNext"` or similar
- `node16` requires `module: "Node16"` or `"NodeNext"`

---

## Solution H: Use pnpm's --shamefully-hoist flag in Dockerfile

**Status**: Alternative, can be added to Dockerfiles

Pass the flag directly to pnpm install command.

**How to implement**:
Change Dockerfile install command:
```dockerfile
RUN pnpm install --frozen-lockfile --shamefully-hoist
```

**Pros**:
- No .npmrc file needed
- Easy to enable/disable per Dockerfile

**Cons**:
- Same cons as Solution B
- Flag may be deprecated in future pnpm versions

---

## Recommended Approach

**Current Implementation**: Solution A (public-hoist-pattern in .npmrc)

**If Solution A doesn't work, try in order**:
1. Solution D (node-linker=hoisted) - simplest fallback
2. Solution C (manual symlink script) - most control
3. Solution B (shamefully-hoist) - nuclear option

**Testing**:
After implementing any solution, test with:
```bash
cd infra/compose
docker compose -f docker-compose.pilot.yml build --no-cache
```

**Debugging**:
If modules still not found, check in Docker build:
```dockerfile
RUN ls -la /app/node_modules | grep tweetnacl
RUN find /app/node_modules/.pnpm -name "tweetnacl*" -type d
```
