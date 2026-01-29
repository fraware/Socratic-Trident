# Versioning Guidance

This document defines what constitutes a breaking change and how versioning works for the Socratic Trident API and schemas.

## Version Numbers

### API Version (`X-API-Version`)

**Format:** Semantic versioning (e.g., `1.0.0`, `1.1.0`, `2.0.0`)

**Location:** Response header `X-API-Version`

**Increment Rules:**
- **Major** (X.0.0): Breaking changes
- **Minor** (x.Y.0): New features, non-breaking additions
- **Patch** (x.y.Z): Bug fixes, non-breaking changes

### Schema Versions (`X-Schemas-Version`)

**Format:** Comma-separated list with optional minor version (e.g., `rb.v1`, `rb.v1.1`, `receipt.v1`)

**Location:** Response header `X-Schemas-Version`

**Increment Rules:**
- **Major** (v1 → v2): Breaking schema changes only
- **Minor** (v1 → v1.1): Additive optional fields, new optional nested objects
- **Examples:**
  - `rb.v1` - Initial bundle schema version
  - `rb.v1.1` - Added optional `tournament` field
  - `rb.v1.2` - Added optional `rounds` array
  - `rb.v2` - Breaking change (e.g., making `tournament` required)

## Breaking Changes

A breaking change requires incrementing the **major version** of the API or schema.

### API Breaking Changes

These changes require incrementing the API major version (e.g., `1.0.0` → `2.0.0`):

1. **Removing an endpoint**
   - Example: Removing `POST /v1/sessions/{id}/debate/run`
   - Impact: Clients calling this endpoint will fail

2. **Removing a required field** from request or response
   - Example: Removing `session_id` from `CreateSessionResponse`
   - Impact: Clients expecting this field will break

3. **Changing field types** in incompatible ways
   - Example: Changing `session_id` from `string` to `number`
   - Example: Changing an array to a single object
   - Impact: Type validation and parsing will fail

4. **Changing required fields** to optional (may break clients expecting them)
   - Example: Making `bundle` optional in `DebateRunResponse`
   - Impact: Clients may not handle missing fields gracefully

5. **Removing response headers** that clients rely on
   - Example: Removing `X-API-Version` header
   - Impact: Clients checking version headers will fail

6. **Changing error codes** for the same error condition
   - Example: Changing `422` to `400` for evidence strictness failures
   - Impact: Clients handling specific error codes will break

7. **Changing request/response formats** in incompatible ways
   - Example: Changing from JSON to form-encoded
   - Impact: Parsing logic will fail

### Schema Breaking Changes

These changes require incrementing the schema major version (e.g., `rb.v1` → `rb.v2`):

1. **Removing a required field**
   - Example: Removing `bundle_id` from Bundle schema
   - Impact: Validation will fail for existing bundles

2. **Adding a required field** (without default)
   - Example: Adding required `new_field` to Bundle schema
   - Impact: Old bundles will fail validation

3. **Changing field types**
   - Example: Changing `bundle_id` from `string` to `number`
   - Impact: Type validation will fail

4. **Changing field semantics** in incompatible ways
   - Example: Changing `bundle_version` enum from `["rb.v1"]` to `["rb.v2"]` without supporting both
   - Impact: Clients expecting old values will fail

5. **Removing enum values** that clients rely on
   - Example: Removing `"minimal"` from `synthesis_style` enum
   - Impact: Clients using this value will fail validation

## Non-Breaking Changes

These changes do **NOT** require version increment:

### API Non-Breaking Changes

1. **Adding new endpoints**
   - Example: Adding `GET /v1/sessions/{id}`
   - Impact: No impact on existing clients

2. **Adding optional fields** to requests or responses
   - Example: Adding optional `metadata` field to `CreateSessionResponse`
   - Impact: Existing clients continue to work

3. **Adding new response headers**
   - Example: Adding `X-Custom-Header`
   - Impact: Existing clients ignore unknown headers

