This package contains the living specification artifacts (schemas and examples).

- `fixtures/`: canonical JSON fixtures used by tests and SDK examples.
- `schemas/`: JSON Schemas for `rb.v1`, `receipt.v1`, etc. (to be added).
- `ui-contract/`: UI integration contract artifacts (OpenAPI spec, JSON schemas, versioning guide).
- `openapi.yaml`: API OpenAPI specification (source of truth for endpoints and models).
- `ui-contract/openapi.yaml`: UI-focused OpenAPI specification (frontend/client generation entrypoint).
- `ui-contract/bundle.schema.json` / `ui-contract/receipt.schema.json`: Runtime validation schemas (Ajv-compatible).
- `test/contract.spec.ts`: Golden contract tests that prevent API/UI drift.

## Contract Tests

The contract tests validate API contracts and schema compliance:

### Test Suites

1. **`test/contract.spec.ts`**: Golden contract tests (fixture-based)
   - **Schema Compliance**: All fixtures validate against JSON schemas (bundle.schema.json, receipt.schema.json)
   - **UI Path Requirements**: All required UI paths exist (positions, synthesis, evidence pack, revision, warnings)
   - **Version Headers**: Required headers are present (X-API-Version, X-Schemas-Version, X-Request-ID)
   - **Breaking Change Detection**: Tests fail when breaking changes are made without version bumps

2. **`test/compatibility-matrix.spec.ts`**: Version compatibility tests
   - Backwards compatibility: Old fixtures validate against current schema
   - Forward compatibility: New optional fields (tournament, rounds, argument_graph) are accepted
   - UI compatibility assessment: Version header parsing and compatibility levels

3. **`test/contract-stage.spec.ts`**: Stage/deployment contract tests
   - Tests deployed API endpoints against schemas
   - **Skips automatically** when `STAGE_SMOKE_API_URL` or `TRIDENT_API_BASE_URL` is not set
   - Requires deployed stack to run

These tests run in CI and **block merges** if they fail, ensuring:

- Breaking changes require explicit version bumps
- Schema changes are validated
- UI paths remain accessible
- Version headers are correct
- Backwards/forwards compatibility is maintained

### Running Contract Tests

```bash
# Run all contract tests (fixture-based + compatibility)
pnpm --filter @trident/spec test

# Watch mode
pnpm --filter @trident/spec test:watch

# Stage contract tests (requires deployed API)
STAGE_SMOKE_API_URL=https://api.example.com pnpm --filter @trident/spec test
```

### Fixture Requirements

All bundle fixtures must include:

- `meta` object with `api_version` and `schemas_version`
- `evidence_context.pack` with `provided`, `retrieved`, and `decoy` arrays
- `bundle_id` matching pattern `^rb_\d+$`
- At least 2 positions in `debate.debate_output.positions`
- `revision` object with `parent_bundle_hash`, `revision_reason`, `what_changed` (array of strings), and `json_patch_rfc6902`

All receipt fixtures must include:

- `commit_id` matching pattern `^cmt_\d+$`

Fixture update workflow:

- **Source of truth fixtures**: `fixtures/vectors/*.json`
- **Schema validation scripts**: `scripts/validate-fixtures.js` and `scripts/fix-fixtures.js`
- **Policy**: `docs/SCHEMA_MANAGEMENT.md` and `docs/CONTRACT_VERSIONING.md`

### Version Bump Rules

See `docs/CONTRACT_VERSIONING.md` and `docs/SCHEMA_VERSIONING.md` for versioning policy and bump rules.

**Golden Rule**: Any change that breaks the contract tests requires a version bump.
