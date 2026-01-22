# Contract Schema Management

This document describes how contract schemas are managed in the UI app and how to ensure they stay in sync with the monorepo canonical schemas.

## Current Approach (v0)

Contracts are kept locally in `apps/ui/src/contracts/`:
- `bundle.contract.json` - ResponseBundle validation schema
- `receipt.contract.json` - CommitReceipt validation schema  
- `evidence-strict-fail.contract.json` - 422 error response schema

These are UI-focused contracts that validate fields the UI relies on, but they should be compatible with the canonical schemas in `packages/spec/ui-contract/`.

## Canonical Schemas

The monorepo maintains canonical schemas in `packages/spec/ui-contract/`:
- `bundle.schema.json` - Full ResponseBundle schema (rb.v1)
- `receipt.schema.json` - Full Receipt schema (receipt.v1)
- `openapi.yaml` - Complete OpenAPI specification

## Compatibility Requirements

1. **Schema Versions**: UI contracts must validate data compatible with the canonical schemas
2. **Required Fields**: UI contracts should include all fields the UI relies on
3. **Version Headers**: UI expects `rb.v1` and `receipt.v1` (see `src/lib/config.ts`)

## Future Migration (Option B)

The recommended approach is to import contracts directly from the monorepo:

```typescript
import bundleSchema from "@trident/spec/ui-contract/bundle.schema.json";
import receiptSchema from "@trident/spec/ui-contract/receipt.schema.json";
```

This requires:
1. Configuring Vite to resolve workspace imports
2. Ensuring JSON imports work correctly
3. Updating imports in `src/lib/validation.ts`

## CI Validation (To Be Added)

Add a CI check to ensure contracts match:

```bash
# Compare UI contracts with canonical schemas
# Ensure compatibility and detect drift
pnpm --filter @trident/ui validate-contracts
```

## Manual Validation Checklist

When backend schemas change:

1. Check `packages/spec/ui-contract/` for updated schemas
2. Compare schema IDs and version strings
3. Verify required fields match UI expectations
4. Update UI contracts if needed
5. Test validation with sample responses
