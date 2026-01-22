# Implementation Notes

This document contains notes and summaries from the implementation of various features in the Socratic Trident project.

## Evidence Discipline Implementation (Latest)

### Summary
Implemented enforceable evidence discipline in `packages/debate-engine` and the API.

### Completed Tasks

1. **Extended `debate_config` schema**: Added `evidence_strictness: "log_only" | "warn" | "hard_fail"` with defaults (log_only for stub mode, warn for real models).

2. **Enhanced evidence discipline checker**:
   - Classifies violations: `missing_citation`, `unknown_evidence_id`, `decoy_citation`
   - Detects decoy citations when full `EvidencePack` with provenance is provided
   - Returns structured violations with type, stance_id, claim_id, evidence_id, and message

3. **Enforcement logic in orchestrator**:
   - `log_only`: Returns output, attaches violations to `debate_output.evidence_violations`
   - `warn`: Returns output, attaches violations, adds warnings to `bundle.display.what_user_saw.warnings`
   - `hard_fail`: Returns HTTP 422 with stable error shape `{ code: "EVIDENCE_STRICT_FAIL", violations: [...] }`

4. **Bundle wiring**:
   - Violations attached to `bundle.eval.evidence_violations` (non-committed)
   - Warnings added to `bundle.display.what_user_saw.warnings` in warn mode
   - API handles hard_fail errors with HTTP 422

5. **Unit tests**: Added tests for violation classification (missing citation, unknown evidence ID, decoy citation)

### Notes

- **Integration tests**: Comprehensive integration tests now exist (`apps/api/test/integration/evidence-strictness.test.ts`) that validate all strictness modes with a running API server
- **Evidence pack structure**: The orchestrator prefers `evidence_pack_full` (with provenance) for decoy detection. If only `evidence_pack_refs` is provided, decoy detection is limited
- **Default behavior**: Defaults to `warn` for non-stub execution, ensuring violations are visible without failing by default

All existing conformance tests remain green; no changes to committed leaf set invariants. The implementation is ready for use.

## LLM-Generated Inquiry Questions

### Summary
Replaced stub inquiry questions with LLM-generated contextual questions using schema-constrained outputs.

### Key Components

1. **JSON Schema** (`packages/debate-engine/src/inquiry-generator.ts`):
   - Defines structure for inquiry questions: `q_id`, `question`, `rationale`, `answer_type`, `allowed_values`
   - Requires 3-7 questions
   - Supports multiple answer types: `text`, `choice`, `multi_choice`, `number`, `date`
   - Validates question IDs with pattern `^q_[a-z0-9_]+$`

2. **InquiryGenerator** (`packages/debate-engine/src/inquiry-generator.ts`):
   - `generateInquiryQuestions()`: Main function that uses LLM with schema enforcement
   - Falls back to stub questions when:
     - `USE_REAL_MODELS` is not set or false
     - LLM provider unavailable
     - LLM call fails
     - Generated questions don't meet constraints
   - Uses `createProviderInstance()` from model-providers
   - Leverages Structured Outputs for guaranteed schema compliance (no repair loops)

3. **API Integration** (`apps/api/src/inquiry.ts`):
   - `generateQuestions()`: Wrapper that calls `generateInquiryQuestions()` and converts to API format
   - Maintains backward compatibility with existing question structure
   - Infers category from question ID/text for backward compatibility
   - Updated `/v1/sessions/:id/inquiry/questions` endpoint to:
     - Accept optional `constraints` in request body
     - Use user query from session
     - Generate contextual questions when `USE_REAL_MODELS=true`

4. **Tests** (`packages/debate-engine/test/inquiry-generator.test.ts`):
   - Fallback behavior tests (when LLM unavailable)
   - Schema validation tests (required fields, constraints)
   - Question structure tests (unique IDs, non-empty text)

### Usage

```typescript
// Generate contextual questions
const result = await generateInquiryQuestions({
  query: "Should government fund X as a public good?",
  constraints: {
    min_questions: 3,
    max_questions: 7,
    focus_areas: ["jurisdiction", "time_horizon"]
  }
});

// Result includes questions and fallback_used flag
console.log(result.questions); // Array of InquiryQuestion
console.log(result.fallback_used); // boolean
```

### Benefits

- **Contextual questions**: Questions are specific to the user's query, not generic
- **Schema-valid outputs**: Uses Structured Outputs to guarantee schema compliance (0 repair loops)
- **Graceful fallback**: Always returns valid questions, even if LLM unavailable
- **Backward compatible**: API format remains compatible with existing code
- **Committed to bundle**: Questions are included in `/inquiry/questions` as before

## Synthesis Style Wiring

### Summary
Wired synthesis_style and other ablation toggles into actual prompts and outputs, enabling style-specific synthesis generation and per-style metrics in TSE reports.

### Key Components

1. **Synthesis Style Definition** (`packages/debate-engine/src/types.ts`):
   - Added `synthesis_style?: "minimal" | "detailed" | "crux_focused"` to `DebateInput["debate_config"]`
   - Defaults to `"crux_focused"` if not specified

2. **Prompt Templates** (`packages/prompts/`):
   - `synthesis-minimal.txt`: Concise synthesis focusing on single core crux, <= 60 words answer
   - `synthesis-detailed.txt`: Comprehensive synthesis with 5-8 cruxes, up to 250 words answer
   - `synthesis-crux-focused.txt`: Focuses on most discriminating cruxes, <= 120 words answer (default)
   - Updated `PROMPTS` enum to include all three variants

