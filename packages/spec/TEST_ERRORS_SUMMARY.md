# Test Errors Summary and Solutions

## Test Results Summary

- ✅ **compatibility-matrix.spec.ts**: All 15 tests PASSED
- ⚠️ **contract-stage.spec.ts**: Skipped (requires `STAGE_SMOKE_API_URL` env var - expected)
- ❌ **contract.spec.ts**: 17 tests failed, 9 passed

## Error Categories

### Category 1: Missing `meta` Object (6 bundle fixtures)

**Error:**
```
Missing required field: bundle.meta
→ Add meta object with api_version and schemas_version
```

**Affected Files:**
- `conformance_bundle_child_rev_0005.json`
- `conformance_bundle_parent_rev_0004.json`
- `conformance_bundle_rb_v1_committed_full_0002.json`
- `conformance_bundle_rb_v1_minimal_0001.json`
- `conformance_bundle_rb_v1_odd_0003.json`
- `conformance_bundle_rb_v1_published_redacted_0002.json`

**Solution:**
Add after `bundle_version`:
```json
"meta": {
  "api_version": "1.0.0",
  "schemas_version": "rb.v1,receipt.v1"
}
```

---

### Category 2: Missing `retrieved` and `decoy` Arrays (6 bundle fixtures)

**Error:**
```
/evidence_context/pack: must have required property 'retrieved'
/evidence_context/pack: must have required property 'decoy'
```

**Affected Files:** Same as Category 1

**Solution:**
Update `evidence_context.pack`:
```json
"evidence_context": {
  "pack": {
    "provided": [...],  // Keep existing
    "retrieved": [],     // Add (or rename from "withheld")
    "decoy": []          // Add (or rename from "decoys")
  }
}
```

**Note:** If fixture has `decoys` (plural), rename to `decoy` (singular). If it has `withheld`, rename to `retrieved`.

---

### Category 3: Invalid `bundle_id` Pattern (3 bundle fixtures)

**Error:**
```
/bundle_id: must match pattern "^rb_\d+$"
```

**Affected Files:**
- `conformance_bundle_child_rev_0005.json`
- `conformance_bundle_parent_rev_0004.json`
- `conformance_bundle_rb_v1_odd_0003.json`

**Solution:**
Ensure `bundle_id` matches pattern `^rb_\d+$`:
- ✅ Valid: `rb_00000001`, `rb_12345678`
- ❌ Invalid: `bundle_001`, `rb-001`, `rb_abc`

**Manual Fix Required:** Check each file and correct the `bundle_id` value.

---

### Category 4: Insufficient Positions Count (2 bundle fixtures)

**Error:**
```
/debate/debate_output/positions: must NOT have fewer than 2 items
positions must have ≥2 positions (default dissent), got 0
```

**Affected Files:**
- `conformance_bundle_child_rev_0005.json`
- `conformance_bundle_parent_rev_0004.json`

**Solution:**
Ensure `debate.debate_output.positions` array has at least 2 items. Add missing positions if needed.

**Manual Fix Required:** Review fixture structure and add positions.

---

### Category 5: Invalid `what_changed` Type (1 bundle fixture)

**Error:**
```
/revision/what_changed/0: must be string
/revision/what_changed/1: must be string
```

**Affected Files:**
- `conformance_bundle_child_rev_0005.json`

**Solution:**
Convert `what_changed` from array of objects to array of strings:

**Before:**
```json
"what_changed": [
  {"field": "positions", "action": "updated"},
  {"field": "synthesis", "action": "modified"}
]
```

**After:**
```json
"what_changed": [
  "positions updated",
  "synthesis modified"
]
```

---

### Category 6: Invalid `commit_id` Pattern (4 receipt fixtures)

**Error:**
```
/commit_id: must match pattern "^cmt_\d+$"
```

**Affected Files:**
- `conformance_receipt_child_rev_0005.json`
- `conformance_receipt_parent_rev_0004.json`
- `conformance_receipt_v1_ledger7_0003.json`
- `conformance_receipt_v1_redacted_ledger8_0002.json`

**Solution:**
Ensure `commit_id` matches pattern `^cmt_\d+$`:
- ✅ Valid: `cmt_00000001`, `cmt_12345678`
- ❌ Invalid: `commit_001`, `cmt-001`, `cmt_abc`

**Manual Fix Required:** Check each receipt file and correct the `commit_id` value.

---

## Quick Fix Guide

### Option 1: Automated Script (Recommended)

Run the automated fix script:

```bash
node packages/spec/scripts/fix-fixtures.js
```

This will:
- ✅ Add missing `meta` objects
- ✅ Fix `evidence_context.pack` structure (decoys→decoy, withheld→retrieved)
- ✅ Ensure required arrays exist
- ⚠️ Warn about issues requiring manual fixes

**After running the script, manually fix:**
- `bundle_id` pattern mismatches
- `commit_id` pattern mismatches  
- Positions count < 2
- `what_changed` object-to-string conversion (if script didn't catch it)

### Option 2: Manual Fix

Follow the detailed guide in `FIXTURE_UPDATE_GUIDE.md` to fix each file manually.

---

## Verification

After fixing fixtures, run tests:

```bash
pnpm --filter @trident/spec test
```

Expected result:
- ✅ compatibility-matrix.spec.ts: 15/15 passed
- ⚠️ contract-stage.spec.ts: Skipped (expected)
- ✅ contract.spec.ts: 26/26 passed

---

## Files Requiring Manual Attention

These files have issues that may require manual review:

1. **`conformance_bundle_child_rev_0005.json`**
   - Fix `bundle_id` pattern
   - Ensure ≥2 positions
   - Fix `what_changed` (objects → strings)

2. **`conformance_bundle_parent_rev_0004.json`**
   - Fix `bundle_id` pattern
   - Ensure ≥2 positions

3. **`conformance_bundle_rb_v1_odd_0003.json`**
   - Fix `bundle_id` pattern

4. **All receipt fixtures** (4 files)
   - Fix `commit_id` pattern

---

## Common Patterns to Fix

### Pattern 1: Legacy `decoys` → `decoy`
```json
// Before
"pack": { "decoys": [] }

// After  
"pack": { "decoy": [] }
```

### Pattern 2: Legacy `withheld` → `retrieved`
```json
// Before
"pack": { "withheld": [...] }

// After
"pack": { "retrieved": [...] }
```

### Pattern 3: Missing `meta` object
```json
// Before
{
  "bundle_id": "rb_00000001",
  "bundle_version": "rb.v1",
  "commitment": { ... }
}

// After
{
  "bundle_id": "rb_00000001",
  "bundle_version": "rb.v1",
  "meta": {
    "api_version": "1.0.0",
    "schemas_version": "rb.v1,receipt.v1"
  },
  "commitment": { ... }
}
```

---

## Notes

- The `meta` object is required for UI contract validation (even though it's optional in JSON schema)
- Empty arrays are acceptable for `retrieved` and `decoy`
- Pattern fixes (`bundle_id`, `commit_id`) require careful review to ensure IDs remain meaningful
- Position count fixes may require understanding the fixture's intended structure
