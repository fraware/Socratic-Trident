# API Integration Tests

Integration tests for the Socratic Trident API that validate runtime behavior.

## Test Structure

- **`api-flow.test.ts`**: Full API flow tests (session → inquiry → debate)
- **`evidence-strictness.test.ts`**: Evidence strictness mode validation (log_only, warn, hard_fail)
- **`synthesis-styles.test.ts`**: Synthesis style differences (minimal, detailed, crux_focused)
- **`retrieval.test.ts`**: Evidence retrieval behavior and graceful fallback

## Running Tests

### Prerequisites

1. Start the API server:
   ```bash
   pnpm --filter=@trident/api dev
   ```

2. Ensure database is set up:
   ```bash
   export DATABASE_URL="postgresql://trident:trident_dev@localhost:5432/trident"
   pnpm db:migrate
   ```

### Run All Integration Tests

```bash
pnpm --filter=@trident/api test:integration
```

### Run Specific Test File

```bash
pnpm --filter=@trident/api test test/integration/evidence-strictness.test.ts
```

## Test Coverage

### Evidence Strictness Modes

- **log_only**: Validates violations appear in `bundle.eval.evidence_violations` (non-committed)
- **warn**: Validates warnings appear in `bundle.display.what_user_saw.warnings`
- **hard_fail**: Validates HTTP 422 response with stable error shape `{ code: "EVIDENCE_STRICT_FAIL", violations: [...] }`

### Synthesis Styles

- **minimal**: Validates 1-2 cruxes, concise answer (≤60 words)
- **detailed**: Validates 5-8 cruxes, comprehensive answer (≤250 words)
- **crux_focused**: Validates 3+ cruxes, moderate answer (≤120 words)

### Retrieval

- Graceful fallback when retrieval enabled but no API key
- Provenance fields are correct in retrieved evidence
- Retrieval config constraints are applied

### Error Shapes

- Validates stable error shapes match OpenAPI specification
- Ensures version headers are present on all responses

## CI Integration

Integration tests are included in the main test suite. They check API availability and skip gracefully if the server is not running. For CI, ensure the API server is started before running tests.

## Notes

- Tests use stub provider by default (no API keys required)
- Tests validate structure and behavior, not specific content
- Some assertions allow margins for stub mode variance
- Tests gate merges - failures block CI