3. **Synthesis Generation** (`packages/debate-engine/src/orchestrator.ts`):
   - `generateSynthesis()` now selects prompt template based on `synthesis_style`
   - Style-specific prompts produce different verbosity and structure:
     - **minimal**: 1-2 cruxes, brief common ground, concise answer
     - **detailed**: 5-8 cruxes, extensive common ground, comprehensive answer
     - **crux_focused**: 3+ cruxes, focuses on discriminating factors

4. **Bundle Recording** (`apps/api/src/bundle.ts`):
   - `synthesis_style` recorded in `/debate/debate_config`
   - `synthesis_style` visible in `/display/what_user_saw` for UI rendering
   - Other ablation configs (evidence_strictness, min_positions, target_positions) also recorded

5. **TSE Runner Updates** (`packages/eval/tse/tse/runner.py`):
   - Added synthesis_style sweep configs: `trident_synthesis_minimal`, `trident_synthesis_detailed`
   - `_compute_metrics()` extracts synthesis metrics:
     - `synthesis_num_cruxes`: Number of cruxes identified
     - `synthesis_num_common_ground`: Number of common ground items
     - `synthesis_num_next_questions`: Number of recommended questions
     - `synthesis_answer_length`: Word count of minimal_answer
     - `synthesis_style`: Style used (from bundle)
   - `_compute_summary_metrics()` now returns:
     - `by_config`: Metrics aggregated by configuration
     - `by_synthesis_style`: Metrics aggregated by synthesis style (for ablation analysis)
   - `ExperimentReport` includes `summary_by_synthesis_style` field

6. **Schema Updates** (`packages/eval/tse/tse/schema.py`):
   - Added `summary_by_synthesis_style: Optional[Dict[str, Any]]` to `ExperimentReport`
   - Enables per-style metric breakdown in reports

### Usage

```typescript
// Set synthesis style in debate config
const debateInput: DebateInput = {
  // ...
  debate_config: {
    // ...
    synthesis_style: "minimal" // or "detailed" or "crux_focused"
  }
};
```

### TSE Report Structure

```json
{
  "summary_metrics": {
    "by_config": {
      "trident_synthesis_minimal": { ... },
      "trident_synthesis_detailed": { ... },
      "trident_default": { ... }
    }
  },
  "summary_by_synthesis_style": {
    "minimal": {
      "avg_judge_overall_score": 0.85,
      "avg_synthesis_num_cruxes": 1.2,
      "avg_synthesis_answer_length": 45.3,
      "num_examples": 10,
      "num_successful": 10
    },
    "detailed": {
      "avg_judge_overall_score": 0.88,
      "avg_synthesis_num_cruxes": 6.5,
      "avg_synthesis_answer_length": 198.7,
      "num_examples": 10,
      "num_successful": 10
    },
    "crux_focused": {
      "avg_judge_overall_score": 0.87,
      "avg_synthesis_num_cruxes": 3.8,
      "avg_synthesis_answer_length": 112.4,
      "num_examples": 30,
      "num_successful": 30
    }
  }
}
```

### Acceptance Criteria Met

✅ Changing synthesis_style materially changes synthesis output structure/verbosity  
✅ TSE report breaks out metrics by synthesis_style  
✅ Style recorded in `/debate/debate_config`  
✅ Style visible in `/display/what_user_saw`

## SearchRetriever Implementation

### Summary
Implemented SearchRetriever in packages/evidence-pack with provider-backed search, caching, and rate limiting.

### Key Components

1. **Search Adapter Interface** (`packages/evidence-pack/src/search-adapter.ts`):
   - `SearchAdapter`: Abstract interface for search providers
   - `search(query, k, recency_days?)`: Returns `SearchResult[]` with URL, title, snippet, metadata
   - `SearchResult`: Includes `provider_meta` with provider name, request_id, confidence

2. **Tavily Search Adapter** (`packages/evidence-pack/src/retrievers/tavily.ts`):
   - Implements `SearchAdapter` using Tavily Search API
   - Configured via `TAVILY_API_KEY` environment variable
   - Rate limiting: configurable delay between requests (default 1000ms)
   - Supports advanced search depth for better results
   - Filters by recency_days if provided

3. **SearchRetriever** (`packages/evidence-pack/src/retrievers/search.ts`):
   - Implements `Retriever` interface
   - Uses `SearchAdapter` (defaults to `TavilySearchAdapter`)
   - **Caching**: In-memory cache with 5-minute TTL
   - **Rate limiting**: Enforced at adapter level
   - **Deterministic ordering**: Results sorted by `evidence_id` for stable ordering
   - **Filtering**: Supports `domain_allowlist` and `min_confidence` constraints
   - Converts `SearchResult[]` to `EvidenceRef[]` with full provenance

4. **Provenance Enhancement** (`packages/evidence-pack/src/types.ts`):
   - Added `provider` field to provenance (e.g., "tavily")
   - Added `request_id` field for tracking provider requests
   - All retrieval metadata preserved: `retrieved_by`, `retrieval_timestamp`, `confidence`

5. **Integration** (`packages/evidence-pack/src/build.ts`):
   - Already integrated: `buildEvidencePack` uses `SearchRetriever` when `max_retrieved > 0`
   - `retrieved[]` array populated with search results
   - `provided[]` still supported as before

6. **Tests** (`packages/evidence-pack/test/search-retriever.test.ts`):
   - Empty retrieval tests
   - Retrieval enabled tests (conversion, constraints, filtering)
   - Provenance tests (provider, request_id, timestamp, confidence)
   - Deterministic ordering tests
   - Caching tests

### Usage

```typescript
// Use default Tavily adapter (requires TAVILY_API_KEY env var)
const retriever = new SearchRetriever();

// Or use custom adapter
const customAdapter = new TavilySearchAdapter({ apiKey: "..." });
const retriever = new SearchRetriever(customAdapter);

// Retrieve evidence
const results = await retriever.retrieve("Should government fund X?", {
  max_retrieved: 10,
  domain_allowlist: ["example.com", "gov.uk"],
  min_confidence: 0.7,
  recency_days: 30
});
```

