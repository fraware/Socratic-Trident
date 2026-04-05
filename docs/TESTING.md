# Testing Guide

Canonical testing references for local development, CI, and release gating.

**See also:** [Documentation index](README.md), [RUNBOOK.md](RUNBOOK.md), [LOCAL_DEVELOPMENT.md](LOCAL_DEVELOPMENT.md).

## Recommended Order

```bash
# 1) Static checks
pnpm lint
pnpm typecheck

# 2) Unit + integration + contract + conformance
pnpm test

# 3) UI deterministic E2E (CI-safe)
pnpm test:e2e:mock

# 4) Full local smoke (API + ledger + verifier)
pnpm smoke-e2e
```

## Fast Local Sanity

```powershell
# Windows local wiring check (db + api health + one session)
pnpm verify:local
```

## Test Matrix

### Unit and package integration

```bash
pnpm test
pnpm --filter @trident/api test
pnpm --filter @trident/ledger test
pnpm --filter @trident/ui test
```

### Capability 2 targeted checks

```bash
# Judge deterministic diagnostics
pnpm --filter @trident/judge test -- test/evidence-diagnostics.test.ts test/judge.test.ts

# API bundle normalization and display flags
pnpm --filter @trident/api test -- test/api.test.ts

# UI fail-closed validator and diagnostics view-model extraction
pnpm --filter @trident/ui test -- src/lib/validation.claim-evidence-diagnostics.test.ts src/lib/debateResultsViewModel.test.ts
```

### Capability 3 targeted checks

```bash
# Debate-engine deterministic simulation payload
pnpm --filter @trident/debate-engine test -- test/simulation-model.test.ts test/multi-round.test.ts

# API simulator normalization and expected display flag
pnpm --filter @trident/api test -- test/api.test.ts

# UI fail-closed validator + simulator panel
pnpm --filter @trident/ui test -- src/lib/validation.scenario-simulator.test.ts src/lib/debateResultsViewModel.test.ts src/components/debate/ScenarioSimulatorPanel.test.tsx
```

### Contract and conformance

```bash
# Contract tests are part of pnpm test, can also run directly:
pnpm --filter @trident/spec test
```

These validate API/schema compatibility and cryptographic invariants.

### UI E2E (Mock)

```bash
pnpm test:e2e:mock
# or:
pnpm --filter @trident/ui test:e2e:mock
```

Uses MSW and runs in CI.

### UI E2E (Real backend)

```bash
# end-to-end stack orchestration + cleanup
pnpm e2e:real
```

For manual control:

```bash
docker-compose -f docker-compose.e2e.yml up -d
pnpm --filter @trident/ui test:e2e:real
docker-compose -f docker-compose.e2e.yml down
```

### Deployed environment smoke

```bash
export STAGE_SMOKE_BASE_URL="https://yourdomain.com"
export STAGE_SMOKE_AUTH_TOKEN="token-if-required"
pnpm stage:smoke
```

## Release Gates

```bash
./scripts/release/verify_rc.sh
./scripts/release/pilot_gate.sh   # Docker Compose evaluation-stack readiness (script filename unchanged)
```

Both must pass before release.

## Failure and resilience drills

Run against a live **Compose evaluation stack** (`infra/compose/docker-compose.pilot.yml`). Goal: **fail-closed** UI (no debate results, bundle, or receipt on error) plus visible **request IDs** and **actionable retry** where designed.

### Checklist (every scenario)

- [ ] No partial or unverified debate output on failure
- [ ] Request ID shown on errors
- [ ] Retry or recovery path when applicable
- [ ] HTTP status and app error codes visible (e.g. `RATE_LIMITED`, `EVIDENCE_STRICT_FAIL`)

### 429 rate limit

1. In `infra/compose/.env`: `RATE_LIMIT_ENABLED=true`, `RATE_LIMIT_MAX_REQUESTS=5`, `RATE_LIMIT_WINDOW_MS=60000`.
2. `docker compose -f infra/compose/docker-compose.pilot.yml restart api`
3. Issue many rapid `POST /v1/sessions` (or drive the same from the UI). Expect **429**, UI copy such as “Too Many Requests,” cooldown/retry, **no** results.
4. After the window resets (or after an API restart clearing the limit store), retry should succeed.

### 422 evidence hard-fail

1. In the UI local settings, set **Evidence strictness** to **Hard fail** (or send `evidence_strictness: "hard_fail"` in debate config).
2. Complete inquiry, then run debate with a query/answers that trigger violations.
3. Expect **422**, violations list, optional control to relax to **warn**, **no** results until policy allows success.

### Ledger offline

1. `docker compose -f infra/compose/docker-compose.pilot.yml stop ledger`
2. Run a flow that submits to or depends on the ledger. Expect service/connection style errors, **no** results.
3. `docker compose -f infra/compose/docker-compose.pilot.yml start ledger`, wait for health, retry.

### API restart mid-session

1. Start a debate from the UI, then `docker compose -f infra/compose/docker-compose.pilot.yml restart api` while the request is in flight.
2. Expect failure/timeout handling, retry after API is healthy; **no** partial bundle.

### Automated E2E

```bash
pnpm --filter @trident/ui test:e2e e2e/failure-scenarios.spec.ts -g "rate limit"
pnpm --filter @trident/ui test:e2e e2e/failure-scenarios.spec.ts -g "ledger offline"
```

More operational context: [RUNBOOK.md](RUNBOOK.md#failure-scenarios-and-resilience-drills).

## Troubleshooting

- Reinstall and rebuild if dependency graph drifts:
  - `pnpm install`
  - `pnpm build`
- Validate Postgres setup/ports via [DATABASE_SETUP.md](DATABASE_SETUP.md).
- For UI test issues, see `docs/TROUBLESHOOTING_UI.md`.

## Related Docs

- `docs/RUNBOOK.md`
- `docs/STAGE_SMOKE.md`
- [DATABASE_SETUP.md](DATABASE_SETUP.md)
