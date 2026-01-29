# Rebuild After Changing Debate Engine or Model Providers

When you change code in `packages/debate-engine` or `packages/model-providers`, the API does **not** load the TypeScript source. It loads the compiled JavaScript from each package's `dist/` folder.

**After editing those packages you must rebuild before restarting the API.**

## Steps

1. From the **repository root** (same directory as the root `package.json`), run:

   ```bash
   pnpm build
   ```

   This builds all workspace packages (including debate-engine and model-providers) via Turbo.

2. Or build only the packages that changed:

   ```bash
   pnpm --filter @trident/debate-engine build
   pnpm --filter @trident/model-providers build
   ```

3. Then restart the API:

   ```bash
   pnpm --filter @trident/api dev
   ```

## Why

- `apps/api` depends on `@trident/debate-engine` and `@trident/model-providers`.
- Those packages use `"main": "./dist/index.js"`, so Node resolves to `dist/`, not `src/`.
- Restarting the API does not run the TypeScript compiler; it only restarts the process.
- So schema or provider fixes in `packages/debate-engine` or `packages/model-providers` only take effect after a build.

## If You Use Git Bash

Run the same commands from the repo root in Git Bash. The path with accented characters (e.g. "Documents Matéo") is fine there.
