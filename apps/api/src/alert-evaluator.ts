/**
 * Emits structured "alert candidate" logs for log-based alerting (Datadog, CloudWatch, Loki).
 * Thresholds are conservative defaults; tune via env or replace with Prometheus Alertmanager rules scraping /metrics.
 */

import { metricsStore } from "./metrics.js";

const WINDOW_MS = 5 * 60 * 1000;
const COOLDOWN_MS = 5 * 60 * 1000;

function readThreshold(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) {
    return fallback;
  }
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const THRESHOLDS = {
  sustained5xx: readThreshold("OBS_ALERT_5XX_WINDOW_COUNT", 8),
  p1001Burst: readThreshold("OBS_ALERT_DB_P1001_WINDOW_COUNT", 3),
  primeTimeoutBurst: readThreshold("OBS_ALERT_PRIME_TIMEOUT_WINDOW_COUNT", 6)
};

type LogFn = (
  obj: Record<string, unknown>,
  msg?: string
) => void;

const lastEmitted = new Map<string, number>();

function shouldEmit(alertId: string, now: number): boolean {
  const prev = lastEmitted.get(alertId) ?? 0;
  if (now - prev < COOLDOWN_MS) {
    return false;
  }
  lastEmitted.set(alertId, now);
  return true;
}

/**
 * Call after recording HTTP metrics so windows are pruned and alert logs may fire.
 */
export function evaluateOperationalAlerts(log: { warn: LogFn }): void {
  const now = Date.now();
  metricsStore.pruneAlertWindows(WINDOW_MS, now);

  const n5xx = metricsStore.recent5xxTimestamps.length;
  if (n5xx >= THRESHOLDS.sustained5xx && shouldEmit("sustained_5xx", now)) {
    log.warn(
      {
        event: "ops.alert.candidate",
        alert_id: "sustained_5xx",
        severity: "warning",
        window_ms: WINDOW_MS,
        count_5xx: n5xx,
        threshold: THRESHOLDS.sustained5xx,
        hint: "Correlate with trident_http_responses_total and application logs; check provider health and nginx/upstream timeouts."
      },
      `Alert candidate: ${n5xx} server 5xx-class responses in ${WINDOW_MS / 1000}s window`
    );
  }

  const nDb = metricsStore.recentP1001Timestamps.length;
  if (nDb >= THRESHOLDS.p1001Burst && shouldEmit("db_unreachable_p1001", now)) {
    log.warn(
      {
        event: "ops.alert.candidate",
        alert_id: "db_unreachable_p1001",
        severity: "critical",
        window_ms: WINDOW_MS,
        count_p1001: nDb,
        threshold: THRESHOLDS.p1001Burst,
        hint: "Postgres unreachable (Prisma P1001). Verify DATABASE_URL, pooler, and network from API to DB."
      },
      `Alert candidate: ${nDb} Prisma P1001 errors in ${WINDOW_MS / 1000}s window`
    );
  }

  const nPt = metricsStore.recentPrimeTimeoutTimestamps.length;
  if (nPt >= THRESHOLDS.primeTimeoutBurst && shouldEmit("prime_timeout_spike", now)) {
    log.warn(
      {
        event: "ops.alert.candidate",
        alert_id: "prime_timeout_spike",
        severity: "warning",
        window_ms: WINDOW_MS,
        count_prime_timeouts: nPt,
        threshold: THRESHOLDS.primeTimeoutBurst,
        hint: "Prime Intellect or network is slow or timing out. Check PRIME_INTELLECT_TIMEOUT_MS, DEBATE_TIME_BUDGET_MS, and gateway SLOs."
      },
      `Alert candidate: ${nPt} Prime client timeouts in ${WINDOW_MS / 1000}s window`
    );
  }
}
