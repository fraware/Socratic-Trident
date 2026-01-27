This package contains the living specification artifacts (schemas and examples).

- `fixtures/`: canonical JSON fixtures used by tests and SDK examples.
- `schemas/`: JSON Schemas for `rb.v1`, `receipt.v1`, etc. (to be added).
- `ui-contract/`: UI integration contract artifacts (OpenAPI spec, JSON schemas, versioning guide).
- `UI_INTEGRATION_CONTRACT.md`: Complete UI integration contract documentation.
- `test/contract.spec.ts`: Golden contract tests that prevent API/UI drift.
- `VERSION_BUMP_RULES.md`: Rules for when and how to bump API/schema versions.

## Contract Tests

The contract tests in `test/contract.spec.ts` validate:

1. **Schema Compliance**: All fixtures validate against JSON schemas (bundle.schema.json, receipt.schema.json)
2. **UI Path Requirements**: All required UI paths exist (positions, synthesis, evidence pack, revision, warnings)
3. **Version Headers**: Required headers are present (X-API-Version, X-Schemas-Version, X-Request-ID)
4. **Breaking Change Detection**: Tests fail when breaking changes are made without version bumps

These tests run in CI and **block merges** if they fail, ensuring:
- Breaking changes require explicit version bumps
- Schema changes are validated
- UI paths remain accessible
- Version headers are correct

### Running Contract Tests

```bash
# Run contract tests
pnpm --filter @trident/spec test

# Watch mode
pnpm --filter @trident/spec test:watch
```

### Version Bump Rules

See `VERSION_BUMP_RULES.md` for detailed guidance on when and how to bump versions when making contract changes.

**Golden Rule**: Any change that breaks the contract tests requires a version bump.


