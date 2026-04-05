# Documentation index

Authoritative guides for this repository. **Security:** report vulnerabilities via the root [SECURITY.md](../SECURITY.md) (not public issues).

## Essentials

| Doc | Use it for |
|-----|------------|
| [RUNBOOK.md](RUNBOOK.md) | Setup, services, tests, exports, release checks |
| [../README.md](../README.md) | Architecture and quick start |
| [DATABASE_SETUP.md](DATABASE_SETUP.md) | Postgres and connection strings |
| [../CONTRIBUTING.md](../CONTRIBUTING.md) | Build, test, pull requests |
| [../CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) | Community standards |

## Develop

- [LOCAL_DEVELOPMENT.md](LOCAL_DEVELOPMENT.md) — Day-to-day dev setup
- [TESTING.md](TESTING.md) — Test matrix, failure drills, commands
- [SCHEMA_AND_CONTRACTS.md](SCHEMA_AND_CONTRACTS.md) — Schemas, OpenAPI, version headers, bumps
- [GLOSSARY.md](GLOSSARY.md) — Domain terms

After changing prompts, providers, or packages that emit `dist/`, run `pnpm build` (see CONTRIBUTING).

## Deploy and operate

- [DEPLOY_PILOT.md](DEPLOY_PILOT.md) — Full stack with Docker Compose (paths may still contain `pilot` in filenames)
- [DEPLOY_UI.md](DEPLOY_UI.md) — UI deployment (includes Vercel)
- [STAGE_SMOKE.md](STAGE_SMOKE.md) — Smoke tests against deployed URLs
- [OBSERVABILITY.md](OBSERVABILITY.md) — UI analytics and API logs/metrics
- [SECURITY.md](SECURITY.md) — App hardening (use root SECURITY.md to report issues)
- [KEY_MANAGEMENT.md](KEY_MANAGEMENT.md) — Cryptographic key lifecycle

## When something breaks

- [TROUBLESHOOTING_UI.md](TROUBLESHOOTING_UI.md) — UI-specific issues

## HTTP and spec artifacts

- [../packages/spec/openapi.yaml](../packages/spec/openapi.yaml) — API contract
- [../packages/spec/ui-contract/README.md](../packages/spec/ui-contract/README.md) — UI contract quick start
