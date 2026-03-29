# Contract Versioning Policy

## Purpose

Define the versioning policy for Socratic Trident API and schema contracts, including bump rules and compatibility expectations between the API, schemas, and UI.

## Audience

Engineers changing API responses or schemas, and UI developers/operators responsible for compatibility and rollout safety.

## Last reviewed

2026-03-29

## Related

- `docs/SCHEMA_VERSIONING.md` (header format expectations and UI fail-closed behavior)
- `packages/spec/ui-contract/` (canonical OpenAPI + JSON Schemas)
- `packages/spec/test/contract.spec.ts` (golden contract tests)

---

This document defines the versioning policy for Socratic Trident API and schema contracts, ensuring compatibility as new fields are added (retrievers, tournament, multi-round, etc.).

## Version Format

### API Version (`X-API-Version`)

- **Format**: Semantic versioning (e.g., `1.0.0`, `1.1.0`, `2.0.0`)
- **Major** (X.0.0): Breaking changes
- **Minor** (x.Y.0): New features, additive optional fields
- **Patch** (x.y.Z): Bug fixes, non-breaking changes

### Schema Version (`X-Schemas-Version`)

- **Format**: Comma-separated list with optional minor version (e.g., `rb.v1`, `rb.v1.1`, `receipt.v1`)
- **Major** (v1 → v2): Breaking changes only
- **Minor** (v1 → v1.1): Additive optional fields, new optional nested objects
- **Examples**:
  - `rb.v1` - Bundle schema version 1.0 (initial)
  - `rb.v1.1` - Bundle schema version 1.1 (additive changes)
  - `rb.v1.2` - Bundle schema version 1.2 (more additive changes)
  - `rb.v2` - Bundle schema version 2.0 (breaking changes)

## Version Bump Rules

### Schema Major Version Bump (rb.v1 → rb.v2)

**Only for breaking changes:**

- Removing a required field
- Adding a required field (without default)
- Changing field types (string → number, array → object)
- Changing field semantics in incompatible ways
- Removing enum values that clients rely on
- Making a required field optional (may break clients expecting it)

### Schema Minor Version Bump (rb.v1 → rb.v1.1)

**For additive optional changes:**

- Adding optional fields to existing objects
- Adding new optional nested objects
- Adding new enum values (if clients handle unknown values gracefully)
- Relaxing constraints (removing minItems, making fields optional)
- Adding new optional endpoints or response fields

**Examples of minor version bumps:**

- Adding `tournament` field to `debate_output` (optional)
- Adding `rounds` array to `debate_output` (optional)
- Adding `argument_graph` to `debate_output` (optional)
- Adding new optional fields to `Position` schema

### API Version Bump

- **Major** (1.0.0 → 2.0.0): Breaking API changes (endpoint removal, required field removal)
- **Minor** (1.0.0 → 1.1.0): New endpoints, additive optional fields, schema minor bumps
- **Patch** (1.0.0 → 1.0.1): Bug fixes, non-breaking improvements

## Compatibility Matrix

### UI Compatibility Assessment

The UI uses three compatibility levels:

1. **`ok`** - Fully compatible
   - API major version matches (e.g., `1.0.0`, `1.1.0`, `1.2.3`)
   - Schema major version matches (e.g., `rb.v1`, `rb.v1.1`, `rb.v1.2`)
   - Minor/patch differences are acceptable

2. **`warn`** - Compatible with warnings
   - Schema minor version upgrade (e.g., UI expects `rb.v1`, receives `rb.v1.1`)
   - Missing version headers (permissive for backwards compat)
   - Informational only - UI still renders

3. **`block`** - Incompatible (Blocks UI Rendering)
   - API major version mismatch (e.g., `2.0.0` when expecting `1.x.x`)
   - Schema major version mismatch (e.g., `rb.v2` when expecting `rb.v1`)

### Backwards Compatibility Guarantees

**Schema Minor Versions (v1 → v1.1):**

- Old bundles (`rb.v1`) remain valid
- New bundles (`rb.v1.1`) can be rendered by old UI (missing fields ignored)
- UI degrades gracefully when optional fields are missing

**Schema Major Versions (v1 → v2):**

- Breaking changes require UI update
- Old bundles may not validate against new schema
- New bundles may not render in old UI

## Implementation

### Schema Version Parsing

The UI parses schema versions to extract major and minor components:

```typescript
// Examples:
"rb.v1"     → { prefix: "rb", major: "1", minor: null }
"rb.v1.1"   → { prefix: "rb", major: "1", minor: "1" }
"rb.v1.2"   → { prefix: "rb", major: "1", minor: "2" }
"rb.v2"     → { prefix: "rb", major: "2", minor: null }
```

### Compatibility Check Logic

