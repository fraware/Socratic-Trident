/**
 * Metrics collection for operational monitoring.
 */

/**
 * Metrics store.
 */
class MetricsStore {
  private debateRunCount = 0;
  private debateFail422Count = 0;
  private providerErrorCount = 0;
  private latencySum = 0;
  private latencyCount = 0;
  private latencies: number[] = [];

  /**
   * Increment debate run count.
   */
  incrementDebateRun(): void {
    this.debateRunCount++;
  }

  /**
   * Increment debate fail 422 count.
   */
  incrementDebateFail422(): void {
    this.debateFail422Count++;
  }

  /**
   * Increment provider error count.
   */
  incrementProviderError(): void {
    this.providerErrorCount++;
  }

  /**
   * Record latency.
   */
  recordLatency(ms: number): void {
    this.latencySum += ms;
    this.latencyCount++;
    this.latencies.push(ms);

    // Keep only last 1000 latencies for percentile calculation
    if (this.latencies.length > 1000) {
      this.latencies.shift();
    }
  }

  /**
   * Get current metrics.
   */
  getMetrics(): {
    debate_run_count: number;
    debate_fail_422_count: number;
    provider_error_count: number;
    avg_latency_ms: number;
    p50_latency_ms: number;
    p95_latency_ms: number;
    p99_latency_ms: number;
  } {
    const sortedLatencies = [...this.latencies].sort((a, b) => a - b);
    const p50 = sortedLatencies.length > 0
      ? sortedLatencies[Math.floor(sortedLatencies.length * 0.5)]
      : 0;
    const p95 = sortedLatencies.length > 0
      ? sortedLatencies[Math.floor(sortedLatencies.length * 0.95)]
      : 0;
    const p99 = sortedLatencies.length > 0
      ? sortedLatencies[Math.floor(sortedLatencies.length * 0.99)]
      : 0;

    return {
      debate_run_count: this.debateRunCount,
      debate_fail_422_count: this.debateFail422Count,
      provider_error_count: this.providerErrorCount,
      avg_latency_ms: this.latencyCount > 0 ? Math.round(this.latencySum / this.latencyCount) : 0,
      p50_latency_ms: Math.round(p50 ?? 0),
      p95_latency_ms: Math.round(p95 ?? 0),
      p99_latency_ms: Math.round(p99 ?? 0)
    };
  }

  /**
   * Get Prometheus-style metrics.
   */
  getPrometheusMetrics(): string {
    const metrics = this.getMetrics();
    return `# HELP debate_run_count Total number of debate runs
# TYPE debate_run_count counter
debate_run_count ${metrics.debate_run_count}

# HELP debate_fail_422_count Total number of 422 failures
# TYPE debate_fail_422_count counter
debate_fail_422_count ${metrics.debate_fail_422_count}

# HELP provider_error_count Total number of provider errors
# TYPE provider_error_count counter
provider_error_count ${metrics.provider_error_count}

# HELP avg_latency_ms Average request latency in milliseconds
# TYPE avg_latency_ms gauge
avg_latency_ms ${metrics.avg_latency_ms}

# HELP p50_latency_ms 50th percentile latency in milliseconds
# TYPE p50_latency_ms gauge
p50_latency_ms ${metrics.p50_latency_ms}

# HELP p95_latency_ms 95th percentile latency in milliseconds
# TYPE p95_latency_ms gauge
p95_latency_ms ${metrics.p95_latency_ms}

# HELP p99_latency_ms 99th percentile latency in milliseconds
# TYPE p99_latency_ms gauge
p99_latency_ms ${metrics.p99_latency_ms}
`;
  }

  /**
   * Reset metrics (for testing).
   */
  reset(): void {
    this.debateRunCount = 0;
    this.debateFail422Count = 0;
    this.providerErrorCount = 0;
    this.latencySum = 0;
    this.latencyCount = 0;
    this.latencies = [];
  }
}

// Singleton instance
export const metricsStore = new MetricsStore();
