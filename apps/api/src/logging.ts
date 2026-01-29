/**
 * Structured logging with request IDs.
 */

import { randomBytes } from "node:crypto";
import type { FastifyRequest, FastifyReply } from "fastify";

/**
 * Generate a unique request ID.
 */
export function generateRequestId(): string {
  return randomBytes(8).toString("hex");
}

/**
 * Get request ID from request or generate new one.
 */
export function getRequestId(request: FastifyRequest): string {
  const existingId = request.headers["x-request-id"] as string | undefined;
  if (existingId) {
    return existingId;
  }
  const newId = generateRequestId();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (request as any).requestId = newId;
  return newId;
}

/**
 * Structured log entry.
 */
export interface StructuredLog {
  level: "info" | "warn" | "error" | "debug";
  requestId: string;
  message: string;
  timestamp: string;
  [key: string]: unknown;
}

/**
 * Create structured log entry.
 */
export function createLogEntry(
  level: StructuredLog["level"],
  requestId: string,
  message: string,
  metadata?: Record<string, unknown>
): StructuredLog {
  return {
    level,
    requestId,
    message,
    timestamp: new Date().toISOString(),
    ...metadata
  };
}

/**
 * Log structured entry.
 */
export function logStructured(
  logger: { info: (obj: unknown) => void; warn?: (obj: unknown) => void; error?: (obj: unknown) => void; debug?: (obj: unknown) => void } | undefined,
  entry: StructuredLog
): void {
  if (!logger || typeof logger.info !== "function") {
    // Fallback to console if logger is not available
    console.log(JSON.stringify(entry));
    return;
  }
  
  // Call the logger method directly with proper context (don't extract method)
  // Pino logger methods need 'this' context, so we must call them directly
  switch (entry.level) {
    case "error":
      if (logger.error && typeof logger.error === "function") {
        logger.error(entry);
      } else {
        logger.info(entry);
      }
      break;
    case "warn":
      if (logger.warn && typeof logger.warn === "function") {
        logger.warn(entry);
      } else {
        logger.info(entry);
      }
      break;
    case "debug":
      if (logger.debug && typeof logger.debug === "function") {
        logger.debug(entry);
      } else {
        logger.info(entry);
      }
      break;
    case "info":
    default:
      logger.info(entry);
      break;
  }
}

/**
 * Fastify hook to add request ID to all requests.
 */
export async function requestIdHook(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const requestId = getRequestId(request);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (request as any).requestId = requestId;
  reply.header("X-Request-ID", requestId);
}

/**
 * Log request start.
 */
export function logRequestStart(
  logger: { info: (obj: unknown) => void } | undefined,
  request: FastifyRequest,
  metadata?: Record<string, unknown>
): void {
  if (!logger || typeof logger.info !== "function") {
    return; // Skip logging if logger is not available
  }
  const requestId = getRequestId(request);
  const entry = createLogEntry(
    "info",
    requestId,
    "Request started",
    {
      method: request.method,
      url: request.url,
      ip: request.ip,
      userAgent: request.headers["user-agent"],
      ...metadata
    }
  );
  logStructured(logger, entry);
}

/**
 * Log request end.
 */
export function logRequestEnd(
  logger: { info: (obj: unknown) => void; warn?: (obj: unknown) => void; error?: (obj: unknown) => void; debug?: (obj: unknown) => void } | undefined,
  request: FastifyRequest,
  reply: FastifyReply,
  startTime: number,
  metadata?: Record<string, unknown>
): void {
  if (!logger || typeof logger.info !== "function") {
    return; // Skip logging if logger is not available
  }
  const requestId = getRequestId(request);
  const duration = Date.now() - startTime;
  const level = reply.statusCode >= 500 ? "error" : reply.statusCode >= 400 ? "warn" : "info";

  const entry = createLogEntry(
    level,
    requestId,
    "Request completed",
    {
      method: request.method,
      url: request.url,
      statusCode: reply.statusCode,
      durationMs: duration,
      ...metadata
    }
  );
  logStructured(logger, entry);
}
