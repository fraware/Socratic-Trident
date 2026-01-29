# Version Bump Rules for Contract Changes

This document defines when and how to bump API and schema versions when making changes that affect the contract between the API and UI.

## Overview

**Golden Rule**: Any change that breaks the contract tests in `packages/spec/test/contract.spec.ts` requires a version bump.

The contract tests validate:
- JSON schema compliance (bundle.schema.json, receipt.schema.json)
- Required UI paths exist (positions, synthesis, evidence pack, revision, warnings)
- Version headers are present and correct (X-API-Version, X-Schemas-Version, X-Request-ID)

## When to Bump Versions

### API Version (X-API-Version)

**Format**: Semantic versioning (e.g., `1.0.0`, `1.1.0`, `2.0.0`)

**Bump Major Version (1.0.0 → 2.0.0)** when:
- Removing an endpoint
- Removing a required field from request or response
- Changing field types in incompatible ways (string → number, array → object)
- Making a required field optional (may break clients expecting it)
- Removing response headers that clients rely on
- Changing error codes for the same error condition
- Changing request/response formats (JSON → form-encoded)

**Bump Minor Version (1.0.0 → 1.1.0)** when:
- Adding new endpoints
- Adding optional fields to requests or responses
- Adding new response headers
- Expanding enum values (if clients handle unknown values gracefully)

**Bump Patch Version (1.0.0 → 1.0.1)** when:
- Fixing bugs that don't change the contract
- Improving error messages (same error code)
- Internal improvements that don't affect the API surface

### Schema Version (X-Schemas-Version)

**Format**: Comma-separated list with optional minor version (e.g., `rb.v1`, `rb.v1.1`, `receipt.v1`)

**Bump Major Version (rb.v1 → rb.v2)** when:
- Removing a required field from the schema
- Adding a required field (without default)
- Changing field types
- Changing field semantics in incompatible ways
- Removing enum values that clients rely on
- Making a required field optional (may break clients expecting it)

**Bump Minor Version (rb.v1 → rb.v1.1)** when:
- Adding optional fields to existing objects
- Adding new optional nested objects
- Adding new enum values (if clients handle unknown values gracefully)
- Relaxing constraints (removing minItems, making fields optional)
- Adding new optional endpoints or response fields

**Examples of minor version bumps:**
- Adding `tournament` field to `debate_output` (optional) → `rb.v1.1`
- Adding `rounds` array to `debate_output` (optional) → `rb.v1.2`
- Adding `argument_graph` to `debate_output` (optional) → `rb.v1.3`

**No Version Bump** when:
- Internal schema improvements that don't affect the contract
- Documentation-only changes

## Breaking Change Examples

### Example 1: Remove Required Field

**Change**: Remove `bundle_id` from Bundle schema

**Impact**:
- Schema version: `rb.v1` → `rb.v2` (breaking)
- API version: `1.0.0` → `2.0.0` (breaking)
- Contract tests: Will fail (missing required field)

**Action Required**:
1. Update `bundle.schema.json` to remove `bundle_id` from required array
2. Bump schema version to `rb.v2` in schema file
3. Bump API version to `2.0.0` in OpenAPI spec
4. Update contract tests to expect `rb.v2`
5. Update all fixtures to use new schema version
6. Update UI to handle both `rb.v1` and `rb.v2` during transition

### Example 2: Change Field Type

**Change**: Change `bundle_id` from `string` to `number`

**Impact**:
- Schema version: `rb.v1` → `rb.v2` (breaking)
- API version: `1.0.0` → `2.0.0` (breaking)
- Contract tests: Will fail (type mismatch)

**Action Required**:
1. Update schema to change field type
2. Bump versions as above
3. Update all fixtures
4. Update UI type definitions

### Example 3: Add Required Field

**Change**: Add required `new_field` to Bundle schema

**Impact**:
- Schema version: `rb.v1` → `rb.v2` (breaking)
- API version: `1.0.0` → `2.0.0` (breaking)
- Contract tests: Will fail (missing required field in old fixtures)

**Action Required**:
1. Add field to schema with required: true
2. Bump versions
3. Update all fixtures to include new field
4. Update UI to handle new field

