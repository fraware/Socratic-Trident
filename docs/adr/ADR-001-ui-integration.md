# ADR-001: UI Integration Post-Merge Audit

**Status**: Accepted  
**Date**: 2026-01-15  
**Deciders**: Cursor Engineering Team  
**Context**: Lovable UI repo has been merged into the Cursor monorepo. This ADR establishes the canonical product structure at v0.

## Context

The Lovable UI repository was integrated into the Socratic Trident monorepo, resulting in:
- A fully functional Vite + React UI application in `apps/ui`
- A minimal Next.js shell in `apps/web`
- Duplicate/competing artifacts (schemas, verifier logic, config defaults, documentation)
- Inconsistent environment variable naming conventions
- Multiple OpenAPI specifications

This ADR establishes the canonical structure and resolves all competing artifacts.

## Decision

### 1. Canonical UI Application Location

**Decision**: `apps/ui` is the canonical UI application.

**Rationale**:
- Fully functional Vite + React application with complete workflow
- Comprehensive E2E test suite with Playwright
- MSW integration for offline development
- Receipt verification UI with browser-compatible verifier shim
- Accessibility features (WCAG 2.1 AA compliant)
- Production-ready build configuration

**Package**: `@trident/ui`  
**Technology**: Vite 5.4.19 + React 18.3.1 + TypeScript 5.8.3  
**Port**: `8080` (configurable via `PORT` environment variable, `8081` for E2E tests)

### 2. Next.js Shell (`apps/web`) Status

**Decision**: `apps/web` is **deprecated for v0** and kept as a placeholder for future Next.js-based deployment.

**Rationale**:
- Currently contains only skeleton UI (minimal `page.tsx` and `layout.tsx`)
- No functional UI logic implemented
- Next.js may be useful for SSR/SSG in future versions
- Keeping it prevents accidental recreation and maintains deployment flexibility

**Action Items**:
- Add `DEPRECATED.md` in `apps/web` explaining status
- Update root `README.md` to clarify `apps/web` is not the active UI
- Remove from Docker Compose if not needed for v0 (keep for future)

**Future Migration Path**: If Next.js is needed, migrate `apps/ui` components to `apps/web` or create a new Next.js app that imports from `apps/ui`.

### 3. Single Source of Truth for API Schemas/Contracts

**Decision**: `packages/spec/ui-contract/` is the canonical source for all API schemas and contracts.

**Canonical Artifacts**:
- `packages/spec/ui-contract/openapi.yaml` - OpenAPI 3.1.0 specification (canonical)
- `packages/spec/ui-contract/bundle.schema.json` - ResponseBundle JSON Schema (rb.v1)
- `packages/spec/ui-contract/receipt.schema.json` - CommitReceipt JSON Schema (receipt.v1)
- `packages/spec/ui-contract/VERSIONING.md` - Versioning guidance
- `packages/spec/ui-contract/README.md` - Frontend developer quick start

**Resolution for Competing Artifacts**:

1. **`packages/spec/openapi.yaml`** vs **`packages/spec/ui-contract/openapi.yaml`**
   - **Resolution**: Keep both, but clarify roles:
     - `packages/spec/openapi.yaml` - General API specification (may include internal endpoints)
     - `packages/spec/ui-contract/openapi.yaml` - UI integration contract (canonical for frontend)
   - **Action**: Add comments in both files clarifying their purpose

2. **`packages/schemas/`** (stub schemas)
   - **Resolution**: Remove stub schemas (`rb.v1.schema.json`, `receipt.v1.schema.json` are placeholders)
   - **Action**: Delete `packages/schemas/rb.v1.schema.json` and `packages/schemas/receipt.v1.schema.json`
   - **Note**: `packages/schemas/package.json` can remain if schemas package is needed for future TypeScript type generation

3. **`apps/ui/src/contracts/`** (local UI contracts)
   - **Resolution**: Keep for v0, but mark as derived from canonical schemas
   - **Action**: Update `apps/ui/CONTRACTS.md` to clarify these are UI-specific subsets
   - **Future**: Migrate to direct imports from `packages/spec/ui-contract/` when Vite workspace resolution is configured

**Schema Versioning**:
- Bundle schema: `rb.v1`
- Receipt schema: `receipt.v1`
- API version: `1.0.0`

