/**
 * Bearer token authentication middleware for the API.
 */

import type { FastifyRequest, FastifyReply } from "fastify";
import { getPrismaClient } from "@trident/db";

/**
 * Auth configuration.
 */
export interface AuthConfig {
  enabled: boolean;
  tokens: string[];
}

/**
 * Get auth config from environment.
 */
export function getAuthConfig(): AuthConfig {
  const enabled = process.env.AUTH_ENABLED === "true";
  const tokensEnv = process.env.AUTH_TOKENS || "";
  const tokens = tokensEnv
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t.length > 0);

  return {
    enabled,
    tokens
  };
}

/**
 * Extract Bearer token from Authorization header.
 */
function extractBearerToken(request: FastifyRequest): string | null {
  const authHeader = request.headers.authorization;
  if (!authHeader) {
    return null;
  }

  const parts = authHeader.split(" ");
  if (parts.length !== 2 || parts[0] !== "Bearer") {
    return null;
  }

  return parts[1] || null;
}

/**
 * Validate token against environment list.
 */
async function validateTokenFromEnv(token: string, config: AuthConfig): Promise<boolean> {
  return config.tokens.includes(token);
}

/**
 * Validate token against database (if tokens table exists).
 */
async function validateTokenFromDb(_token: string): Promise<boolean> {
  try {
    const _prisma = getPrismaClient();
    void _prisma;
    // Check if tokens table exists (future enhancement)
    // For now, return false to fall back to env tokens
    return false;
  } catch {
    return false;
  }
}

/**
 * Validate token.
 */
async function validateToken(token: string, config: AuthConfig): Promise<boolean> {
  // First check environment tokens
  const envValid = await validateTokenFromEnv(token, config);
  if (envValid) {
    return true;
  }

  // Then check database (if implemented)
  const dbValid = await validateTokenFromDb(token);
  return dbValid;
}

/**
 * Auth middleware.
 */
export async function authMiddleware(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const config = getAuthConfig();

  // Skip auth if disabled (dev mode)
  if (!config.enabled) {
    return;
  }

  // Skip auth for OPTIONS requests (CORS preflight)
  if (request.method === "OPTIONS") {
    return;
  }

  const pathOnly = request.url.split("?")[0] || request.url;
  if (pathOnly === "/health" || pathOnly === "/health/ready" || pathOnly === "/metrics") {
    return;
  }

  const token = extractBearerToken(request);

  if (!token) {
    reply.code(401).send({
      error: "Unauthorized",
      message: "Missing or invalid Authorization header. Expected: Bearer <token>"
    });
    return;
  }

  const isValid = await validateToken(token, config);

  if (!isValid) {
    reply.code(401).send({
      error: "Unauthorized",
      message: "Invalid authentication token"
    });
    return;
  }

  // Store token in request for logging
   
  (request as any).authToken = token.substring(0, 8) + "...";
}
