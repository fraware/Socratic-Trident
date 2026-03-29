# Documentation Index

This index defines which docs are authoritative and where to go for each task.

## Start Here

- `docs/RUNBOOK.md` - Canonical operational guide (local setup, services, testing, verification, deployment gates)
- `README.md` - Project overview and architecture (high-level map)
- `DATABASE_SETUP.md` - Postgres topology and connection strings across local workflows (port matrix)

## Development

- `docs/LOCAL_DEVELOPMENT.md` - Day-to-day local development setup (build, DB, services, env)
- `docs/SCHEMA_MANAGEMENT.md` - Schema lifecycle and update process (how to change and validate)
- `docs/SCHEMA_VERSIONING.md` - Schema versioning policy (how to bump)

## Testing and Quality

- `docs/TESTING.md` - Testing matrix and command reference
- `docs/STAGE_SMOKE.md` - Deployed stack smoke test procedure
- `docs/GAME_DAY.md` - Failure scenarios and resilience exercises
- `docs/TROUBLESHOOTING_UI.md` - UI-specific troubleshooting

## Deployment and Operations

- `docs/DEPLOY_PILOT.md` - Pilot deployment
- `docs/DEPLOY_UI.md` - UI deployment guidance
- `docs/DEPLOY_VERCEL.md` - Vercel deployment for `apps/ui`
- `docs/API_OBSERVABILITY.md` - API structured logs, `/metrics`, readiness, and alert candidates
- `docs/OBSERVABILITY.md` - UI privacy-safe analytics and event tracking (redaction, allowlists)
- `docs/SECURITY.md` - Security model and reporting
- `docs/KEY_MANAGEMENT.md` - Key lifecycle practices

## Specs and Contracts

- `packages/spec/openapi.yaml` - API contract source of truth
- `packages/spec/ui-contract/README.md` - UI contract quick start
- `docs/CONTRACT_VERSIONING.md` - Contract versioning policy
- `docs/SCHEMA_MANAGEMENT.md` - Schema lifecycle (process) and validation gates

## Architecture and Product Specs

- `docs/DECISION_INTELLIGENCE_IMPLEMENTATION_SPEC.md` - Implementation spec for decision intelligence UI capabilities

## Notes and Historical Material

No ADRs are maintained in-repo at this time.

## Contributing to docs

- When deleting or renaming a doc, update this index and `README.md`.
- Run `pnpm check:md-links` (CI will enforce) to ensure internal links stay valid.