```typescript
// Major version match → ok
if (receivedMajor === expectedMajor) {
  // Minor version difference → warn (not block)
  if (receivedMinor !== expectedMinor) {
    return { level: 'warn', reason: 'Schema minor version upgrade' };
  }
  return { level: 'ok' };
}

// Major version mismatch → block
return { level: 'block', reason: 'Schema major version mismatch' };
```

## Version Header Format

### Current Format

```
X-API-Version: 1.1.0
X-Schemas-Version: rb.v1.1,receipt.v1
```

### Examples

**Initial release:**

```
X-API-Version: 1.0.0
X-Schemas-Version: rb.v1,receipt.v1
```

**After adding tournament field (minor bump):**

```
X-API-Version: 1.1.0
X-Schemas-Version: rb.v1.1,receipt.v1
```

**After adding multi-round support (minor bump):**

```
X-API-Version: 1.2.0
X-Schemas-Version: rb.v1.2,receipt.v1
```

**After breaking change (major bump):**

```
X-API-Version: 2.0.0
X-Schemas-Version: rb.v2,receipt.v1
```

## Migration Strategy

### For Additive Changes (Minor Bump)

1. **Add optional fields** to schema (not in `required` array)
2. **Bump schema minor version** (e.g., `rb.v1` → `rb.v1.1`)
3. **Bump API minor version** (e.g., `1.0.0` → `1.1.0`)
4. **Update version headers** in API responses
5. **Update fixtures** to include new fields (optional)
6. **No UI changes required** - fields are optional, UI degrades gracefully

### For Breaking Changes (Major Bump)

1. **Announce deprecation** in release notes
2. **Support both versions** during transition period
3. **Provide migration guide** for clients
4. **Set deprecation timeline** (e.g., remove in next major version)
5. **Update UI** to handle new version or block old version

## Testing

### Compatibility Matrix Tests

Tests ensure:

- UI can render bundles from previous minor schema versions
- Contract tests ensure server advertises correct versions
- Old fixtures still verify against current schema
- New fixtures validate against new schema versions

### Test Cases

1. **Old bundle (rb.v1) → New UI (expects rb.v1.1)**
   - Should render with `warn` level
   - Missing optional fields should not break rendering

2. **New bundle (rb.v1.1) → Old UI (expects rb.v1)**
   - Should render with `warn` level
   - Unknown optional fields should be ignored

3. **Breaking bundle (rb.v2) → Old UI (expects rb.v1)**
   - Should block rendering
   - Should show clear error message

## Examples

### Example 1: Adding Tournament Field (Minor Bump)

**Schema Change:**

```json
{
  "debate_output": {
    "properties": {
      "tournament": {
        "type": "object",
        "description": "Tournament rankings (optional, added in v1.1)"
      }
    }
  }
}
```

**Version Bump:**

- Schema: `rb.v1` → `rb.v1.1`
- API: `1.0.0` → `1.1.0`
- Header: `X-Schemas-Version: rb.v1.1,receipt.v1`

**Compatibility:**

- Old bundles (`rb.v1`) still valid
- New bundles (`rb.v1.1`) render in old UI (tournament field ignored)
- UI shows `warn` when receiving `rb.v1.1` but expecting `rb.v1`

### Example 2: Breaking Change (Major Bump)

**Schema Change:**

```json
{
  "debate_output": {
    "required": ["positions", "synthesis", "tournament"],  // tournament now required
    "properties": {
      "tournament": { ... }
    }
  }
}
```

**Version Bump:**

- Schema: `rb.v1.1` → `rb.v2`
- API: `1.1.0` → `2.0.0`
- Header: `X-Schemas-Version: rb.v2,receipt.v1`

**Compatibility:**

- Old bundles (`rb.v1.1`) invalid against new schema
- New bundles (`rb.v2`) block rendering in old UI
- UI shows `block` when receiving `rb.v2` but expecting `rb.v1`

## Best Practices

1. **Prefer minor bumps** for additive changes
2. **Only major bumps** for breaking changes
3. **Always add optional fields** when possible
4. **Document version changes** in release notes
5. **Test backwards compatibility** before releasing
6. **Provide migration guides** for breaking changes
7. **Monitor version usage** to plan deprecations

## References

- `packages/spec/ui-contract/README.md` - UI integration contract artifacts (OpenAPI + JSON schemas)
- `packages/spec/ui-contract/openapi.yaml` - Canonical OpenAPI 3.1 specification
- `packages/spec/ui-contract/bundle.schema.json` - Bundle JSON Schema
- `packages/spec/ui-contract/receipt.schema.json` - Receipt JSON Schema
- `apps/ui/src/lib/config.ts` - UI compatibility assessment logic
- `packages/spec/test/contract.spec.ts` - Contract test suite