## Non-Breaking Change Examples

### Example 1: Add Optional Field

**Change**: Add optional `metadata` field to Bundle schema

**Impact**:
- Schema version: No change (non-breaking)
- API version: `1.0.0` → `1.1.0` (minor bump for new feature)
- Contract tests: Will pass (optional fields don't break validation)

**Action Required**:
1. Add field to schema (not in required array)
2. Bump API minor version
3. Update fixtures to include new field (optional)
4. No UI changes required (field is optional)

### Example 2: Add New Endpoint

**Change**: Add `GET /v1/sessions/{id}` endpoint

**Impact**:
- Schema version: No change
- API version: `1.0.0` → `1.1.0` (minor bump)
- Contract tests: No change (new endpoint doesn't affect existing contracts)

**Action Required**:
1. Add endpoint to OpenAPI spec
2. Bump API minor version
3. No schema or fixture changes needed

## Version Bump Process

### Step 1: Identify the Change Type

1. Determine if the change is breaking or non-breaking
2. Review contract tests to understand what will break
3. Check VERSIONING.md for detailed guidance

### Step 2: Update Schemas/Specs

1. **For Schema Changes**:
   - Update `packages/spec/ui-contract/bundle.schema.json` or `receipt.schema.json`
   - Update `$id` field to reflect new version (e.g., `bundle.v2.schema.json`)
   - Update `enum` values if version field changed (e.g., `["rb.v2"]`)

2. **For API Changes**:
   - Update `packages/spec/ui-contract/openapi.yaml`
   - Update `info.version` field
   - Update header examples (X-API-Version, X-Schemas-Version)

### Step 3: Update Fixtures

1. Update all conformance fixtures to match new schema
2. Ensure fixtures pass schema validation
3. Add new fixtures if needed for new features

### Step 4: Update Contract Tests

1. Update test expectations if needed
2. Add new test cases for new features
3. Ensure all tests pass

### Step 5: Update Documentation

1. Update `packages/spec/ui-contract/VERSIONING.md` if versioning strategy changes
2. Update `packages/spec/ui-contract/README.md` with new version info
3. Document migration path for breaking changes

### Step 6: Update UI

1. Update UI type definitions to match new schema
2. Update UI validation logic if needed
3. Support both old and new versions during transition (if breaking)

### Step 7: CI Validation

1. Run contract tests: `pnpm --filter @trident/spec test`
2. Ensure all tests pass
3. Verify fixtures validate against schemas

## CI Enforcement

The contract tests run in CI and will fail if:
- Fixtures don't validate against schemas
- Required UI paths are missing
- Version headers are incorrect
- Breaking changes are made without version bumps

**CI will block merges** if contract tests fail. This ensures:
- Breaking changes require explicit version bumps
- Schema changes are validated
- UI paths remain accessible
- Version headers are correct

## Migration Strategy

### For Breaking Changes

1. **Announce deprecation** in release notes
2. **Support both versions** during transition period
3. **Provide migration guide** for clients
4. **Set deprecation timeline** (e.g., remove in next major version)

### For Non-Breaking Changes

1. **Add new fields/endpoints** without breaking existing clients
2. **Document new features** in OpenAPI spec
3. **Update fixtures** to demonstrate new features
4. **No migration required** for existing clients

## Best Practices

1. **Version early, version often**: Don't wait until breaking changes accumulate
2. **Test before bumping**: Run contract tests locally before making changes
3. **Document changes**: Always document what changed and why
4. **Provide migration guides**: Help clients migrate smoothly
5. **Monitor usage**: Track which versions clients are using
6. **Give advance notice**: Announce deprecations before removing features

## References

- `packages/spec/ui-contract/VERSIONING.md` - Detailed versioning guidance
- `packages/spec/test/contract.spec.ts` - Contract test suite
- `packages/spec/ui-contract/openapi.yaml` - OpenAPI specification
- `packages/spec/ui-contract/bundle.schema.json` - Bundle JSON schema
- `packages/spec/ui-contract/receipt.schema.json` - Receipt JSON schema
