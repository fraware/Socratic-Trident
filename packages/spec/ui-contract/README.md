# UI Integration Contract

This directory contains all artifacts needed for frontend developers to implement a client for the Socratic Trident API.

**See also:** [Documentation index](../../../docs/README.md), [Schemas and API contracts](../../../docs/SCHEMA_AND_CONTRACTS.md).

## Contents

- **`openapi.yaml`** - Complete OpenAPI 3.1.0 specification (canonical source)
- **`bundle.schema.json`** - JSON Schema for Bundle (Ajv-compatible)
- **`receipt.schema.json`** - JSON Schema for Receipt (Ajv-compatible)
- **`VERSIONING.md`** - Detailed versioning guidance

## Quick Start

### 1. Generate Client Code

Use the OpenAPI spec to generate client code:

```bash
# Using openapi-generator
openapi-generator generate -i openapi.yaml -g typescript-fetch -o ./generated-client

# Using swagger-codegen
swagger-codegen generate -i openapi.yaml -l typescript-fetch -o ./generated-client
```

### 2. Validate Responses

Use JSON schemas with Ajv for runtime validation:

```typescript
import Ajv from 'ajv';
import bundleSchema from './bundle.schema.json';
import receiptSchema from './receipt.schema.json';

const ajv = new Ajv();
const validateBundle = ajv.compile(bundleSchema);
const validateReceipt = ajv.compile(receiptSchema);

// Validate bundle
if (!validateBundle(response.bundle)) {
  console.error('Bundle validation failed:', validateBundle.errors);
}

// Validate receipt
if (!validateReceipt(response.receipt)) {
  console.error('Receipt validation failed:', validateReceipt.errors);
}
```

### 3. Check Version Headers

Always check version headers to detect breaking changes:

```typescript
const apiVersion = response.headers.get('X-API-Version');
const schemasVersion = response.headers.get('X-Schemas-Version');

if (apiVersion !== '1.0.0') {
  console.warn(`Unexpected API version: ${apiVersion}`);
}

const [bundleVersion, receiptVersion] = schemasVersion.split(',');
if (bundleVersion !== 'rb.v1' || receiptVersion !== 'receipt.v1') {
  console.warn(`Unexpected schema versions: ${schemasVersion}`);
}
```

## Endpoints

See `../UI_INTEGRATION_CONTRACT.md` for complete endpoint documentation.

### Core Endpoints

1. **`POST /v1/sessions`** - Create session
2. **`POST /v1/sessions/{id}/inquiry/questions`** - Generate questions
3. **`POST /v1/sessions/{id}/inquiry/answers`** - Submit answers
4. **`POST /v1/sessions/{id}/debate/run`** - Run debate and get bundle + receipt

## Required Headers

All responses include:

- `X-API-Version` - API version (e.g., `1.0.0`)
- `X-Schemas-Version` - Schema versions (e.g., `rb.v1,receipt.v1`)
- `X-Request-ID` - Unique request identifier

## Error Handling

### 422 Evidence Strict Fail

When `evidence_strictness="hard_fail"` and violations are detected:

```json
{
  "code": "EVIDENCE_STRICT_FAIL",
  "violations": [
    {
      "type": "missing_citation",
      "stance_id": "stance_PROPONENT_45c90c2568",
      "claim_id": "c_f64551fcd6",
      "claim_text": "X has large positive spillovers",
      "message": "Claim lacks supporting evidence citation"
    }
  ],
  "message": "Evidence discipline violations detected"
}
```

## Bundle Structure

The bundle contains these UI-reliant paths:

- `bundle.debate.debate_output.positions[]` - Array of positions (≥2)
- `bundle.debate.debate_output.synthesis.minimal_answer` - Synthesis text
- `bundle.debate.debate_output.synthesis.cruxes[]` - Array of cruxes
- `bundle.evidence_context.pack.provided[]` - Provided evidence
- `bundle.evidence_context.pack.retrieved[]` - Retrieved evidence
- `bundle.display.what_user_saw.warnings[]` - Warnings (when `evidence_strictness=warn`)

See `../UI_INTEGRATION_CONTRACT.md` for complete bundle structure documentation.

## Versioning

See `VERSIONING.md` for detailed versioning guidance.

**Key Points:**

- API version increments on breaking changes (major version)
- Schema versions increment on breaking schema changes
- Non-breaking changes don't require version increment
- Always check version headers to detect breaking changes

## Examples

See `../fixtures/` for example bundles and receipts.

## Support

For questions or issues, see the [project README](../../../README.md), [documentation index](../../../docs/README.md), and [contributing guide](../../../CONTRIBUTING.md).
