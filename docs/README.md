# Documentation Index

This index defines which docs are authoritative and where to go for each task.

## Start Here

- `docs/RUNBOOK.md` - Canonical operational guide (local setup, services, testing, verification, release gates)
- `README.md` - Project overview and architecture
- `DATABASE_SETUP.md` - Postgres topology and connection strings across local workflows

## Development

- `docs/LOCAL_DEVELOPMENT.md` - Day-to-day local development setup
- `docs/LLM_BUILD_AFTER_CHANGES.md` - Build workflow for model-related changes
- `docs/SCHEMA_MANAGEMENT.md` - Schema lifecycle and update process

## Testing and Quality

- `docs/TESTING.md` - Testing matrix and command reference
- `docs/STAGE_SMOKE.md` - Deployed stack smoke test procedure
- `docs/GAME_DAY.md` - Failure scenarios and resilience exercises
- `docs/TROUBLESHOOTING_UI.md` - UI-specific troubleshooting

## Deployment and Operations

- `docs/DEPLOY_PILOT.md` - Pilot deployment
- `docs/DEPLOY_UI.md` - UI deployment guidance
- `docs/DEPLOY_VERCEL.md` - Vercel deployment for `apps/ui`
- `docs/OBSERVABILITY.md` - Metrics/logging operational guidance
- `docs/SECURITY.md` - Security model and reporting
- `docs/KEY_MANAGEMENT.md` - Key lifecycle practices

## Specs and Contracts

- `packages/spec/openapi.yaml` - API contract source of truth
- `packages/spec/ui-contract/README.md` - UI contract quick start
- `docs/CONTRACT_VERSIONING.md` - Contract versioning policy
- `docs/SCHEMA_VERSIONING.md` - Schema versioning policy

## Notes and Historical Material

- `docs/adr/` - Architecture decision records
