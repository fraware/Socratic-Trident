# Deploying on Vercel (and what must run elsewhere)

## Purpose

Clarify what Vercel can and cannot host in this repository, and how to configure the UI for a production deployment where the API, ledger, and database run elsewhere.

## Audience

Operators and developers deploying the UI to Vercel while running the backend on long-lived infrastructure.

## Last reviewed

2026-03-29

## Related

- `docs/DEPLOY_UI.md` (general UI deployment and runtime config strategy)
- `docs/DEPLOY_PILOT.md` (single-VM pilot topology)
- `docs/SECURITY.md` (hardening guidance and safe defaults)

## What Vercel is good for here

- **The UI** (`apps/ui`): static Vite build, CDN, SPA routing. This repo includes a root `vercel.json` that builds with Turborepo and serves `apps/ui/dist`.

## What does not fit Vercel as-is

- **API** (`apps/api`): Fastify listens on a port, uses Prisma against PostgreSQL, and `debate/run` can run for a long time. Vercel serverless functions have payload and duration limits and are a poor match for a full Fastify app without a major rewrite (e.g. adapter to a single lambda handler, cold starts, timeouts).
- **Ledger** (`apps/ledger`): separate HTTP service; deploy it on the same class of host as the API (container VM or long-lived Node).
- **PostgreSQL**: use a managed database (Neon, Supabase, Vercel Postgres, RDS, etc.), not Vercel static hosting.

So **Vercel alone does not “solve” API + DB + ledger**; it solves **hosting the frontend** and **one consistent HTTPS origin for the UI**. Point the UI at your real API and ledger URLs via runtime config or build-time env vars.

## Vercel project settings

1. Import the Git repository.
2. **Root directory**: repository root (where `vercel.json` and `pnpm-lock.yaml` live).
3. **Framework preset**: Other (the file sets `buildCommand` / `outputDirectory`).
4. **Node**: 20.x is a safe choice if you set it in Project Settings.

## Environment variables (UI)

Prefer **runtime** `public/config.json` (see `apps/ui/public/config.json.example`) so you can change API URLs without rebuilding:

- `apiBaseUrl`: HTTPS URL of your deployed API (e.g. `https://api.yourdomain.com`).
- `ledgerBaseUrl`: HTTPS URL of your deployed ledger.

Alternatively, set at **build time**:

- `VITE_TRIDENT_API_BASE_URL`
- `VITE_TRIDENT_LEDGER_BASE_URL`

See `apps/ui/src/lib/config.ts` for precedence (runtime config over Vite env).

## CORS

Your API must allow the Vercel UI origin in `ALLOWED_ORIGINS` (or your CORS config). Example: `https://your-app.vercel.app`.

## API + ledger + database (typical layout)

| Piece    | Suggested hosting                                                     |
| -------- | --------------------------------------------------------------------- |
| UI       | Vercel (this `vercel.json`)                                           |
| API      | Railway, Render, Fly.io, Google Cloud Run, Azure Container Apps, etc. |
| Ledger   | Same class of host as API (second service)                            |
| Postgres | Neon, Supabase, managed RDS, etc.                                     |

Run `pnpm db:migrate:deploy` (or your CI) against production `DATABASE_URL` before or as part of API deploy.

## Local vs production

Local dev uses a Vite proxy and optional `localhost` URLs. Production should use **HTTPS** API and ledger URLs in `config.json` or env vars so the browser never depends on `localhost` or mixed content.
