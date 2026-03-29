# Testing Guide

Canonical testing references for local development, CI, and release gating.

## Purpose

Provide a command-oriented testing matrix (local, CI-safe, and deployed-stack) with a recommended execution order and pointers to deeper operational workflows.

## Audience

Developers and release engineers validating changes locally and in CI.

## Last reviewed

2026-03-29

## Related

- `docs/RUNBOOK.md` (operational runbook; “Release Checklist” and deeper troubleshooting)
- `docs/STAGE_SMOKE.md` (deployed stack validation procedure)
- `docs/GAME_DAY.md` (resilience exercises / failure scenarios)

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
./scripts/release/pilot_gate.sh
```

Both must pass before release.

## Failure and Resilience Testing

- Use `docs/GAME_DAY.md` for failure scenario drills.
- Run targeted UI scenarios from `apps/ui/e2e` for rate limits, ledger outages, and strict-fail flows.

## Troubleshooting

- Reinstall and rebuild if dependency graph drifts:
  - `pnpm install`
  - `pnpm build`
- Validate Postgres setup/ports via `DATABASE_SETUP.md`.
- For UI test issues, see `docs/TROUBLESHOOTING_UI.md`.

## Related Docs

- `docs/RUNBOOK.md`
- `docs/STAGE_SMOKE.md`
- `docs/GAME_DAY.md`
- `DATABASE_SETUP.md`
