# Schema Management

## Purpose

Define where contract schemas live, how they are updated, and what validation gates prevent drift between the UI and backend.

## Audience

Engineers modifying API responses, UI contract expectations, or schema/fixture validation behavior.

## Last reviewed

2026-03-29

## Related

- `docs/SCHEMA_VERSIONING.md` (version bump policy and UI compatibility behavior)
- `docs/CONTRACT_VERSIONING.md` (header formats and compatibility matrix)
- `packages/spec/ui-contract/README.md` (schema artifacts and OpenAPI location)

---

This document describes how schemas are managed to prevent drift between UI and backend.

## Single Source of Truth

**Canonical Schemas**: `packages/spec/ui-contract/`

- `bundle.schema.json` - Full ResponseBundle schema (rb.v1)
- `receipt.schema.json` - Full Receipt schema (receipt.v1)
- `openapi.yaml` - Complete OpenAPI specification

**UI Contracts** (v0): `apps/ui/src/contracts/` (JSON fixtures)

- `bundle.contract.json` - UI-focused subset validation
- `receipt.contract.json` - UI-focused subset validation
- `evidence-strict-fail.contract.json` - 422 error response schema

**Runtime checks**: `apps/ui/src/lib/contracts.ts` (and tests in `apps/ui/src/lib/contracts.test.ts`) implement the UI-side contract validation used at runtime.

## Version Expectations

### API Version

- **Expected**: Major version `1` (e.g., `1.0.0`, `1.1.0`, `1.2.3`)
- **Header**: `X-API-Version: 1.0.0`
- **Mismatch Behavior**: Blocks UI rendering (breaking change)

### Schema Versions

- **Expected**: `rb.v1` and `receipt.v1`
- **Header**: `X-Schemas-Version: rb.v1,receipt.v1`
- **Format**: Comma-separated list of schema versions
- **Mismatch Behavior**: Blocks UI rendering (breaking change)

### Bundle Version Identifier

- **Expected**: `rb.v1` (in `bundle.bundle_version` field)
- **Mismatch Behavior**: Schema validation will fail

## Schema Compatibility

UI contracts are **subset validators** - they validate only fields the UI relies on, but those fields must match the canonical schema exactly.

### Compatibility Rules

1. **Required Fields**: UI contract required fields must exist in canonical schema (or be UI-specific additions like `session_id`)
2. **Property Types**: Overlapping properties must have matching types
3. **Version Identifiers**: Schema version strings must match (e.g., `rb.v1`)

### UI-Specific Fields

The UI may add fields like `session_id` for its own use. These are acceptable as long as:

- They don't conflict with canonical schema fields
- The canonical schema fields are still validated correctly

## CI Validation

Schema compatibility is enforced in CI:

```bash
pnpm validate:schemas
```

This script (`scripts/validate-schemas.mjs`, invoked by `pnpm validate:schemas`):

- Validates UI contracts are compatible with canonical schemas
- Checks version identifiers match
- Blocks merges if drift is detected

**Location**: `.github/workflows/ci.yml` runs `pnpm validate:schemas` alongside lint/typecheck/tests

## Version Parsing

The UI compatibility checker (`apps/ui/src/lib/config.ts`) handles:

- Comma-separated schema versions: `"rb.v1,receipt.v1"`
- Version formats: `rb.v1`, `rb.2.0`, `receipt.v1`
- Missing headers (warns, doesn't block)

## Schema Updates

When backend schemas change:

1. **Update canonical schema** in `packages/spec/ui-contract/`
2. **Run validation**: `pnpm validate:schemas`
3. **Update UI contract** if needed (to match new canonical structure)
4. **Update version expectations** in `apps/ui/src/lib/config.ts` if major version changes
5. **Test**: Ensure UI still validates responses correctly

## Future: Direct Imports (Preferred)

The preferred approach is for UI to import schemas directly from the canonical location:

```typescript
import bundleSchema from '@trident/spec/ui-contract/bundle.schema.json';
import receiptSchema from '@trident/spec/ui-contract/receipt.schema.json';
```

This requires:

- Vite workspace resolution configured (✅ done)
- Spec package exports configured (✅ done)
- UI package dependency on `@trident/spec` (✅ done)

**Migration**: Update `apps/ui/src/lib/validation.ts` to use direct imports instead of local contracts.

## Breaking Changes

A schema change is **breaking** if:

- Major version increments (rb.v1 → rb.v2)
- Required fields are removed
- Field types change incompatibly
- Field names change

Breaking changes require:

1. Updating canonical schema version
2. Updating UI version expectations
3. Updating UI contracts to match
4. Coordinated deployment

## Non-Breaking Changes

A schema change is **non-breaking** if:

- New optional fields are added
- Field descriptions change
- Additional enum values are added (backwards compatible)

Non-breaking changes:

- Update canonical schema
- UI contracts continue to work
- No version bump needed