### 4. Single Source of Truth for Verifier Logic

**Decision**: `packages/verifier` is the canonical verifier implementation. Browser compatibility is provided via a shim in `apps/ui`.

**Canonical Verifier**:
- **Package**: `@trident/verifier`
- **Location**: `packages/verifier/`
- **CLI Tool**: `st-verify` (supports `receipt`, `disclosed`, `revision` commands)
- **Library**: Node.js-only (uses `fs` APIs)

**Browser Verifier**:
- **Location**: `apps/ui/src/lib/verifier-shim.ts`
- **Purpose**: Browser-compatible verification using Web Crypto API
- **Modes**:
  - Full mode (`ENABLE_FULL_VERIFIER=true`): All cryptographic checks (bundle hash, publisher signature, STH signature, Merkle inclusion proof)
  - Fallback mode (dev/default): Hash-only verification

**Resolution**:
- `packages/verifier` is the source of truth for verification logic
- `apps/ui/src/lib/verifier-shim.ts` reimplements verification for browser compatibility
- Both must produce identical results for equivalent inputs
- CLI tool (`st-verify`) is the authoritative verification method for production

**Action Items**:
- Document in `packages/verifier/README.md` that browser shim exists in `apps/ui`
- Document in `apps/ui/src/lib/verifier-shim.ts` that it mirrors `@trident/verifier` logic
- Consider extracting shared verification logic to `packages/canonical` if duplication becomes a maintenance burden

### 5. Canonical Ports and Environment Variables

**Decision**: Standardize on canonical ports and environment variable naming.

**Canonical Ports**:
- **API**: `4000` (configurable via `PORT` environment variable)
- **Ledger**: `4001` (configurable via `PORT` or `LEDGER_PORT` environment variable)
- **UI**: `8080` (configurable via `PORT` environment variable, `8081` for E2E tests)
- **Web (Next.js)**: `3000` (Next.js default, not used in v0)

**Environment Variable Naming**:

**Backend Services** (API, Ledger):
- `TRIDENT_API_BASE_URL` - API service URL (default: `http://localhost:4000`)
- `TRIDENT_LEDGER_BASE_URL` - Ledger service URL (default: `http://localhost:4001`)
- `PORT` - Service port (API: 4000, Ledger: 4001)
- `LEDGER_PORT` - Ledger port (alternative to `PORT` for ledger service)
- `ALLOWED_ORIGINS` - CORS allowed origins (comma-separated)

**Frontend (Vite UI)**:
- `VITE_TRIDENT_API_BASE_URL` - API base URL (default: `http://localhost:4000`)
- `VITE_TRIDENT_LEDGER_BASE_URL` - Ledger base URL (default: `http://localhost:4001`)
- `VITE_TRIDENT_AUTH_TOKEN` - Bearer token for authenticated requests
- `VITE_TRIDENT_MOCK_API` - Enable mock API mode (`true`/`false`)
- `VITE_ENABLE_FULL_VERIFIER` - Enable full receipt verification (`true`/`false`)
- `VITE_VERIFIER_PUBLIC_KEY` - Ed25519 public key for verifier
- `PORT` - Development server port (default: `8080`)

**Frontend (Next.js Web)** - Deprecated for v0:
- `NEXT_PUBLIC_TRIDENT_API_BASE_URL` - API base URL
- `NEXT_PUBLIC_TRIDENT_LEDGER_BASE_URL` - Ledger base URL

**Action Items**:
- Update all documentation to use canonical port numbers
- Standardize environment variable names across all services
- Remove references to non-canonical ports (e.g., `4100` for ledger)

### 6. Duplicate/Competing Artifacts Checklist

#### 6.1 Schemas

| Artifact | Location | Status | Resolution |
|----------|----------|--------|------------|
| Bundle schema (canonical) | `packages/spec/ui-contract/bundle.schema.json` | ✅ Keep | Canonical source |
| Receipt schema (canonical) | `packages/spec/ui-contract/receipt.schema.json` | ✅ Keep | Canonical source |
| Bundle schema (stub) | `packages/schemas/rb.v1.schema.json` | ❌ Remove | Stub placeholder, delete |
| Receipt schema (stub) | `packages/schemas/receipt.v1.schema.json` | ❌ Remove | Stub placeholder, delete |
| Bundle contract (UI) | `apps/ui/src/contracts/bundle.contract.json` | ⚠️ Keep for v0 | UI-specific subset, mark as derived |
| Receipt contract (UI) | `apps/ui/src/contracts/receipt.contract.json` | ⚠️ Keep for v0 | UI-specific subset, mark as derived |
| Evidence strict fail contract | `apps/ui/src/contracts/evidence-strict-fail.contract.json` | ⚠️ Keep for v0 | UI-specific, no canonical equivalent yet |

