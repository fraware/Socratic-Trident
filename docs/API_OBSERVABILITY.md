# API Observability

## Purpose

Document how `@trident/api` emits structured logs and metrics, how to interpret key series and readiness endpoints, and how to identify in-process alert candidates.

## Audience

Operators and engineers debugging production or pilot deployments of the API service.

## Last reviewed

2026-03-29

## Related

- `docs/RUNBOOK.md` (service URLs, env, release gates)
- `docs/OBSERVABILITY.md` (UI privacy-safe analytics)
- `apps/api/README.md` (service overview and local commands)
- `docs/STAGE_SMOKE.md` (deployed-stack validation)

---

## Overview

The `@trident/api` service emits **JSON-friendly structured logs** (via Fastify/pino), exposes **`GET /metrics`** (JSON or Prometheus text), and may log **`ops.alert.candidate`** lines when in-process thresholds are crossed.

## Structured log fields

- **All requests**: `requestId`, `method`, `url`, `statusCode`, `durationMs` (see `logging.ts`).
- **Debate pipeline** (`debate.run.stage.*`, `debateOpsLog`): `session_id`, `model_provider`, `model_name`, `stage` (e.g. `debate_generate`, `bundle_assemble`, `ledger_submit`), `duration_ms`, `request_id`, `event`.
- **Inquiry**: `inquiry.questions.start` / `inquiry.questions.end` with `session_id`, `duration_ms`, `question_count`, model fields.

Search logs for: `event`, `ops.alert.candidate`, `debate.run.stage.error`, `readiness check failed`.

## Metrics endpoint

- **`GET /metrics`** — Prometheus exposition (default).
- **`GET /metrics?format=json`** — JSON snapshot for debugging.

Included series (non-exhaustive):

| Area | Meaning |
|------|--------|
| `trident_debate_run_duration_ms_p95` / `_p99` | Wall time for successful `debate/run` |
| `trident_inquiry_questions_duration_ms_p95` / `_p99` | `POST .../inquiry/questions` handler time |
| `trident_http_responses_total{route,status_class}` | Counts by route key (`debate_run`, `inquiry_questions`, …) and `2xx`/`4xx`/`5xx` |
| `trident_api_semantic_errors_total{code}` | Application codes (`EVIDENCE_STRICT_FAIL`, `DEFAULT_DISSENT`, …) |
| `trident_prime_intellect_http_total{http_status}` | Prime chat-completions HTTP status histogram |
| `trident_prime_intellect_retry_scheduled_total` | Client retry branches |
| `trident_prime_intellect_timeout_total` | Fetch aborted / timeout style failures |
| `trident_db_query_duration_ms_p95` | Prisma operation duration (includes queue wait for the driver in practice) |
| `trident_db_p1001_total` | Prisma “cannot reach database” errors |

**Note:** True Postgres pool saturation is best monitored from the database or pooler (pgBouncer, RDS metrics), not only from the API.

## Readiness

- **`GET /health`** — process up (no DB check).
- **`GET /health/ready`** — `SELECT 1` via Prisma; returns **503** if the database is unreachable.

## In-process alert logs (`ops.alert.candidate`)

When thresholds are exceeded inside a **5-minute sliding window**, the API logs a **single line per alert type** (5-minute cooldown per type) with `event: "ops.alert.candidate"`:

| `alert_id` | Default threshold env | Meaning |
|------------|----------------------|--------|
| `sustained_5xx` | `OBS_ALERT_5XX_WINDOW_COUNT` (8) | Many server errors in a short window |
| `db_unreachable_p1001` | `OBS_ALERT_DB_P1001_WINDOW_COUNT` (3) | Repeated Prisma P1001 |
| `prime_timeout_spike` | `OBS_ALERT_PRIME_TIMEOUT_WINDOW_COUNT` (6) | Many Prime client timeouts |

Wire your log platform to trigger pages when `event="ops.alert.candidate"` and `severity="critical"` (or your policy). For Prometheus-only stacks, scrape `/metrics` and prefer **Alertmanager** rules instead of log triggers.

### Example Prometheus alert rules (sketch)

```yaml
groups:
  - name: trident-api
    rules:
      - alert: TridentHigh5xxRate
        expr: |
          sum(rate(trident_http_responses_total{status_class="5xx"}[5m])) > 0.05
        for: 5m
        labels:
          severity: warning
        annotations:
          summary: Elevated 5xx rate on Trident API

      - alert: TridentPrimeTimeouts
        expr: increase(trident_prime_intellect_timeout_total[10m]) > 10
        for: 5m
        labels:
          severity: warning

      - alert: TridentDatabaseUnreachable
        expr: increase(trident_db_p1001_total[5m]) > 0
        for: 2m
        labels:
          severity: critical
```

Tune windows to your traffic; low-traffic pilots may need higher `for:` durations to avoid noise.
