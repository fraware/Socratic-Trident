# Contract Schema Management

This document describes how contract schemas are managed in the UI app and how to ensure they stay in sync with the monorepo canonical schemas.

## Current Approach (v0)

Contracts are kept locally in `apps/ui/src/contracts/`:
- `bundle.contract.json` - ResponseBundle validation schema
- `receipt.contract.json` - CommitReceipt validation schema  
- `evidence-strict-fail.contract.json` - 422 error response schema

**Note**: These are UI-specific subsets derived from the canonical schemas. They validate only the fields the UI relies on, but are compatible with the canonical schemas in `packages/spec/ui-contract/`.

## Canonical Schemas

The monorepo maintains canonical schemas in `packages/spec/ui-contract/`:
- `bundle.schema.json` - Full ResponseBundle schema (rb.v1)
- `receipt.schema.json` - Full Receipt schema (receipt.v1)
- `openapi.yaml` - Complete OpenAPI specification

## Compatibility Requirements

1. **Schema Versions**: UI contracts must validate data compatible with the canonical schemas
2. **Required Fields**: UI contracts should include all fields the UI relies on
3. **Version Headers**: UI expects `rb.v1` and `receipt.v1` (see `src/lib/config.ts`)

## Future Migration (Option B - Preferred)

The recommended approach is to import schemas directly from the canonical location:

```typescript
import bundleSchema from "@trident/spec/ui-contract/bundle.schema.json";
import receiptSchema from "@trident/spec/ui-contract/receipt.schema.json";
```

**Status**: Infrastructure ready (Vite alias configured, spec package exports configured, dependency added)

**Migration Steps**:
1. Update `src/lib/validation.ts` to import from `@trident/spec/ui-contract/`
2. Remove local contract files from `src/contracts/`
3. Test that validation still works correctly
4. Update this documentation

**Benefits**:
- Single source of truth (no drift possible)
- Schema changes automatically propagate to UI
- No manual sync needed

## CI Validation

Schema compatibility is enforced in CI via `pnpm validate:schemas`:

```bash
# Validate UI contracts match canonical schemas
pnpm validate:schemas
```

This script:
- Checks that UI contract required fields exist in canonical schemas
- Verifies UI contract properties match canonical (type, structure)
- Ensures schema version identifiers are compatible
- Blocks merges if drift is detected

The validation allows UI contracts to be subsets (validating only fields UI relies on), but those fields must match the canonical schema exactly.

## Manual Validation Checklist

When backend schemas change:

1. Check `packages/spec/ui-contract/` for updated schemas
2. Compare schema IDs and version strings
3. Verify required fields match UI expectations
4. Update UI contracts if needed
5. Test validation with sample responses
