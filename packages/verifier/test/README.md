# Verifier Conformance Tests

This directory contains conformance tests that verify the verifier implementation against authoritative test vectors.

## Test Structure

The test suite in `verifier.conformance.spec.ts`:

1. **Enumerates all conformance vectors** - Systematically tests all bundle/receipt/disclosed leaves files
2. **Positive tests** - Verifies each vector passes verification (`ok === true`)
3. **Negative tests** - Mutates data in-memory and verifies failures are detected (`ok === false`)

## Conformance Vectors

All vectors are located in `test/vectors/`:

- **0001**: Minimal bundle + receipt
- **0002**: Redacted bundle + receipt + disclosed leaves
- **0003**: Odd ledger7 duplicate-last-leaf
- **0004-0005**: Revision chain (parent + child bundles)

## CI Integration

These tests are run as part of the CI pipeline (`pnpm test`). **Any test failure will block merges** - the CI workflow will fail if conformance tests fail.

## Running Tests

```bash
# Run all verifier tests
pnpm --filter @trident/verifier test

# Run only conformance tests
pnpm --filter @trident/verifier test verifier.conformance
```

## Adding New Vectors

When adding new conformance vectors:

1. Add the vector files to `test/vectors/`
2. Add a test case to `enumerateConformanceCases()` in `verifier.conformance.spec.ts`
3. Ensure the test calls the appropriate verifier function(s)
4. Add a negative test case if applicable

