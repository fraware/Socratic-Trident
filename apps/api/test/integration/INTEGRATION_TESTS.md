# API Integration Tests

Comprehensive integration tests validating runtime behavior of the Socratic Trident API.

## Test Files

1. **`api-flow.test.ts`**: Full API flow validation
   - Session creation
   - Inquiry questions generation
   - Inquiry answers submission
   - Debate run with various configurations
   - Bundle structure validation

2. **`evidence-strictness.test.ts`**: Evidence strictness mode validation
   - `log_only`: Violations in `bundle.eval.evidence_violations` (non-committed)
   - `warn`: Warnings in `bundle.display.what_user_saw.warnings`
   - `hard_fail`: HTTP 422 with stable error shape

3. **`synthesis-styles.test.ts`**: Synthesis style differences
   - `minimal`: 1-2 cruxes, ≤60 words
   - `detailed`: 5-8 cruxes, ≤250 words
   - `crux_focused`: 3+ cruxes, ≤120 words

4. **`retrieval.test.ts`**: Evidence retrieval behavior
   - Graceful fallback when no API key
   - Provenance field validation
   - Retrieval config application

## Running Tests

### Prerequisites

1. Start API server:
   ```bash
   export DATABASE_URL="postgresql://trident:trident_dev@localhost:5432/trident"
   pnpm --filter=@trident/api dev
   ```

2. In another terminal, run tests:
   ```bash
   pnpm --filter=@trident/api test:integration
   ```

### CI Integration

Tests are included in the main test suite (`pnpm test`). They check API availability and provide clear error messages if the server is not running.

## Test Coverage

### Evidence Strictness Modes

✅ **log_only**: Validates violations appear in non-committed `eval.evidence_violations`  
✅ **warn**: Validates warnings appear in `display.what_user_saw.warnings`  
✅ **hard_fail**: Validates HTTP 422 with stable error shape `{ code: "EVIDENCE_STRICT_FAIL", violations: [...] }`

### Synthesis Styles

✅ **minimal**: Validates structure (fewer cruxes, shorter answer)  
✅ **detailed**: Validates structure (more cruxes, longer answer)  
✅ **crux_focused**: Validates structure (moderate crux count)

### Retrieval

✅ Graceful fallback when retrieval enabled but no API key  
✅ Provenance fields are correct  
✅ Retrieval config constraints are applied

### Error Shapes

✅ Stable error shapes match OpenAPI specification  
✅ Version headers present on all responses  
✅ Error structure is consistent across requests

## Acceptance Criteria

- ✅ Tests run in CI (can use stub provider)
- ✅ Tests gate merges (failures block CI)
- ✅ Error shapes are stable and validated
- ✅ All evidence_strictness modes tested
- ✅ Synthesis style differences validated
- ✅ Retrieval behavior tested

## Notes

- Tests use stub provider by default (no API keys required)
- Some assertions allow margins for stub mode variance
- Tests validate structure and behavior, not specific content
- Tests check API availability and skip gracefully if server not running
