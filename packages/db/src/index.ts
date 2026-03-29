/**
 * Database client and utilities for Socratic Trident.
 */

import { PrismaClient } from "@prisma/client";
import { notifyDbConnectionError, notifyDbQuery } from "./query-telemetry.js";

// Singleton Prisma client instance
let prisma: PrismaClient | null = null;

/**
 * Get or create Prisma client instance.
 * Ensures single instance across the application.
 */
export function getPrismaClient(): PrismaClient {
  if (!prisma) {
    const client = new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["query", "error", "warn"] : ["error"]
    });
    client.$use(async (params, next) => {
      const t0 = Date.now();
      try {
        const result = await next(params);
        notifyDbQuery({
          durationMs: Date.now() - t0,
          model: params.model ?? "raw_sql",
          action: params.action
        });
        return result;
      } catch (e) {
        notifyDbQuery({
          durationMs: Date.now() - t0,
          model: params.model ?? "raw_sql",
          action: params.action
        });
        if (e && typeof e === "object" && "code" in e && (e as { code: string }).code === "P1001") {
          notifyDbConnectionError({
            code: "P1001",
            message: e instanceof Error ? e.message : String(e)
          });
        }
        throw e;
      }
    });
    prisma = client;
  }
  return prisma;
}

/**
 * Disconnect Prisma client.
 * Call this on application shutdown.
 */
export async function disconnectPrisma(): Promise<void> {
  if (prisma) {
    await prisma.$disconnect();
    prisma = null;
  }
}

// Re-export Prisma types
export type { Session, Artifact, Revision } from "@prisma/client";
export { PrismaClient } from "@prisma/client";

// Re-export session functions
export { createSession, getSession, updateSession, createRevision } from "./sessions.js";

export {
  setDbTelemetryListeners,
  clearDbTelemetryListeners,
  type DbQueryTelemetryEvent,
  type DbConnectionErrorEvent
} from "./query-telemetry.js";
