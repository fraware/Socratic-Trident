/**
 * Operational metrics: latencies (p50/p95/p99), HTTP classes, provider/DB signals.
 * Exposed as JSON (/metrics?format=json) and Prometheus text (/metrics).
 */

const MAX_SAMPLES = 1000;

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return sorted[idx] ?? 0;
}

function pushSample(ring: number[], value: number): void {
  ring.push(value);
  if (ring.length > MAX_SAMPLES) {
    ring.shift();
  }
}

function snapshotPercentiles(ring: number[]): { p50: number; p95: number; p99: number } {
  const sorted = [...ring].sort((a, b) => a - b);
  return {
    p50: Math.round(percentile(sorted, 0.5)),
    p95: Math.round(percentile(sorted, 0.95)),
    p99: Math.round(percentile(sorted, 0.99))
  };
}

function statusClass(code: number): "2xx" | "4xx" | "5xx" | "other" {
  if (code >= 200 && code < 300) {
    return "2xx";
  }
  if (code >= 400 && code < 500) {
    return "4xx";
  }
  if (code >= 500) {
    return "5xx";
  }
  return "other";
}

export type HttpRouteKey =
  | "debate_run"
  | "inquiry_questions"
  | "inquiry_answers"
  | "debate_status"
  | "other";

export type DebateStageMetricKey =
  | "debate_generate"
  | "bundle_assemble"
  | "ledger_submit"
  | "persist_session"
  | "debate_run_wall";

/**
 * Metrics store (singleton).
 */
class MetricsStore {
  private debateRunCount = 0;
  private debateFail422Count = 0;
  private providerErrorCount = 0;
  private latencySum = 0;
  private latencyCount = 0;
  private latencies: number[] = [];

  private debateRunWallMs: number[] = [];
  private inquiryQuestionsMs: number[] = [];
  private stageLatencies: Map<string, number[]> = new Map();

  private httpCounts: Map<string, Map<string, number>> = new Map();
  private semanticErrorCounts: Map<string, number> = new Map();

  private primeHttpByStatus: Map<string, number> = new Map();
  private primeRetryScheduled = 0;
  private primeTimeoutEvents = 0;
  private primeNetworkErrors = 0;

  /** Debate-engine `position_failures` classes (incremented when a run ends with insufficient positions / surfaced trace). */
  private debatePositionFailByClass: Map<string, number> = new Map();

  private dbQueryMs: number[] = [];
  private dbP1001Count = 0;

  /** ISO timestamps for in-process alert evaluation (5xx, P1001, Prime timeouts). */
  recent5xxTimestamps: number[] = [];
  recentP1001Timestamps: number[] = [];
  recentPrimeTimeoutTimestamps: number[] = [];

  incrementDebateRun(): void {
    this.debateRunCount++;
  }

  incrementDebateFail422(): void {
    this.debateFail422Count++;
  }

  incrementProviderError(): void {
    this.providerErrorCount++;
  }

  recordLatency(ms: number): void {
    this.latencySum += ms;
    this.latencyCount++;
    pushSample(this.latencies, ms);
  }

  recordDebateRunWall(ms: number): void {
    pushSample(this.debateRunWallMs, ms);
  }

  recordInquiryQuestions(ms: number): void {
    pushSample(this.inquiryQuestionsMs, ms);
  }

  recordDebateStageDuration(stage: DebateStageMetricKey, ms: number): void {
    const key = stage;
    const ring = this.stageLatencies.get(key) ?? [];
    pushSample(ring, ms);
    this.stageLatencies.set(key, ring);
  }

  recordHttpResponse(route: HttpRouteKey, statusCode: number): void {
    const sc = statusClass(statusCode);
    if (!this.httpCounts.has(route)) {
      this.httpCounts.set(route, new Map());
    }
    const row = this.httpCounts.get(route)!;
    row.set(sc, (row.get(sc) ?? 0) + 1);
    if (sc === "5xx") {
      this.recent5xxTimestamps.push(Date.now());
    }
  }

  recordSemanticError(code: string): void {
    this.semanticErrorCounts.set(code, (this.semanticErrorCounts.get(code) ?? 0) + 1);
  }

  recordDebatePositionFailureClass(failureClass: string): void {
    const k = failureClass.trim() || "UNKNOWN";
    this.debatePositionFailByClass.set(k, (this.debatePositionFailByClass.get(k) ?? 0) + 1);
  }

