These fixtures are treated as part of the v1 contract and should remain stable.

- `rb.v1`: Response Bundle examples
- `receipt.v1`: Commit receipt examples
- `tv.*`: Verification vectors (precomputed canonical leaves, receipts, and hashes)

## Fixture Structure Requirements

All bundle fixtures must conform to the current schema:

### Required Fields

- **`meta`**: Object with `api_version` (e.g., "1.0.0") and `schemas_version` (e.g., "rb.v1,receipt.v1")
- **`bundle_id`**: Must match pattern `^rb_\d+$` (e.g., `rb_00000001`)
- **`evidence_context.pack`**: Must include:
  - `provided`: Array of evidence items
  - `retrieved`: Array of evidence items (can be empty)
  - `decoy`: Array of decoy evidence items (can be empty)
- **`debate.debate_output.positions`**: Must have at least 2 positions (default dissent requirement)
- **`revision`**: Must include:
  - `parent_bundle_hash`: String or null
  - `revision_reason`: String
  - `what_changed`: Array of strings (not objects)
  - `json_patch_rfc6902`: Array of RFC6902 patch operations

### Receipt Fixture Requirements

- **`commit_id`**: Must match pattern `^cmt_\d+$` (e.g., `cmt_00000001`)

## Updating Fixtures

When schema changes require fixture updates:

1. See `../FIXTURE_UPDATE_GUIDE.md` for detailed update instructions
2. Use `../scripts/fix-fixtures.js` for automated fixes (adds meta, fixes pack structure)
3. Manually fix pattern mismatches (`bundle_id`, `commit_id`) if needed
4. Run tests to verify: `pnpm --filter @trident/spec test`

## Legacy Field Names

Older fixtures may use:
- `decoys` (plural) → should be `decoy` (singular)
- `withheld` → should be `retrieved`

The fix script handles these conversions automatically.


