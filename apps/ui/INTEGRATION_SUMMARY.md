# UI Integration Summary

This document summarizes the integration of the Lovable UI app into the Socratic Trident monorepo.

## Completed Tasks

### 1. Environment Variable Defaults ✅

**Fixed**: Ledger port default changed from `4100` to `4001` to match Cursor backend canonical ports.

- **File**: `apps/ui/src/lib/config.ts`
- **Change**: `TRIDENT_LEDGER_BASE_URL` default now uses `http://localhost:4001`
- **API Port**: Already correct at `http://localhost:4000`

### 2. Package Configuration ✅

**Updated**: Package name and dependencies aligned with monorepo structure.

- **File**: `apps/ui/package.json`
- **Changes**:
  - Package name: `vite_react_shadcn_ts` → `@trident/ui`
  - Added dependency: `@trident/verifier: workspace:*`
  - Added scripts: `typecheck`, `test:e2e`, `ci`

### 3. Verifier Integration ✅

**Documented**: Verifier shim approach for browser compatibility.

- **File**: `apps/ui/src/lib/verifier-shim.ts`
- **Note**: The `@trident/verifier` package is Node.js-only and cannot run directly in the browser. The shim provides equivalent browser-compatible verification using Web Crypto API.
- **Mode**: Full verification mode (`VITE_ENABLE_FULL_VERIFIER=true`) performs all cryptographic checks in the browser.

### 4. Contract Schema Management ✅

**Approach**: Option A (v0) - Contracts kept local with documentation for future migration.

- **Current**: Contracts in `apps/ui/src/contracts/` (UI-focused validation)
- **Canonical**: Schemas in `packages/spec/ui-contract/` (full canonical schemas)
- **Documentation**: Added `apps/ui/CONTRACTS.md` with migration plan
- **Future**: Option B - Import directly from monorepo (requires Vite workspace resolution)

### 5. Turbo Pipeline ✅

**Added**: UI build/test pipeline configuration.

- **File**: `turbo.json`
- **Changes**:
  - `test:e2e` task added with `dependsOn: ["build"]`
  - All tasks (lint, typecheck, test, build) now run for UI app

### 6. CI Workflow ✅

**Updated**: GitHub Actions workflow includes UI checks.

- **File**: `.github/workflows/ci.yml`
- **Changes**:
  - Existing `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` commands now include UI
  - Added UI E2E tests step (mock mode, non-blocking)
  - E2E tests run in mock mode by default for deterministic CI

### 7. Schema Version Compatibility ✅

**Fixed**: Schema version expectations aligned with backend.

- **File**: `apps/ui/src/lib/config.ts`
- **Changes**:
  - Expected schema version: `rb.2` → `rb.v1` (matches backend `rb.v1`)
  - Updated display strings and documentation
  - Updated E2E test mocks to use `rb.v1`

## Verification Checklist

Before merging, verify:

- [x] Ledger port matches backend (4001)
- [x] API port matches backend (4000)
- [x] Schema versions match backend (`rb.v1`, `receipt.v1`)
- [x] Package name follows monorepo convention (`@trident/ui`)
- [x] Verifier dependency added (for future use)
- [x] Turbo pipeline includes UI tasks
- [x] CI workflow includes UI checks
- [x] Contracts documented with migration plan

## Running Integration Verification

From monorepo root:

```bash
# Install dependencies
pnpm install

# Build all packages (including UI)
pnpm -r build

# Run UI dev server
pnpm --filter @trident/ui dev

# Run UI tests
pnpm --filter @trident/ui test

# Install Playwright browsers (first time only)
pnpm --filter @trident/ui test:e2e:install

# Run UI E2E tests (mock mode)
pnpm --filter @trident/ui test:e2e

# Run full CI checks (lint, typecheck, test, build)
pnpm --filter @trident/ui run ci

# Run UI E2E tests against real backend
# (Requires API + Ledger running)
# PowerShell:
$env:E2E_REAL_API="true"; $env:VITE_TRIDENT_API_BASE_URL="http://localhost:4000"; pnpm --filter @trident/ui test:e2e

# Bash/Unix:
E2E_REAL_API=true VITE_TRIDENT_API_BASE_URL=http://localhost:4000 pnpm --filter @trident/ui test:e2e
```

## Known Limitations

1. **Contracts**: Currently using Option A (local contracts). Option B (import from monorepo) requires Vite workspace resolution configuration.

2. **Verifier**: Browser shim provides equivalent verification but uses Web Crypto API instead of Node.js `@trident/verifier` package. Full canonical verification requires CLI tool or server-side endpoint.

3. **E2E Tests**: Real backend E2E tests are not run in CI by default (require stable staging environment). Mock mode is used for deterministic CI results.

## Next Steps

1. **Contract Migration** (Future): Migrate to Option B - import contracts directly from `packages/spec/ui-contract/`
2. **CI Validation**: Add contract validation check to ensure UI contracts match canonical schemas
3. **E2E Staging**: Set up staging environment for real backend E2E tests in CI