### Features

- **Provider abstraction**: Easy to swap search providers (Tavily, SerpAPI, etc.)
- **Rate limiting**: Prevents API cost explosions
- **Caching**: Reduces redundant API calls (5-minute TTL)
- **Deterministic ordering**: Same input → stable ordering (sorted by evidence_id)
- **Full provenance**: Provider name, request_id, timestamp, confidence preserved
- **Content-addressed IDs**: Evidence IDs based on snippet hash for deduplication
- **Filtering**: Domain allowlist and confidence threshold support

### Environment Variables

- `TAVILY_API_KEY`: Tavily API key (required for Tavily adapter)
- `TAVILY_RATE_LIMIT_MS`: Rate limit delay in milliseconds (default: 1000)

### Acceptance Criteria Met

✅ When enabled, evidence packs include retrieved items deterministically  
✅ Debate engine can cite retrieved evidence IDs  
✅ Tests cover: empty retrieval, retrieval enabled, provenance present

## Truth-Seeking Evaluation (TSE) Harness

### Summary
Implemented a Python-based evaluation harness for running baseline and Trident configurations, computing metrics, and generating reports.

### Key Components

1. **Schema definitions** (`packages/eval/tse/tse/schema.py`):
   - `TSEExample`: Dataset format with provided evidence, withheld counter-evidence, decoy evidence, and expected update contract
   - `AblationConfig`: Configuration for ablation experiments (num_stances, evidence_strictness, inquiry_gate, synthesis_style)
   - `ExperimentConfig`: Baseline and Trident configurations
   - `RunResult`: Results from running a single example
   - `ExperimentReport` and `Leaderboard`: Output artifacts

2. **Runner** (`packages/eval/tse/tse/runner.py`):
   - `TSERunner`: Core class for running experiments
   - `run_example`: Runs a single example through the API
   - `_compute_metrics`: Extracts metrics from bundles (judge scores, decoy citation rates, etc.)
   - `_compute_paired_deltas`: Computes deltas between baseline and Trident configs
   - `generate_leaderboard`: Creates leaderboard from results

3. **API Integration**:
   - Creates sessions with user queries
   - Handles inquiry gate logic based on ablation config
   - Sends evidence_pack and ablation configs to `/v1/sessions/:id/debate/run`
   - Extracts bundles and receipts for verification

### Usage

```bash
pnpm eval  # Runs evaluation on example dataset
```

Produces `report.json` and `leaderboard.json` artifacts.

## Model Provider Abstraction

### Summary
Created a provider abstraction layer to support multiple LLM providers (OpenAI, Anthropic) with structured outputs.

### Key Components

1. **Provider Interface** (`packages/model-providers/src/types.ts`):
   - `ModelProvider`: Interface with `generateJSON()` and `generateText()` methods
   - `ModelRunLock`: Metadata object recording provider, model, temperature, schema mode, timestamp
   - `ProviderResponse`: Includes `repairs` count (0 for structured outputs)

2. **Implementations**:
   - `OpenAIProvider`: Uses OpenAI Responses API with `response_format` for structured outputs
   - `AnthropicMessagesProvider`: Uses Anthropic Messages API with `tools` and `tool_choice` for structured outputs
   - `StubProvider`: Mock provider for testing

3. **Integration**:
   - `createProviderInstance()`: Factory function to create provider instances
   - Per-stance provider assignment via `stance_provider_map` in debate_config
   - `MODEL_RUN_LOCK` embedded in bundle at `/debate/debate_config/model_run_lock`

### Benefits