#### 6.2 OpenAPI Specifications

| Artifact | Location | Status | Resolution |
|----------|----------|--------|------------|
| General OpenAPI spec | `packages/spec/openapi.yaml` | ✅ Keep | General API specification |
| UI contract OpenAPI spec | `packages/spec/ui-contract/openapi.yaml` | ✅ Keep | Canonical UI integration contract |
| **Action**: Add comments clarifying purpose in both files | | | |

#### 6.3 Verifier Logic

| Artifact | Location | Status | Resolution |
|----------|----------|--------|------------|
| CLI verifier (canonical) | `packages/verifier/` | ✅ Keep | Source of truth |
| Browser verifier shim | `apps/ui/src/lib/verifier-shim.ts` | ✅ Keep | Browser compatibility layer |
| Browser verifier wrapper | `apps/ui/src/lib/verifier.ts` | ✅ Keep | UI integration wrapper |

#### 6.4 Configuration Defaults

| Artifact | Location | Status | Resolution |
|----------|----------|--------|------------|
| API config | `apps/api/src/config.ts` | ✅ Keep | Canonical backend config |
| Ledger config | `apps/ledger/src/config.ts` | ✅ Keep | Canonical ledger config |
| UI config (Vite) | `apps/ui/src/lib/config.ts` | ✅ Keep | Canonical UI config |
| Web config (Next.js) | `apps/web/src/config.ts` | ⚠️ Keep | Deprecated but keep for future |

#### 6.5 Documentation

| Artifact | Location | Status | Resolution |
|----------|----------|--------|------------|
| Root README | `README.md` | ✅ Keep | Update to clarify `apps/ui` is canonical |
| API README | `apps/api/README.md` | ✅ Keep | Canonical API docs |
| Ledger README | `apps/ledger/README.md` | ✅ Keep | Canonical ledger docs |
| UI README | `apps/ui/README.md` | ✅ Keep | Canonical UI docs |
| Web README | `apps/web/README.md` | ❌ Create/Update | Add deprecation notice |
| UI Contracts doc | `apps/ui/CONTRACTS.md` | ✅ Keep | Update to clarify derivation |
| UI Migration doc | `apps/ui/MIGRATION.md` | ⚠️ Archive | Move to `apps/ui/docs/archive/` or delete if no longer needed |
| UI Integration Summary | `apps/ui/INTEGRATION_SUMMARY.md` | ⚠️ Archive | Move to `apps/ui/docs/archive/` or delete if no longer needed |
| UI Extraction Plan | `apps/ui/EXTRACTION_PLAN.md` | ⚠️ Archive | Move to `apps/ui/docs/archive/` or delete if no longer needed |
| UI Project Status | `apps/ui/PROJECT_STATUS.md` | ⚠️ Archive | Move to `apps/ui/docs/archive/` or delete if no longer needed |
| UI Release doc | `apps/ui/RELEASE.md` | ⚠️ Archive | Move to `apps/ui/docs/archive/` or delete if no longer needed |
| UI Scripts doc | `apps/ui/SCRIPTS.md` | ⚠️ Archive | Move to `apps/ui/docs/archive/` or delete if no longer needed |
| UI Security Notes | `apps/ui/SECURITY_NOTES.md` | ⚠️ Review | Keep if contains unique info, otherwise archive |
| UI V0 Export Checklist | `apps/ui/V0_EXPORT_CHECKLIST.md` | ⚠️ Archive | Move to `apps/ui/docs/archive/` or delete if no longer needed |
| Spec README | `packages/spec/README.md` | ✅ Keep | Canonical spec docs |
| UI Contract README | `packages/spec/ui-contract/README.md` | ✅ Keep | Canonical UI contract docs |
| UI Integration Contract | `packages/spec/UI_INTEGRATION_CONTRACT.md` | ✅ Keep | Canonical integration contract |

