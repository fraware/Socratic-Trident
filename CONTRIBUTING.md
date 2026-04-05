# Contributing to Socratic Trident

Thank you for your interest in improving this project. This document is the entry point for contributors.

**Full documentation map:** [docs/README.md](docs/README.md).

## Community standards

- Follow the [Code of Conduct](CODE_OF_CONDUCT.md).
- Report security issues only through [SECURITY.md](SECURITY.md), not public issues.

## Prerequisites

- **Node.js** 20.x (see [.nvmrc](.nvmrc); CI uses Node 20)
- **pnpm** 9.15.x (match `packageManager` in [package.json](package.json))
- **Docker** (optional but recommended for Postgres and some scripts)
- **Git** with long paths enabled on Windows if you hit path-length errors

## Clone and install

```bash
git clone https://github.com/fraware/Socratic-Trident.git
cd Socratic-Trident
pnpm install
```

Build the monorepo before running services or many tests:

```bash
pnpm build
```

On Windows, if you hit toolchain issues, use `bash scripts/build-windows.sh` as described in [README.md](README.md).

## Common commands

| Task | Command |
|------|---------|
| Lint | `pnpm lint` |
| Format check | `pnpm format:check` |
| Typecheck | `pnpm typecheck` |
| Unit / package tests | `pnpm test` |
| Schema validation | `pnpm validate:schemas` |
| Contract tests | `pnpm --filter @trident/spec test` |
| UI E2E (mock, CI-style) | `pnpm test:e2e:mock` |

Full matrix: [docs/TESTING.md](docs/TESTING.md). Day-to-day setup: [docs/LOCAL_DEVELOPMENT.md](docs/LOCAL_DEVELOPMENT.md) and [docs/RUNBOOK.md](docs/RUNBOOK.md).

## Pull requests

- Prefer focused changes with a clear description of intent.
- Ensure `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, and `pnpm test` pass locally when your change touches those areas.
- Do not commit secrets, `.env` files, or ledger log data (`apps/ledger/data/*.jsonl` is ignored by Git).
- If you change prompts or packages with compiled `dist/` output, run `pnpm build` (and `pnpm validate:schemas` / `pnpm --filter @trident/spec test` after schema or OpenAPI edits); see [docs/TESTING.md](docs/TESTING.md) and [docs/SCHEMA_AND_CONTRACTS.md](docs/SCHEMA_AND_CONTRACTS.md).

## Documentation

- The documentation map is [docs/README.md](docs/README.md).
- Domain terms: [docs/GLOSSARY.md](docs/GLOSSARY.md).

## Third-party licenses

To inspect dependency licenses (for example before a release):

```bash
pnpm licenses list
```

## Releases

1. Tag the repository (for example `v0.1.0`) at the chosen commit.
2. Create a **GitHub Release** from that tag and write release notes there (summary of changes, upgrade notes, security fixes if any).

Repository automation runs on pushes and pull requests to `main`; see [.github/workflows/](.github/workflows/).
