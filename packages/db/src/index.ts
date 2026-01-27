/**
 * Database client and utilities for Socratic Trident.
 */

import { PrismaClient } from "@prisma/client";

// Singleton Prisma client instance
let prisma: PrismaClient | null = null;

/**
 * Get or create Prisma client instance.
 * Ensures single instance across the application.
 */
export function getPrismaClient(): PrismaClient {
  if (!prisma) {
    prisma = new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["query", "error", "warn"] : ["error"]
    });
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
export { createSession, getSession, updateSession } from "./sessions.js";