**Action Items for Documentation**:
- Create `apps/ui/docs/archive/` directory for historical migration/integration docs
- Move migration/integration planning docs to archive
- Update root `README.md` to clarify `apps/ui` is the canonical UI
- Create `apps/web/DEPRECATED.md` explaining Next.js shell status

#### 6.6 Lock Files

| Artifact | Location | Status | Resolution |
|----------|----------|--------|------------|
| package-lock.json | `apps/ui/package-lock.json` | ❌ Remove | Use pnpm workspace lock only |
| bun.lockb | `apps/ui/bun.lockb` | ❌ Remove | Use pnpm workspace lock only |

## Implementation Plan

### Phase 1: Mechanical Cleanup (No Runtime Changes)

1. **Remove stub schemas**:
   - Delete `packages/schemas/rb.v1.schema.json`
   - Delete `packages/schemas/receipt.v1.schema.json`
   - Keep `packages/schemas/package.json` for future use

2. **Remove lock files**:
   - Delete `apps/ui/package-lock.json`
   - Delete `apps/ui/bun.lockb`

3. **Archive migration docs**:
   - Create `apps/ui/docs/archive/`
   - Move `apps/ui/MIGRATION.md` → `apps/ui/docs/archive/MIGRATION.md`
   - Move `apps/ui/INTEGRATION_SUMMARY.md` → `apps/ui/docs/archive/INTEGRATION_SUMMARY.md`
   - Move `apps/ui/EXTRACTION_PLAN.md` → `apps/ui/docs/archive/EXTRACTION_PLAN.md`
   - Move `apps/ui/PROJECT_STATUS.md` → `apps/ui/docs/archive/PROJECT_STATUS.md`
   - Move `apps/ui/RELEASE.md` → `apps/ui/docs/archive/RELEASE.md`
   - Move `apps/ui/SCRIPTS.md` → `apps/ui/docs/archive/SCRIPTS.md`
   - Move `apps/ui/V0_EXPORT_CHECKLIST.md` → `apps/ui/docs/archive/V0_EXPORT_CHECKLIST.md`
   - Review `apps/ui/SECURITY_NOTES.md` - keep if unique, otherwise archive

4. **Update documentation**:
   - Update root `README.md` to clarify `apps/ui` is canonical UI
   - Update `apps/ui/CONTRACTS.md` to clarify contracts are derived from canonical schemas
   - Create `apps/web/DEPRECATED.md` explaining Next.js shell status
   - Add comments to `packages/spec/openapi.yaml` and `packages/spec/ui-contract/openapi.yaml` clarifying purpose

5. **Update package.json files**:
   - Ensure all packages use consistent naming
   - Remove any references to deprecated artifacts

### Phase 2: Future Improvements (Not in This PR)

1. **Schema consolidation**:
   - Configure Vite to resolve workspace imports
   - Migrate `apps/ui/src/contracts/` to direct imports from `packages/spec/ui-contract/`
   - Add CI validation to ensure UI contracts match canonical schemas

2. **Verifier consolidation**:
   - Extract shared verification logic to `packages/canonical` if duplication becomes a maintenance burden
   - Add tests to ensure browser shim produces identical results to CLI verifier

3. **Next.js shell**:
   - If Next.js is needed, either migrate `apps/ui` components or create new Next.js app
   - Remove `apps/web` if Next.js is not needed

## Consequences

### Positive

- Clear canonical structure for all artifacts
- Reduced confusion about which UI app to use
- Standardized ports and environment variables
- Single source of truth for schemas and verifier logic
- Cleaner repository structure with archived historical docs

### Negative

- Some historical context may be less accessible (mitigated by archiving, not deleting)
- Migration docs in archive may be harder to find (acceptable for v0)

### Risks

- Breaking changes if cleanup accidentally removes required files (mitigated by mechanical-only changes)
- Schema drift if UI contracts are not kept in sync (mitigated by documentation and future CI validation)

## References

- Root `README.md` - Project overview
- `apps/ui/README.md` - UI application documentation
- `packages/spec/ui-contract/README.md` - UI integration contract
- `packages/verifier/README.md` - Verifier documentation
- `apps/ui/CONTRACTS.md` - Contract schema management