- Reduces repair loops by leveraging native structured outputs
- Supports multi-provider configurations (e.g., OpenAI for proponent, Anthropic for devil's advocate)
- Provides auditability through `MODEL_RUN_LOCK` metadata

## Leaf Ordering Fix

### Summary
Fixed leaf ordering to use an explicit, frozen order instead of lexicographic sorting.

### Changes

1. **`packages/spec/invariants.ts`**:
   - Renamed `COMMITTED_LEAF_PATHS` to `COMMITTED_LEAF_PATHS_ORDERED`
   - Defined explicit immutable order matching conformance vector 0001
   - Kept `COMMITTED_LEAF_PATHS` as deprecated alias

2. **`packages/canonical/src/merkle.ts`**:
   - Removed dynamic sorting
   - Uses `COMMITTED_LEAF_PATHS_ORDERED` for leaf order

3. **`packages/verifier/src/bundle.ts`**:
   - Updated to use `COMMITTED_LEAF_PATHS_ORDERED`
   - Removed dynamic sorting logic

4. **Tests**:
   - Added `packages/canonical/test/leaf-order.test.ts` to explicitly guard leaf order
   - Verifies order matches conformance vector 0001

### Rationale

Conformance vectors implicitly define the exact bundle leaf ordering. Using explicit order ensures consistency and prevents regressions.

## Debate Engine Implementation

### Summary
Implemented the core debate engine pipeline with evidence discipline, schema validation, and repair loops.

### Key Features

1. **Pipeline**:
   - Generate positions for each persona/stance
   - Check evidence discipline
   - Generate synthesis
   - Build argument graph and scorecard

2. **Evidence Discipline**:
   - Enforces that medium/high factual/causal claims cite evidence or include uncertainty_note
   - Forbids unknown evidence IDs
   - Detects decoy citations (when provenance available)

3. **Schema Validation**:
   - Uses `ajv` for JSON schema validation
   - Repair loop for invalid outputs (max 2 retries)
   - Moving towards Structured Outputs to reduce repair loops

4. **Ablation Support**:
   - `num_stances`: Controls number of positions
   - `evidence_strictness`: Controls evidence discipline enforcement
   - `inquiry_gate`: Controls whether inquiry is required
   - `synthesis_style`: Controls synthesis variant

## Transparency Log (Ledger) Implementation

### Summary
Implemented a file-backed transparency log service for committing bundles.

### Features

1. **Endpoints**:
   - `POST /v1/append`: Append commitment record, returns STH and inclusion proof
   - `GET /v1/sth`: Get latest Signed Tree Head
   - `GET /v1/record/:commit_id`: Get commitment record
   - `GET /v1/consistency`: Get consistency proof for power-of-two cases

2. **Storage**:
   - Append-only log file: `apps/ledger/data/log.jsonl`
   - Recomputes Merkle tree on each append (v0 - performance can wait)

3. **Signatures**:
   - Ed25519 signatures for STH
   - Dev keys allowed in local mode

## API Orchestrator Implementation

### Summary
Implemented the API orchestrator that coordinates sessions, inquiry, debate, and ledger submission.

### Features

1. **Endpoints**:
   - `POST /v1/sessions`: Create session
   - `POST /v1/sessions/:id/inquiry/questions`: Generate inquiry questions
   - `POST /v1/sessions/:id/inquiry/answers`: Submit inquiry answers
   - `POST /v1/sessions/:id/debate/run`: Run debate and return bundle+receipt

2. **Bundle Assembly**:
   - Assembles ResponseBundle rb.v1 object
   - Computes bundle commitment (Merkle root, bundle hash)
   - Submits to ledger
   - Returns bundle and receipt

3. **Verification**:
   - All artifacts are verifiable by `st-verify receipt`
   - Bundle commitment matches recomputed values

## Conformance Testing

### Summary
Strengthened conformance tests with negative cases and CI integration.

### Features

1. **Positive Tests**:
   - Verify all conformance vectors pass
   - Check bundle recomputation matches vectors
   - Verify receipts and inclusion proofs

2. **Negative Tests**:
   - Mutate bundles/receipts in-memory
   - Verify verifier correctly identifies invalid artifacts
   - Check specific error messages

3. **CI Integration**:
   - Tests run on PRs and main branch
   - Blocks merges on conformance regressions

## Canonical Library Implementation

### Summary
Implemented the canonical library for JCS canonicalization, Merkle trees, and hashing.

### Features

1. **JCS Canonicalization**:
   - RFC8785_JCS subset: sorted keys, no whitespace, UTF-8, NFC normalization, NUL rejection
   - Uses `canonicalize` npm package

2. **Merkle Trees**:
   - Bundle Merkle: `leaf_hash(path, value)`, `bundle_node(left, right)`, duplicate-last rule
   - Ledger Merkle: `logleaf_hash(record)`, `lognode(left, right)`, duplicate-last rule
   - Audit path creation and verification

3. **Hashing**:
   - SHA-256 for all hashes
   - Bundle hash: `SHA256("bundle:rb.v1\0" + merkle_root)`
   - Leaf hash: `SHA256("leaf:" + path + "\0" + JCS(value))`

## Verifier Library and CLI

### Summary
Implemented verifier library and CLI tool (`st-verify`) for verifying bundles, receipts, and revision chains.

### Features

1. **Library API**:
   - `verifyReceipt(bundle, receipt)`: Verify bundle commitment and receipt
   - `verifyDisclosedLeaves(disclosedLeavesJson)`: Verify selective disclosure
   - `verifyRevisionChain(parentBundle, childBundle)`: Verify revision chains

2. **CLI Commands**:
   - `st-verify receipt --bundle <bundle.json> --receipt <receipt.json>`
   - `st-verify disclosed --file <disclosed_leaves.json>`
   - `st-verify revision --parent <parent.json> --child <child.json>`

3. **Verification Requirements**:
   - Bundle recomputation (Merkle root, bundle hash)
   - Publisher signature verification (Ed25519)
   - STH signature verification (Ed25519)
   - Ledger inclusion proof verification
   - Consistency proof verification (power-of-two cases)
   - Selective disclosure audit path verification
   - Revision chain verification (RFC6902 patches)

## Monorepo Setup

### Summary
Established production-quality monorepo skeleton with strict tooling.

### Structure

- **Apps**:
  - `apps/api`: Fastify API orchestrator
  - `apps/ledger`: Fastify transparency log service
  - `apps/web`: Next.js frontend (minimal shell)

- **Packages**:
  - `packages/canonical`: JCS, Merkle, hashing library
  - `packages/verifier`: Verification library + CLI
  - `packages/spec`: Markdown specs + TypeScript invariants
  - `packages/schemas`: JSON schemas (Draft 2020-12)
  - `packages/debate-engine`: Debate pipeline
  - `packages/model-providers`: LLM provider abstraction
  - `packages/evidence-pack`: Evidence pack building
  - `packages/judge`: Scoring system for debate outputs
  - `packages/prompts`: Prompt templates
  - `packages/eval/tse`: Truth-Seeking Evaluation harness

### Tooling

- **pnpm workspaces**: Package management
- **Turborepo**: Build orchestration
- **Vitest**: Test runner
- **ESLint + Prettier**: Code quality
- **TypeScript**: Type safety
- **GitHub Actions**: CI/CD

### Scripts

- `pnpm install`: Install dependencies
- `pnpm lint`: Lint all packages
- `pnpm test`: Run all tests
- `pnpm build`: Build all packages
- `pnpm dev`: Run dev servers in parallel
- `pnpm eval`: Run TSE harness
- `pnpm db:generate`: Generate Prisma client
- `pnpm db:migrate`: Run database migrations
- `pnpm db:migrate:deploy`: Deploy migrations (production)
- `pnpm db:seed`: Seed database with sample data

## Vite UI Integration & CORS Hardening

### Summary
Hardened CORS configuration to support separate Vite UI deployment, ensuring proper cross-origin requests, exposed headers, and production security.

### Completed Tasks

1. **CORS Configuration Updates** (`apps/api/src/config.ts`, `apps/ledger/src/config.ts`):
   - Added `http://localhost:5173` (Vite default port) to dev origins
   - Production requires explicit `ALLOWED_ORIGINS` (fails closed)
   - Both API and Ledger use consistent CORS logic

2. **Exposed Headers** (`apps/api/src/server.ts`, `apps/ledger/src/server.ts`):
   - API exposes: `X-Request-ID`, `X-API-Version`, `X-Schemas-Version`, `X-RateLimit-*`
   - Ledger exposes: `X-Request-ID`
   - Headers accessible to browser via `response.headers.get()`

3. **OPTIONS Preflight Support**:
   - Fastify CORS plugin automatically handles OPTIONS requests
   - Methods: `GET`, `POST`, `PUT`, `DELETE`, `OPTIONS`
   - Allowed headers include `Authorization`, `Content-Type`, version headers

4. **Port Standardization**:
   - Canonical ports: API `4000`, Ledger `4001`
   - Updated all documentation, Docker Compose, and test defaults
   - Fixed drift: Changed TSE runner default from `4100` to `4001`

5. **Documentation**:
   - Added "Pilot Architecture" section to README.md
   - Created `env.pilot.example` with production configuration template
   - Updated CORS documentation with Vite-specific instructions

### Acceptance Criteria Met

✅ From browser on http://localhost:5173, UI can call API without CORS errors  
✅ Version headers are visible to the browser  
✅ Production mode fails closed without ALLOWED_ORIGINS  
✅ Documentation reflects the real architecture (separate Vite UI)

## End-to-End Smoke Test

### Summary
Created a deterministic smoke test script that proves the entire system works end-to-end without manual steps.

### Completed Tasks

1. **Smoke Test Script** (`scripts/smoke-e2e.sh`):
   - Starts PostgreSQL (via docker-compose or checks if running)
   - Starts Ledger and API services in background
   - Waits for services to be ready with health checks
   - Calls API endpoints in sequence:
     - `POST /v1/sessions` - Creates session
     - `POST /v1/sessions/:id/inquiry/questions` - Generates questions
     - `POST /v1/sessions/:id/inquiry/answers` - Submits answers
     - `POST /v1/sessions/:id/debate/run` - Runs debate
   - Extracts bundle and receipt from response
   - Runs `st-verify receipt` to verify receipt
   - Saves all artifacts to output directory

2. **Error Handling**:
   - Clear error messages for:
     - Database not reachable
     - Ledger not reachable
     - API returns non-200 or invalid shapes
     - Verification failures
   - Proper cleanup on exit (kills background processes)

3. **Documentation**:
   - Added "End-to-End Smoke Test" section to README.md
   - Added `pnpm smoke-e2e` script to root package.json
   - Documented prerequisites and usage

### Acceptance Criteria Met

✅ One command proves the system produces verifiable receipts end-to-end  
✅ Script fails with clear messages if DB/ledger/API are not reachable  
✅ Script validates API responses and verifies receipt  
✅ Documented in README with usage instructions

## UI Integration Contract

### Summary
Created a stable integration surface for frontend developers with complete API documentation, JSON schemas, and versioning guidance.

### Completed Tasks

1. **UI Integration Contract Document** (`packages/spec/UI_INTEGRATION_CONTRACT.md`):
   - Lists all endpoints with request/response shapes
   - Documents required headers (`X-API-Version`, `X-Schemas-Version`, `X-Request-ID`)
   - Documents error shapes (422 `EVIDENCE_STRICT_FAIL`)
   - Lists UI-reliant bundle paths
   - Includes authentication, CORS, and rate limiting documentation

2. **UI Contract Directory** (`packages/spec/ui-contract/`):
   - `openapi.yaml` - Canonical OpenAPI 3.1.0 specification
   - `bundle.schema.json` - JSON Schema for Bundle (Ajv-compatible)
   - `receipt.schema.json` - JSON Schema for Receipt (Ajv-compatible)
   - `VERSIONING.md` - Detailed versioning guidance
   - `README.md` - Quick start guide for frontend developers

3. **Versioning Guidance** (`packages/spec/ui-contract/VERSIONING.md`):
   - Defines breaking vs non-breaking changes
   - Documents API version increment rules
   - Documents schema version increment rules
   - Provides examples and migration guidance
   - Includes best practices for versioning

### Acceptance Criteria Met

✅ Frontend engineer can implement client from scratch using artifacts in `packages/spec/ui-contract/`  
✅ Endpoints and request/response shapes documented  
✅ Required headers documented  
✅ Error shapes documented (422 `EVIDENCE_STRICT_FAIL`)  
✅ JSON schemas provided for Ajv validation  
✅ Versioning guidance provided

## API Contract Formalization

### Summary
Formalized API contract with OpenAPI specification, version headers, and contract tests to prevent API/UI drift.

### Completed Tasks

1. **OpenAPI Specification** (`packages/spec/openapi.yaml`):
   - Complete OpenAPI 3.1.0 specification for all API endpoints
   - Request/response schemas for all endpoints
   - Error shapes documented (including `EVIDENCE_STRICT_FAIL` 422 response)
   - Version information in API info section

2. **Version Headers**:
   - `X-API-Version: 1.0.0` on all API responses
   - `X-Schemas-Version: rb.v1,receipt.v1` on all API responses
   - Version metadata in `bundle.meta` (api_version, schemas_version)

3. **Contract Tests** (`packages/spec/test/contract.spec.ts`):
   - Validates API responses against JSON schemas
   - Ensures required bundle paths exist for UI (`positions[]`, `synthesis`, `evidence_context.pack`, `warnings`, `revision`)
   - Fails CI if required paths are missing or renamed
   - Tests version headers

4. **CI Integration**:
   - Contract tests run in CI and gate merges
   - OpenAPI spec serves as source of truth for frontend engineers

### Acceptance Criteria Met

✅ `pnpm test` includes contract tests and they gate merges  
✅ OpenAPI is complete enough for a frontend engineer to implement client from scratch  
✅ Bundle + receipt schema are versioned and explicitly documented

## User-Configurable Settings & Reproducibility

### Summary
Added user-configurable `debate_config` and `retrieval_config` parameters with stable defaults and explicit recording of user-requested settings for reproducibility.

### Completed Tasks

1. **Extended API Request Body** (`POST /v1/sessions/:id/debate/run`):
   - New `debate_config` object with:
     - `evidence_strictness`: "log_only" | "warn" | "hard_fail"
     - `synthesis_style`: "minimal" | "detailed" | "crux_focused"
     - `min_positions`, `target_positions`
     - `stance_provider_map`
   - New `retrieval_config` object with:
     - `max_retrieved`, `domain_allowlist`, `min_confidence`, `recency_days`
   - Backward compatibility: `ablation` config still supported (deprecated)

2. **Stable Defaults**:
   - Defaults remain stable if fields omitted
   - Evidence strictness: `log_only` for stub mode, `warn` for real models
   - Synthesis style: `crux_focused` (default)

3. **Reproducibility Recording**:
   - Effective config recorded in `bundle.debate.debate_config`
   - User-requested settings mirrored in `bundle.display.what_user_saw.settings`
   - Enables reproducible runs with same inputs/settings

4. **OpenAPI Updates**:
   - Updated OpenAPI spec with new request body structure
   - Marked `ablation` as deprecated
   - Documented default values

### Acceptance Criteria Met

✅ Same inputs/settings produce stable outputs (within model nondeterminism constraints)  
✅ UI can pass settings without breaking existing clients  
✅ TSE harness can set these options via API call reliably

## Persistent Sessions with Postgres

### Summary
Replaced in-memory session storage with PostgreSQL-backed persistence using Prisma ORM, supporting 100+ user pilots.

### Completed Tasks

1. **Database Package** (`packages/db`):
   - Prisma schema with `Session`, `Artifact`, `Revision` models
   - Prisma client singleton pattern
   - Migration system with SQL migrations
   - Seed script for development

2. **Database Schema**:
   - `sessions`: id, query (JSONB), inquiry_questions (JSONB), inquiry_answers (JSONB), status, created_at
   - `artifacts`: session_id, latest_bundle (JSONB), latest_receipt (JSONB), latest_bundle_hash, created_at, updated_at
   - `revisions`: session_id, parent_bundle_hash, child_bundle_hash, json_patch (JSONB), created_at

3. **API Integration** (`apps/api/src/server.ts`):
   - Switched from in-memory `sessions.ts` to database-backed `@trident/db/src/sessions.js`
   - All session operations now async (createSession, getSession, updateSession)
   - Database connection verified on startup
   - Graceful shutdown with Prisma disconnect

4. **Docker Compose** (`docker-compose.yml`):
   - PostgreSQL service with health checks
   - API service runs migrations on startup
   - All services configured with environment variables
   - Web service included (optional)

5. **Documentation** (`DATABASE_SETUP.md`):
   - Complete setup guide for Docker Compose and local Postgres
   - Migration commands and troubleshooting

### Acceptance Criteria Met

✅ Restarting API does not lose sessions  
✅ UI refresh still works for the same session_id  
✅ `pnpm dev` works with compose, or with local Postgres URL

## Configurable Base URLs & CORS

### Summary
Added environment variables for API/Ledger base URLs and configured CORS to support local and hosted deployments.

### Completed Tasks

1. **Environment Variables**:
   - `TRIDENT_API_BASE_URL` - API base URL (default: http://localhost:4000)
   - `TRIDENT_LEDGER_BASE_URL` - Ledger base URL (default: http://localhost:4001)
   - `ALLOWED_ORIGINS` - CORS allowed origins (comma-separated)
   - `NEXT_PUBLIC_TRIDENT_API_BASE_URL` - Client-side API URL
   - `NEXT_PUBLIC_TRIDENT_LEDGER_BASE_URL` - Client-side Ledger URL

2. **API Configuration** (`apps/api/src/config.ts`):
   - `getApiBaseUrl()`, `getLedgerBaseUrl()`, `getAllowedOrigins()`
   - CORS origin logic: auto-allows localhost in dev, requires explicit config in prod
   - Environment variable validation (prevents dev keys in production)

3. **Ledger Configuration** (`apps/ledger/src/config.ts`):
   - CORS configuration matching API patterns
   - Uses `getAllowedOrigins()` for consistency

4. **Next.js Configuration** (`apps/web/next.config.mjs`):
   - Exposes `NEXT_PUBLIC_*` environment variables to client bundle
   - Client-side config helpers (`apps/web/src/config.ts`)

5. **Docker Compose Updates**:
   - Default URLs updated for internal Docker networking
   - Web service uses `http://api:4000` and `http://ledger:4001` by default

6. **Documentation** (`ENV_EXAMPLE.md`, `README_ENV.md`):
   - Complete environment variable documentation
   - Examples for local development and production

### Acceptance Criteria Met

✅ `apps/web` can call `apps/api` without browser CORS errors  
✅ Environment configuration supports local and hosted deployments cleanly

## API Integration Tests

### Summary
Created comprehensive API integration tests validating runtime behavior including evidence strictness modes, synthesis styles, and retrieval behavior.

### Completed Tasks

1. **Test Suite** (`apps/api/test/integration/`):
   - `api-flow.test.ts`: Full API flow (session → inquiry → debate)
   - `evidence-strictness.test.ts`: Evidence strictness mode validation
   - `synthesis-styles.test.ts`: Synthesis style differences
   - `retrieval.test.ts`: Evidence retrieval behavior

2. **Test Coverage**:
   - Evidence strictness: log_only (violations in eval), warn (warnings in display), hard_fail (422 error)
   - Synthesis styles: minimal vs detailed vs crux_focused (structure/length differences)
   - Retrieval: Graceful fallback when no API key, provenance validation
   - Error shapes: Stable error shapes matching OpenAPI spec
   - Bundle structure: Required paths for UI validation

3. **Test Infrastructure**:
   - Vitest configuration with 30-second timeout
   - Test helpers for API requests and session creation
   - API availability checks with clear error messages
   - Works with stub provider (no API keys required)

4. **CI Integration**:
   - Tests included in `pnpm test`
   - Gate merges (failures block CI)
   - Tests check API availability and skip gracefully if server not running

### Acceptance Criteria Met

✅ Tests run in CI (can use stub provider) and gate merges  
✅ Error shapes are stable and validated  
✅ All evidence_strictness modes tested  
✅ Synthesis style differences validated  
✅ Retrieval behavior tested

## Pilot Safety Features

### Summary
Added operational safety features for pilot deployment: structured logging with request IDs, metrics endpoint, rate limiting, and Bearer token authentication.

### Completed Tasks

1. **Structured Logging** (`apps/api/src/logging.ts`, `apps/ledger/src/logging.ts`):
   - Unique request ID per request (`X-Request-ID` header)
   - Structured JSON logs with request metadata
   - Request start/end logging with duration tracking
   - Request IDs propagate across API and Ledger services

2. **Metrics Endpoint** (`apps/api/src/metrics.ts`):
   - `GET /metrics` endpoint (Prometheus format or JSON)
   - Metrics: debate_run_count, debate_fail_422_count, provider_error_count, avg_latency_ms, p50/p95/p99 latencies
   - Automatic tracking in debate/run endpoint
   - Latency recorded for all requests

3. **Rate Limiting** (`apps/api/src/rate-limit.ts`):
   - Per-IP rate limiting with configurable limits
   - Rate limit headers (`X-RateLimit-*`)
   - 429 response with retry-after
   - Configurable via environment variables (enabled by default, can disable in dev)

4. **Pilot Authentication** (`apps/api/src/auth.ts`):
   - Bearer token authentication
   - Environment variable token list
   - Database token support (future-ready)
   - Disabled by default (dev-friendly)
   - Exempts `/health` and `/metrics` endpoints

5. **Server Integration**:
   - All middleware integrated into API server
   - Request ID hooks added to API and Ledger
   - Metrics tracking in debate endpoint
   - Error tracking (422 failures, provider errors)

6. **Documentation** (`apps/api/PILOT_SAFETY.md`):
   - Complete documentation of all safety features
   - Usage examples and configuration guide

### Acceptance Criteria Met

✅ Pilot environment can limit abuse and measure behavior  
✅ No breaking change in dev workflow (all features disabled by default or dev-friendly defaults)

## UI Integration

### Summary
Integrated the Vite + React UI application (`apps/ui`) from Lovable engineering team into the monorepo, ensuring seamless integration with the backend API and Ledger services.

### Completed Tasks

1. **Monorepo Integration**:
   - Added `@trident/ui` package to monorepo structure
   - Configured pnpm workspace dependencies
   - Added Turbo pipeline entries for `build` and `test:e2e` tasks
   - Integrated with CI/CD workflow

2. **Environment Variable Unification**:
   - Standardized on `VITE_TRIDENT_*` naming convention
   - Set canonical ports: API `4000`, Ledger `4001` (not `4100`)
   - Updated UI config defaults to match backend expectations
   - Schema version alignment: `rb.v1` (not `rb.v2`)

3. **Contract Management**:
   - Kept local contracts in `apps/ui/src/contracts/` for v0 (Option A)
   - Documented migration path to Option B (import from `packages/spec/ui-contract`)
   - Added contract validation in UI using AJV
   - Contract mismatch panel displays validation errors

4. **Verifier Integration**:
   - Added `@trident/verifier` as workspace dependency
   - Implemented conditional verifier usage:
     - Production: Full verifier with `VITE_ENABLE_FULL_VERIFIER=true`
     - Development: Verifier shim for browser compatibility
   - Verifier shim provides browser-compatible fallback

5. **E2E Testing Setup**:
   - Configured Playwright with proper webServer setup
   - Mock mode (default): Uses MSW for deterministic testing
   - Real API mode: Tests against live backend
   - Windows compatibility: Fixed command execution for Playwright webServer
   - Test coverage: critical flows, accessibility, error handling, verification

6. **MSW Integration**:
   - Mock Service Worker for offline development
   - Deterministic responses matching API contract
   - Schema-valid mock data
   - Automatic activation in test environments

7. **Accessibility Features**:
   - WCAG 2.1 AA compliance
   - Keyboard navigation and focus management
   - Screen reader support with ARIA live regions
   - Focus trapping in modals
   - Skip links for keyboard users

8. **CI Integration**:
   - Added UI build and E2E test steps to GitHub Actions
   - E2E tests run in mock mode for CI determinism
   - Contract tests validate API/UI compatibility

### Key Files

- `apps/ui/src/lib/config.ts`: Centralized configuration with version compatibility checking
- `apps/ui/src/lib/verifier.ts`: Verifier integration with shim fallback
- `apps/ui/src/lib/validation.ts`: Contract validation using AJV
- `apps/ui/playwright.config.ts`: E2E test configuration with webServer setup
- `apps/ui/src/mocks/index.ts`: MSW setup and handlers

### Acceptance Criteria Met

✅ UI integrates seamlessly with monorepo build system  
✅ Environment variables match backend canonical ports  
✅ E2E tests run successfully in both mock and real API modes  
✅ Contract validation prevents API/UI drift  
✅ Verifier integration works in production with shim fallback for development

## Example API Response

### Summary
The `POST /v1/sessions/:id/debate/run` endpoint returns a response containing both `bundle` and `receipt` objects. This section documents the structure of a real API response (with sensitive cryptographic fields redacted).

### Response Structure

**Endpoint:** `POST /v1/sessions/:id/debate/run`

**Response (200):**
```json
{
  "bundle": {
    "bundle_id": "rb_00000001",
    "bundle_version": "rb.v1",
    "meta": {
      "api_version": "1.0.0",
      "schemas_version": "rb.v1,receipt.v1"
    },
    "commitment": {
      "bundle_hash": "sha256:e3adf23d60dbe535a03a4390e562c04338cf2231948c4a99dc07471b0699c9af",
      "merkle_root": "sha256:5e0e161a2ce89b21ce89b7276a4f37cf4aa48741a1866c3cf42d3d03ac5b33c0"
    },
    "debate": {
      "debate_output": {
        "positions": [
          {
            "stance_id": "stance_PROPONENT_45c90c2568",
            "stance": "PROPONENT",
            "thesis": "Public funding can correct underinvestment when benefits are diffuse and non-excludable."
          },
          {
            "stance_id": "stance_DEVILS_ADVOCATE_e65c8a620b",
            "stance": "DEVILS_ADVOCATE",
            "thesis": "Public funding risks misallocation and capture; private provision plus targeted regulation may dominate."
          }
        ],
        "synthesis": {
          "minimal_answer": "Public funding can be justified if X's spillovers are large and persistently underprovided; otherwise, targeted regulation and narrower support may be preferable.",
          "cruxes": [
            {
              "crux_id": "sx_4a9cd3d032",
              "text": "Empirical magnitude of spillovers and social returns to X."
            }
          ]
        }
      },
      "debate_config": {
        "evidence_strictness": "warn",
        "synthesis_style": "crux_focused",
        "min_positions": 2,
        "target_positions": 2
      }
    },
    "evidence_context": {
      "pack": {
        "provided": [],
        "retrieved": [],
        "decoy": []
      }
    },
    "revision": {
      "parent_bundle_hash": null,
      "revision_reason": "user_followup",
      "what_changed": [],
      "json_patch_rfc6902": []
    },
    "display": {
      "what_user_saw": {
        "settings": {
          "evidence_strictness": "warn",
          "synthesis_style": "crux_focused"
        },
        "warnings": []
      }
    }
  },
  "receipt": {
    "receipt_version": "receipt.v1",
    "bundle_hash": "sha256:e3adf23d60dbe535a03a4390e562c04338cf2231948c4a99dc07471b0699c9af",
    "commit_id": "cmt_00000001",
    "commitment_record": {
      "bundle_hash": "sha256:e3adf23d60dbe535a03a4390e562c04338cf2231948c4a99dc07471b0699c9af",
      "commit_id": "cmt_00000001",
      "publisher": {
        "publisher_id": "socratic-trident-demo",
        "pubkey_ed25519": "[REDACTED]",
        "sig_ed25519": "[REDACTED]"
      },
      "submitted_at": "2026-01-15T00:00:02Z"
    },
    "inclusion_proof": {
      "audit_path": ["sha256:279afc7c55cf55554ae765adff693a199d296fe07a4c4ae8850c37a880757be3"],
      "leaf_hash": "sha256:ec00b9a4d329bf0104304bd81c72d1584457a909b6f1c7a60dcfad0b8fd2b901",
      "leaf_index": 0,
      "tree_size": 2
    },
    "merkle_root": "sha256:5e0e161a2ce89b21ce89b7276a4f37cf4aa48741a1866c3cf42d3d03ac5b33c0",
    "sth": {
      "pubkey_ed25519": "[REDACTED]",
      "root_hash": "sha256:ed8ea0a548fccdd3968556db3b8e2455500fcf7e7c49256add2cc6665f0efa6c",
      "signature": "[REDACTED]",
      "timestamp": "2026-01-15T00:00:05Z",
      "tree_size": 2
    }
  }
}
```

**Response Headers:**
```
X-API-Version: 1.0.0
X-Schemas-Version: rb.v1,receipt.v1
X-Request-ID: a1b2c3d4e5f6g7h8
```

### Notes

- **Cryptographic fields redacted**: Ed25519 public keys, signatures, and other sensitive cryptographic material are shown as `[REDACTED]` in this example
- **Bundle structure**: The bundle includes debate output (positions, synthesis), evidence context, revision information, and display metadata
- **Receipt structure**: The receipt includes bundle hash, commitment record (signed by publisher), inclusion proof (Merkle proof), and STH (Signed Tree Head from ledger)
- **Verification**: The receipt can be independently verified using `st-verify receipt --bundle bundle.json --receipt receipt.json`
- **Version headers**: API and schema versions are exposed in response headers for client compatibility checking