  recordPrimeRequest(ev: {
    httpStatus: number;
    attempt: number;
    errorKind?: "timeout" | "network" | "other";
  }): void {
    if (ev.errorKind === "timeout") {
      this.primeTimeoutEvents++;
      this.recentPrimeTimeoutTimestamps.push(Date.now());
    } else if (ev.errorKind === "network") {
      this.primeNetworkErrors++;
    }
    if (ev.httpStatus > 0) {
      const k = String(ev.httpStatus);
      this.primeHttpByStatus.set(k, (this.primeHttpByStatus.get(k) ?? 0) + 1);
    }
  }

  recordPrimeRetryScheduled(): void {
    this.primeRetryScheduled++;
  }

  recordDbQueryDuration(ms: number): void {
    pushSample(this.dbQueryMs, ms);
  }

  recordDbP1001(): void {
    this.dbP1001Count++;
    this.recentP1001Timestamps.push(Date.now());
  }

  pruneAlertWindows(windowMs: number, now: number): void {
    const cutoff = now - windowMs;
    this.recent5xxTimestamps = this.recent5xxTimestamps.filter((t) => t >= cutoff);
    this.recentP1001Timestamps = this.recentP1001Timestamps.filter((t) => t >= cutoff);
    this.recentPrimeTimeoutTimestamps = this.recentPrimeTimeoutTimestamps.filter((t) => t >= cutoff);
  }

  getMetrics(): Record<string, unknown> {
    const debate = snapshotPercentiles(this.debateRunWallMs);
    const inquiry = snapshotPercentiles(this.inquiryQuestionsMs);
    const dbq = snapshotPercentiles(this.dbQueryMs);
    const legacy = snapshotPercentiles(this.latencies);

    const stages: Record<string, { p50: number; p95: number; p99: number; samples: number }> = {};
    for (const [k, ring] of this.stageLatencies) {
      const s = snapshotPercentiles(ring);
      stages[k] = { ...s, samples: ring.length };
    }

    const http: Record<string, Record<string, number>> = {};
    for (const [route, row] of this.httpCounts) {
      http[route] = Object.fromEntries(row);
    }

    const primeHttp: Record<string, number> = Object.fromEntries(this.primeHttpByStatus);
    const semanticErrors = Object.fromEntries(this.semanticErrorCounts);
    const debatePositionFails = Object.fromEntries(this.debatePositionFailByClass);

    return {
      debate_run_count: this.debateRunCount,
      debate_fail_422_count: this.debateFail422Count,
      provider_error_count: this.providerErrorCount,
      avg_latency_ms: this.latencyCount > 0 ? Math.round(this.latencySum / this.latencyCount) : 0,
      p50_latency_ms: legacy.p50,
      p95_latency_ms: legacy.p95,
      p99_latency_ms: legacy.p99,
      debate_run_ms: { ...debate, samples: this.debateRunWallMs.length },
      inquiry_questions_ms: { ...inquiry, samples: this.inquiryQuestionsMs.length },
      debate_stage_ms: stages,
      http_by_route: http,
      semantic_errors: semanticErrors,
      debate_position_fail_by_class: debatePositionFails,
      prime_intellect: {
        http_by_status: primeHttp,
        retry_scheduled_total: this.primeRetryScheduled,
        timeout_events_total: this.primeTimeoutEvents,
        network_error_events_total: this.primeNetworkErrors
      },
      database: {
        query_ms: { ...dbq, samples: this.dbQueryMs.length },
        p1001_unreachable_total: this.dbP1001Count,
        note:
          "query_ms measures Prisma operation time (includes queue wait for the adapter in practice). Use Postgres metrics for pool saturation."
      },
      alerts_window_hint_seconds: 300
    };
  }

