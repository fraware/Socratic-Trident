# Fixture Update Guide

This guide details how to fix all failing contract tests by updating fixture files to match the current schema.

## Summary of Required Changes

All bundle fixtures need the following updates:

1. **Add `meta` object** with `api_version` and `schemas_version`
2. **Update `evidence_context.pack`** structure:
   - Rename `decoys` → `decoy` (singular)
   - Rename `withheld` → `retrieved` (if present)
   - Ensure `provided`, `retrieved`, and `decoy` arrays exist (can be empty)
3. **Fix `bundle_id` pattern** to match `^rb_\d+$` (e.g., `rb_00000001`)
4. **Ensure at least 2 positions** in `debate.debate_output.positions`
5. **Fix `revision.what_changed`** - must be array of strings, not objects
6. **Fix receipt `commit_id` pattern** to match `^cmt_\d+$` (e.g., `cmt_00000001`)

## Detailed Fix Instructions

### 1. Add `meta` Object

Add this object at the top level of each bundle (after `bundle_version`):

```json
"meta": {
  "api_version": "1.0.0",
  "schemas_version": "rb.v1,receipt.v1"
}
```

### 2. Fix `evidence_context.pack` Structure

**Before:**
```json
"evidence_context": {
  "pack": {
    "decoys": [],
    "provided": [...],
    "withheld": []
  }
}
```

**After:**
```json
"evidence_context": {
  "pack": {
    "provided": [...],
    "retrieved": [],
    "decoy": []
  }
}
```

**Note:** If `withheld` exists, move its contents to `retrieved`. If `decoys` exists, rename to `decoy`.

### 3. Fix `bundle_id` Pattern

Ensure `bundle_id` matches pattern `^rb_\d+$`:
- ✅ Valid: `rb_00000001`, `rb_12345678`
- ❌ Invalid: `bundle_001`, `rb-001`, `rb_abc`

### 4. Ensure Minimum 2 Positions

Each bundle must have at least 2 positions in `debate.debate_output.positions` array.

### 5. Fix `revision.what_changed`

**Before:**
```json
"revision": {
  "what_changed": [
    {"field": "positions", "action": "updated"},
    {"field": "synthesis", "action": "modified"}
  ]
}
```

**After:**
```json
"revision": {
  "what_changed": [
    "positions updated",
    "synthesis modified"
  ]
}
```

### 6. Fix Receipt `commit_id` Pattern

Ensure `commit_id` in receipts matches pattern `^cmt_\d+$`:
- ✅ Valid: `cmt_00000001`, `cmt_12345678`
- ❌ Invalid: `commit_001`, `cmt-001`, `cmt_abc`

## Files That Need Updates

### Bundle Fixtures (6 files):
1. `conformance_bundle_child_rev_0005.json`
2. `conformance_bundle_parent_rev_0004.json`
3. `conformance_bundle_rb_v1_committed_full_0002.json`
4. `conformance_bundle_rb_v1_minimal_0001.json`
5. `conformance_bundle_rb_v1_odd_0003.json`
6. `conformance_bundle_rb_v1_published_redacted_0002.json`

### Receipt Fixtures (4 files):
1. `conformance_receipt_child_rev_0005.json`
2. `conformance_receipt_parent_rev_0004.json`
3. `conformance_receipt_v1_ledger7_0003.json`
4. `conformance_receipt_v1_redacted_ledger8_0002.json`

## Step-by-Step Fix Process

### For Each Bundle Fixture:

1. **Open the fixture file** in `packages/spec/fixtures/vectors/`

2. **Add `meta` object** (if missing):
   ```json
   "meta": {
     "api_version": "1.0.0",
     "schemas_version": "rb.v1,receipt.v1"
   }
   ```

3. **Fix `evidence_context.pack`**:
   - If `decoys` exists, rename to `decoy`
   - If `withheld` exists, rename to `retrieved`
   - Ensure all three arrays exist: `provided`, `retrieved`, `decoy`

4. **Fix `bundle_id`** (if needed):
   - Ensure it matches `^rb_\d+$` pattern

5. **Check positions count**:
   - Ensure `debate.debate_output.positions` has at least 2 items

6. **Fix `revision.what_changed`** (if present):
   - Convert any objects to strings
   - Ensure it's an array of strings

### For Each Receipt Fixture:

1. **Open the receipt fixture file**

2. **Fix `commit_id`**:
   - Ensure it matches `^cmt_\d+$` pattern

## Example: Complete Fix for `conformance_bundle_rb_v1_minimal_0001.json`

```json
{
  "bundle_id": "rb_00000001",
  "bundle_version": "rb.v1",
  "meta": {
    "api_version": "1.0.0",
    "schemas_version": "rb.v1,receipt.v1"
  },
  "commitment": { ... },
  "created_at": "2026-01-15T00:00:00Z",
  "debate": { ... },
  "evidence_context": {
    "pack": {
      "provided": [...],
      "retrieved": [],
      "decoy": []
    },
    "usage_summary": { ... }
  },
  "revision": {
    "parent_bundle_hash": null,
    "revision_reason": "user_followup",
    "what_changed": [],
    "json_patch_rfc6902": []
  }
}
```

## Validation

After updating fixtures, run:

```bash
pnpm --filter @trident/spec test
```

All contract tests should pass.

## Notes

- The `meta` object is required for UI contract validation but is optional in the JSON schema (for backwards compatibility)
- Empty arrays (`[]`) are acceptable for `retrieved` and `decoy` if no items exist
- The `withheld` → `retrieved` rename reflects the schema evolution where "withheld" evidence is now tracked as "retrieved" evidence
