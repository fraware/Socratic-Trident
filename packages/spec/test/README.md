# Contract Test Suite

State-of-the-art contract testing implementation that prevents API/UI drift and enforces versioning discipline.

## Overview

The contract tests validate:
1. **JSON Schema Compliance**: All fixtures validate against `bundle.schema.json` and `receipt.schema.json`
2. **UI Path Requirements**: All required UI paths exist (positions, synthesis, evidence pack, revision, warnings)
3. **Version Headers**: Required headers are present and correct (X-API-Version, X-Schemas-Version, X-Request-ID)
4. **Breaking Change Detection**: Tests fail when breaking changes are made without version bumps

## Features

### State-of-the-Art Implementation

- **Type-Safe**: Full TypeScript type definitions for fixtures
- **Performance**: Parallel test execution, cached validators
- **Error Reporting**: Detailed error messages with actionable suggestions
- **Dynamic Discovery**: Automatically discovers fixtures (with fallback)
- **Comprehensive Validation**: Validates schemas, UI paths, and headers
- **CI-Safe**: Uses fixtures only (no external dependencies)

### Error Messages

Tests provide detailed, actionable error messages:

```
Schema validation failed for conformance_bundle_rb_v1_minimal_0001.json:
  /debate: Missing required field
    → Add debate object with debate_output
  /debate/debate_output/positions: positions must have ≥2 positions
    → Add at least one more position to satisfy default dissent requirement
```

### Test Organization

- **Schema Validation**: Validates all fixtures against JSON schemas
- **UI Path Validation**: Ensures all required UI paths exist
- **Header Validation**: Validates version headers with semantic version checking
- **Integration Tests**: Full bundle + receipt contract validation
- **Breaking Change Detection**: Detects missing fields, wrong versions, etc.

## Running Tests

```bash
# Run all contract tests
pnpm --filter @trident/spec test

# Watch mode
pnpm --filter @trident/spec test:watch

# UI mode (interactive)
pnpm --filter @trident/spec test:ui

# With coverage
pnpm --filter @trident/spec test:coverage
```

## Test Files

- `contract.spec.ts`: Main contract test suite (fixture-based golden tests)
- `compatibility-matrix.spec.ts`: Version compatibility and schema evolution tests
- `contract-stage.spec.ts`: Stage/deployment contract tests (skips when env vars not set)
- `utils.ts`: Shared test utilities (error formatting, fixture discovery)

## CI Integration

Tests run in CI and **block merges** if they fail. This ensures:
- Breaking changes require explicit version bumps
- Schema changes are validated
- UI paths remain accessible
- Version headers are correct

## Version Bump Rules

See `../VERSION_BUMP_RULES.md` for detailed guidance on when and how to bump versions.

**Golden Rule**: Any change that breaks these tests requires a version bump.

## Best Practices

1. **Run tests locally** before making schema changes
2. **Review error messages** carefully - they include suggestions
3. **Update fixtures** when making non-breaking changes
4. **Bump versions** when making breaking changes
5. **Document changes** in version bump process

## Troubleshooting

### Tests Fail After Schema Change

1. Check if the change is breaking or non-breaking
2. If breaking: Bump schema version and update contract tests
3. If non-breaking: Update fixtures to match new schema
4. See `VERSION_BUMP_RULES.md` for detailed guidance

### Fixture Not Found

Tests automatically discover fixtures. If a fixture is missing:
1. Check `fixtures/vectors/` directory
2. Ensure fixture name matches pattern: `conformance_bundle_*.json` or `conformance_receipt_*.json`
3. Fallback to hardcoded list if directory read fails

### Validation Errors

Error messages include:
- **Path**: Where the error occurred
- **Message**: What went wrong
- **Suggestion**: How to fix it

Follow the suggestions to resolve validation errors.

### Stage Contract Tests

The `contract-stage.spec.ts` test suite validates deployed API endpoints. It automatically skips when environment variables are not set:

```bash
# Stage tests skip automatically (no env vars)
pnpm --filter @trident/spec test

# Run stage tests (requires deployed API)
STAGE_SMOKE_API_URL=https://api.example.com pnpm --filter @trident/spec test
```

This ensures local development doesn't fail due to missing deployment configuration.
