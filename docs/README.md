# Documentation Index

This index is the **canonical map** of first-party engineering documentation in this repository.

## Start Here (authoritative)

- **Operational single source of truth**: `docs/RUNBOOK.md`
- **Project overview and architecture**: `README.md`
- **Database topology and ports (local + compose)**: `DATABASE_SETUP.md`

## By audience

### Developers

- **Day-to-day local development**: `docs/LOCAL_DEVELOPMENT.md`
- **Testing commands and gates**: `docs/TESTING.md`
- **UI troubleshooting**: `docs/TROUBLESHOOTING_UI.md`

### Operators (pilot / on-call)

- **Runbook (all workflows)**: `docs/RUNBOOK.md`
- **Pilot deployment**: `docs/DEPLOY_PILOT.md`
- **Stage smoke procedure**: `docs/STAGE_SMOKE.md`
- **Game day / failure drills**: `docs/GAME_DAY.md`

### Security and key holders

- **Security model + reporting**: `docs/SECURITY.md`
- **Key lifecycle practices**: `docs/KEY_MANAGEMENT.md`

### Schema / contract maintainers

- **Schema lifecycle and drift prevention**: `docs/SCHEMA_MANAGEMENT.md`
- **Schema versioning policy**: `docs/SCHEMA_VERSIONING.md`
- **Contract versioning policy (API + schemas)**: `docs/CONTRACT_VERSIONING.md`

## By task

### Run the stack locally

- **Do this first**: `docs/RUNBOOK.md` (prereqs, quick start, env vars, troubleshooting)
- **Developer setup details**: `docs/LOCAL_DEVELOPMENT.md`
- **Database ports and connection strings**: `DATABASE_SETUP.md`

### Run tests and validate releases

- **Testing matrix + commands**: `docs/TESTING.md`
- **Deployed stack validation**: `docs/STAGE_SMOKE.md`
- **Resilience testing**: `docs/GAME_DAY.md`

### Deploy UI

- **General UI deployment**: `docs/DEPLOY_UI.md`
- **Vercel hosting for `apps/ui`**: `docs/DEPLOY_VERCEL.md`

### Observability

These are intentionally separate:

- **API observability (structured logs, metrics, alerts)**: `docs/API_OBSERVABILITY.md`
- **UI observability (privacy-safe analytics / redaction / allowlists)**: `docs/OBSERVABILITY.md`

### Understand and evolve contracts

- **API contract (canonical)**: `packages/spec/openapi.yaml`
- **UI integration contract artifacts**: `packages/spec/ui-contract/README.md`
  - `packages/spec/ui-contract/openapi.yaml`
  - `packages/spec/ui-contract/bundle.schema.json`
  - `packages/spec/ui-contract/receipt.schema.json`
- **Fixture vectors**: `packages/spec/fixtures/vectors/` (conformance + contract tests)

## Architecture and implementation specs

- **Decision Intelligence implementation spec**: `docs/DECISION_INTELLIGENCE_IMPLEMENTATION_SPEC.md`

## Notes

- **ADRs**: No ADRs are currently maintained in-repo. If you introduce ADRs, create `docs/adr/` and link ADRs from this index.
- **Doc hygiene**: Keep docs discoverable by updating this index when adding/removing docs. CI also runs `pnpm docs:links` to catch broken internal Markdown links early.
