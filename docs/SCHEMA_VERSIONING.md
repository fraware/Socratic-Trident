# Schema Versioning and Compatibility

## Purpose

Define the version header formats and compatibility rules used across the API, schemas, and UI, including the UI’s fail-closed behavior on major-version mismatches.

## Audience

Engineers changing the API or schemas, and UI developers/operators who need to understand compatibility semantics.

## Last reviewed

2026-03-29

## Related

- `docs/CONTRACT_VERSIONING.md` (repository-wide versioning policy and bump rules)
- `docs/SCHEMA_MANAGEMENT.md` (schema change process and validation gates)
- `packages/spec/ui-contract/` (canonical OpenAPI + JSON Schemas)

This document describes how schema versions are managed and how the UI handles version compatibility.

## Version Headers

The API sends version information in response headers:

- `X-API-Version: 1.0.0` - API version (semver)
- `X-Schemas-Version: rb.v1,receipt.v1` - Schema versions (comma-separated)

## UI Version Expectations

Configured in `apps/ui/src/lib/config.ts`:

```typescript
export const UI_EXPECTED_VERSIONS = {
  apiMajor: '1', // Expects API v1.x.x
  schemas: {
    rb: '1', // Expects rb.v1
    receipt: '1', // Expects receipt.v1
  },
};
```

## Compatibility Assessment

The UI's `assessCompatibility()` function categorizes compatibility into three levels:

### `ok` - Compatible

- API major version matches (e.g., `1.0.0`, `1.1.0`, `1.2.3`)
- Schema major versions match (e.g., `rb.v1`, `receipt.v1`)
- Minor/patch differences are acceptable

### `warn` - Warning

- Missing version headers (permissive for backwards compat)
- Minor/patch differences (informational)

### `block` - Incompatible (Blocks UI Rendering)

- API major version mismatch (e.g., `2.0.0` when expecting `1.x.x`)
- Schema major version mismatch (e.g., `rb.v2` when expecting `rb.v1`)

## Schema Version Format

Schema versions use the format: `{prefix}.v{major}`

Examples:

- `rb.v1` - Bundle schema version 1
- `receipt.v1` - Receipt schema version 1
- `rb.v2` - Bundle schema version 2 (breaking change)

The UI parser handles:

- Comma-separated values: `"rb.v1,receipt.v1"`
- Version format with "v": `"rb.v1"`
- Version format without "v": `"rb.1"` (legacy support)

## Bundle Version Identifier

Bundles include a `bundle_version` field that must match the schema version:

```json
{
  "bundle_id": "rb_00000001",
  "bundle_version": "rb.v1",
  ...
}
```

This field is validated by the canonical schema and must match `X-Schemas-Version` header.

## Breaking Changes

A schema change is **breaking** if the major version increments:

- `rb.v1` → `rb.v2` (breaking)
- `receipt.v1` → `receipt.v2` (breaking)

Breaking changes require:

1. Updating canonical schema version
2. Updating UI version expectations in `config.ts`
3. Updating UI contracts to match new schema
4. Coordinated deployment

## Non-Breaking Changes

Non-breaking changes (no version bump needed):

- Adding optional fields
- Changing field descriptions
- Adding enum values (backwards compatible)

## Version Parsing Implementation

The UI's version parser (`parseSchemaVersion`) handles:

1. **Prefixed with "v"**: `"rb.v1"` → `{prefix: "rb", major: "1"}`
2. **Without "v"**: `"rb.2.0"` → `{prefix: "rb", major: "2"}`
3. **Date format**: `"2024.06.15"` → `{prefix: "date", major: "2024"}`

For comma-separated values, each schema is checked independently.

## Error Messages

When compatibility is blocked, the UI shows:

- **API Version Mismatch**: "API major version mismatch: received v2, expected v1"
- **Schema Version Mismatch**: "Schema major version mismatch: rb.v2 (expected rb.v1)"

Both include suggested actions for fixing the issue.