4. **Expanding enum values** (if client handles unknown values gracefully)
   - Example: Adding `"new_style"` to `synthesis_style` enum
   - Impact: Clients should handle unknown enum values gracefully

5. **Changing error messages** (as long as error code stays the same)
   - Example: Changing error message text for `400 Bad Request`
   - Impact: Clients should not rely on exact error message text

6. **Adding new error codes** for new error conditions
   - Example: Adding `429 Too Many Requests` for rate limiting
   - Impact: Existing clients should handle unknown error codes gracefully

7. **Deprecating fields** (with deprecation notice, removal in next major version)
   - Example: Marking `ablation` as deprecated in favor of `debate_config`
   - Impact: Field still works, clients can migrate gradually

### Schema Non-Breaking Changes (Minor Version Bump)

1. **Adding optional fields** → Minor version bump (rb.v1 → rb.v1.1)
   - Example: Adding optional `tournament` to `debate_output`
   - Impact: Existing bundles continue to validate
   - UI Compatibility: Warns but does not block rendering

2. **Adding new enum values** → Minor version bump
   - Example: Adding `"new_style"` to `synthesis_style` enum
   - Impact: Existing bundles continue to validate
   - UI Compatibility: Warns but does not block rendering

3. **Relaxing constraints** → Minor version bump
   - Example: Making `meta` optional in Bundle schema
   - Impact: Existing bundles continue to validate
   - UI Compatibility: Warns but does not block rendering

4. **Adding new optional nested objects** → Minor version bump
   - Example: Adding optional `rounds` array to `debate_output`
   - Impact: Existing bundles continue to validate
   - UI Compatibility: Warns but does not block rendering

## Versioning Strategy

### Backward Compatibility

**Goal:** Maintain backward compatibility within the same major version.

**Approach:**
- Support deprecated fields alongside new fields
- Provide migration guides for deprecated features
- Give advance notice before removing deprecated features

### Deprecation Process

1. **Announce deprecation** in release notes and documentation
2. **Mark as deprecated** in OpenAPI spec and schemas
3. **Support both old and new** for at least one minor version
4. **Remove in next major version** with clear migration path

### Client Recommendations

**For API Version:**
- Check `X-API-Version` header on every response
- Fail gracefully if version is unsupported
- Log version mismatches for monitoring

**For Schema Versions:**
- Check `X-Schemas-Version` header
- Validate bundle/receipt against expected schema version
- Support multiple schema versions if needed (e.g., `rb.v1` and `rb.v2`)

**For Unknown Fields:**
- Use `additionalProperties: true` in validation (schemas allow extra fields)
- Ignore unknown fields rather than failing validation
- Log unknown fields for monitoring

## Examples

### Breaking Change Example

**Change:** Remove `ablation` field from `DebateRunRequest`

**Version Impact:**
- API version: `1.0.0` → `2.0.0` (breaking)
- Schema version: No change (request schema, not bundle/receipt)

**Migration:**
- Clients must migrate to `debate_config` before upgrading
- Old clients will fail validation

### Non-Breaking Change Example

**Change:** Add optional `metadata` field to `CreateSessionResponse`

**Version Impact:**
- API version: `1.0.0` → `1.1.0` (non-breaking addition)
- Schema version: No change

**Migration:**
- Existing clients continue to work
- New clients can use `metadata` field

### Schema Breaking Change Example

**Change:** Add required `new_field` to Bundle schema

**Version Impact:**
- API version: `1.0.0` → `2.0.0` (breaking)
- Schema version: `rb.v1` → `rb.v2` (breaking)

**Migration:**
- All bundles must include `new_field`
- Old bundles (`rb.v1`) will fail validation against new schema
- Clients must support both `rb.v1` and `rb.v2` during transition

## Best Practices

1. **Version early, version often:** Don't wait until breaking changes accumulate
2. **Document changes:** Always document what changed and why
3. **Provide migration guides:** Help clients migrate smoothly
4. **Test backward compatibility:** Ensure old clients still work
5. **Monitor version usage:** Track which versions clients are using
6. **Give advance notice:** Announce deprecations before removing features
