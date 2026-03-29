/**
 * Optional query / connection telemetry for Prisma (no-op unless a listener is registered).
 */

export type DbQueryTelemetryEvent = {
  durationMs: number;
  model: string;
  action: string;
};

export type DbConnectionErrorEvent = {
  code: string;
  message: string;
};

type QueryListener = (_event: DbQueryTelemetryEvent) => void;
type ConnectionListener = (_event: DbConnectionErrorEvent) => void;

let queryListener: QueryListener | undefined;
let connectionErrorListener: ConnectionListener | undefined;

export function setDbTelemetryListeners(listeners: {
  onQuery?: QueryListener;
  onConnectionError?: ConnectionListener;
}): void {
  queryListener = listeners.onQuery;
  connectionErrorListener = listeners.onConnectionError;
}

export function clearDbTelemetryListeners(): void {
  queryListener = undefined;
  connectionErrorListener = undefined;
}

export function notifyDbQuery(event: DbQueryTelemetryEvent): void {
  queryListener?.(event);
}

export function notifyDbConnectionError(event: DbConnectionErrorEvent): void {
  connectionErrorListener?.(event);
}
