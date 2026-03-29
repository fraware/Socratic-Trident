/**
 * Registers cross-package telemetry sinks onto the API metrics store.
 */

import { setPrimeIntellectTelemetrySinks } from "@trident/model-providers";
import { setDbTelemetryListeners } from "@trident/db";
import { metricsStore } from "./metrics.js";

export function registerObservabilitySinks(): void {
  setPrimeIntellectTelemetrySinks({
    onRequest: (ev) => {
      const base = { httpStatus: ev.httpStatus, attempt: ev.attempt };
      if (ev.errorKind) {
        metricsStore.recordPrimeRequest({ ...base, errorKind: ev.errorKind });
      } else {
        metricsStore.recordPrimeRequest(base);
      }
    },
    onRetryScheduled: () => {
      metricsStore.recordPrimeRetryScheduled();
    }
  });

  setDbTelemetryListeners({
    onQuery: (ev) => {
      metricsStore.recordDbQueryDuration(ev.durationMs);
    },
    onConnectionError: (ev) => {
      if (ev.code === "P1001") {
        metricsStore.recordDbP1001();
      }
    }
  });
}