  getPrometheusMetrics(): string {
    const m = this.getMetrics();
    const lines: string[] = [];

    const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/"/g, '\\"');

    lines.push("# HELP trident_debate_run_total Successful debate runs");
    lines.push("# TYPE trident_debate_run_total counter");
    lines.push(`trident_debate_run_total ${this.debateRunCount}`);

    lines.push("# HELP trident_debate_fail_422_total Evidence strict failures");
    lines.push("# TYPE trident_debate_fail_422_total counter");
    lines.push(`trident_debate_fail_422_total ${this.debateFail422Count}`);

    lines.push("# HELP trident_provider_error_total Provider-side failures recorded by API");
    lines.push("# TYPE trident_provider_error_total counter");
    lines.push(`trident_provider_error_total ${this.providerErrorCount}`);

    const dr = m.debate_run_ms as { p95: number; p99: number };
    lines.push("# HELP trident_debate_run_duration_ms_p95 Debate run wall time p95 (ms)");
    lines.push("# TYPE trident_debate_run_duration_ms_p95 gauge");
    lines.push(`trident_debate_run_duration_ms_p95 ${dr.p95}`);

    lines.push("# HELP trident_debate_run_duration_ms_p99 Debate run wall time p99 (ms)");
    lines.push("# TYPE trident_debate_run_duration_ms_p99 gauge");
    lines.push(`trident_debate_run_duration_ms_p99 ${dr.p99}`);

    const iq = m.inquiry_questions_ms as { p95: number; p99: number };
    lines.push("# HELP trident_inquiry_questions_duration_ms_p95 Inquiry questions p95 (ms)");
    lines.push("# TYPE trident_inquiry_questions_duration_ms_p95 gauge");
    lines.push(`trident_inquiry_questions_duration_ms_p95 ${iq.p95}`);

    lines.push("# HELP trident_inquiry_questions_duration_ms_p99 Inquiry questions p99 (ms)");
    lines.push("# TYPE trident_inquiry_questions_duration_ms_p99 gauge");
    lines.push(`trident_inquiry_questions_duration_ms_p99 ${iq.p99}`);

    lines.push("# HELP trident_http_responses_total HTTP responses by route and status class");
    lines.push("# TYPE trident_http_responses_total counter");
    for (const [route, row] of this.httpCounts) {
      for (const [sc, n] of row) {
        lines.push(
          `trident_http_responses_total{route="${esc(route)}",status_class="${esc(sc)}"} ${n}`
        );
      }
    }

    lines.push("# HELP trident_api_semantic_errors_total Application-level error codes");
    lines.push("# TYPE trident_api_semantic_errors_total counter");
    for (const [code, n] of this.semanticErrorCounts) {
      lines.push(`trident_api_semantic_errors_total{code="${esc(code)}"} ${n}`);
    }

    lines.push("# HELP trident_debate_position_fail_total Position-generation failure class counts");
    lines.push("# TYPE trident_debate_position_fail_total counter");
    for (const [cls, n] of this.debatePositionFailByClass) {
      lines.push(`trident_debate_position_fail_total{class="${esc(cls)}"} ${n}`);
    }

    lines.push("# HELP trident_prime_intellect_http_total Prime Intellect HTTP responses");
    lines.push("# TYPE trident_prime_intellect_http_total counter");
    for (const [st, n] of this.primeHttpByStatus) {
      lines.push(`trident_prime_intellect_http_total{http_status="${esc(st)}"} ${n}`);
    }

    lines.push("# HELP trident_prime_intellect_retry_scheduled_total Retry branches taken in Prime client");
    lines.push("# TYPE trident_prime_intellect_retry_scheduled_total counter");
    lines.push(`trident_prime_intellect_retry_scheduled_total ${this.primeRetryScheduled}`);

    lines.push("# HELP trident_prime_intellect_timeout_total Prime client timeout/aborted fetches");
    lines.push("# TYPE trident_prime_intellect_timeout_total counter");
    lines.push(`trident_prime_intellect_timeout_total ${this.primeTimeoutEvents}`);

    const dbp = (m.database as { query_ms: { p95: number; p99: number } }).query_ms;
    lines.push("# HELP trident_db_query_duration_ms_p95 Prisma operation duration p95 (ms)");
    lines.push("# TYPE trident_db_query_duration_ms_p95 gauge");
    lines.push(`trident_db_query_duration_ms_p95 ${dbp.p95}`);

    lines.push("# HELP trident_db_p1001_total Prisma P1001 (DB unreachable) events");
    lines.push("# TYPE trident_db_p1001_total counter");
    lines.push(`trident_db_p1001_total ${this.dbP1001Count}`);

    return lines.join("\n") + "\n";
  }

  reset(): void {
    this.debateRunCount = 0;
    this.debateFail422Count = 0;
    this.providerErrorCount = 0;
    this.latencySum = 0;
    this.latencyCount = 0;
    this.latencies = [];
    this.debateRunWallMs = [];
    this.inquiryQuestionsMs = [];
    this.stageLatencies.clear();
    this.httpCounts.clear();
    this.semanticErrorCounts.clear();
    this.debatePositionFailByClass.clear();
    this.primeHttpByStatus.clear();
    this.primeRetryScheduled = 0;
    this.primeTimeoutEvents = 0;
    this.primeNetworkErrors = 0;
    this.dbQueryMs = [];
    this.dbP1001Count = 0;
    this.recent5xxTimestamps = [];
    this.recentP1001Timestamps = [];
    this.recentPrimeTimeoutTimestamps = [];
  }
}

export const metricsStore = new MetricsStore();
