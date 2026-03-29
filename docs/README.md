# Documentation Index

This index is the canonical map of first-party engineering documentation in this repository. It is organized by audience and task, and it explicitly identifies the source of truth for each topic.

## Start here (most people)

- **Operations source of truth**: `docs/RUNBOOK.md` (local setup, running services, testing, verification, troubleshooting)
- **Project overview**: `README.md` (what it is, architecture, pointers)
- **Database topology / ports**: `DATABASE_SETUP.md` (compose variants and connection strings)

## Day-to-day development

- **Local development workflow**: `docs/LOCAL_DEVELOPMENT.md`
- **Schema lifecycle (how to change schemas safely)**: `docs/SCHEMA_MANAGEMENT.md`

## Testing, verification, and release gates

- **Test matrix + commands**: `docs/TESTING.md`
- **Stage smoke checklist (deployed stack)**: `docs/STAGE_SMOKE.md`
- **Failure scenarios / resilience exercises**: `docs/GAME_DAY.md`
- **UI troubleshooting**: `docs/TROUBLESHOOTING_UI.md`

## Deployment and operations

- **Pilot deployment**: `docs/DEPLOY_PILOT.md`
- **UI deployment (general)**: `docs/DEPLOY_UI.md`
- **UI deployment (Vercel for `apps/ui`)**: `docs/DEPLOY_VERCEL.md`

## Observability (two different layers)

- **API structured logs, metrics, readiness, alerting hooks**: `docs/API_OBSERVABILITY.md`
- **UI privacy-safe analytics and event allowlists**: `docs/OBSERVABILITY.md`

## Security and key management

- **Security model + reporting**: `docs/SECURITY.md`
- **Key lifecycle and operational practices**: `docs/KEY_MANAGEMENT.md`

## Specs, contracts, and versioning

- **API contract (canonical)**: `packages/spec/openapi.yaml`
- **UI integration contract artifacts (OpenAPI + schemas)**: `packages/spec/ui-contract/` (see `packages/spec/ui-contract/README.md`)
- **Contract versioning policy**: `docs/CONTRACT_VERSIONING.md`
- **Schema versioning policy**: `docs/SCHEMA_VERSIONING.md`

## Product / architecture specs

- **Decision intelligence implementation spec**: `docs/DECISION_INTELLIGENCE_IMPLEMENTATION_SPEC.md`

## Repository notes

- **This repo does not currently track ADRs**. If ADRs are introduced, create `docs/adr/` and add an index entry here.
