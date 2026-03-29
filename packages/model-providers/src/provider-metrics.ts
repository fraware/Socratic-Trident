/**
 * Optional telemetry hooks for model providers (no-op unless API registers a sink).
 */

export type PrimeIntellectRequestTelemetry = {
  /** HTTP status, or 0 if the request failed before a status (e.g. timeout). */
  httpStatus: number;
  /** 0-based attempt index within requestWithRetries. */
  attempt: number;
  errorKind?: "timeout" | "network" | "other";
};

export type PrimeIntellectRetryTelemetry = {
  /** Attempt index after a failed attempt when a retry will be scheduled. */
  previousAttempt: number;
};

type PrimeRequestSink = (_event: PrimeIntellectRequestTelemetry) => void;
type PrimeRetrySink = (_event: PrimeIntellectRetryTelemetry) => void;

let primeRequestSink: PrimeRequestSink | undefined;
let primeRetrySink: PrimeRetrySink | undefined;

export function setPrimeIntellectTelemetrySinks(sinks: {
  onRequest?: PrimeRequestSink;
  onRetryScheduled?: PrimeRetrySink;
}): void {
  primeRequestSink = sinks.onRequest;
  primeRetrySink = sinks.onRetryScheduled;
}

export function clearPrimeIntellectTelemetrySinks(): void {
  primeRequestSink = undefined;
  primeRetrySink = undefined;
}

export function notifyPrimeIntellectRequest(event: PrimeIntellectRequestTelemetry): void {
  primeRequestSink?.(event);
}

export function notifyPrimeIntellectRetryScheduled(event: PrimeIntellectRetryTelemetry): void {
  primeRetrySink?.(event);
}
