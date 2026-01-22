/**
 * Rate limiting middleware.
 */

import type { FastifyRequest, FastifyReply } from "fastify";

/**
 * Rate limit store entry.
 */
interface RateLimitEntry {
  count: number;
  resetAt: number;
}

/**
 * In-memory rate limit store (per IP).
 */
class RateLimitStore {
  private store = new Map<string, RateLimitEntry>();
  private cleanupInterval: NodeJS.Timeout | null = null;

  constructor() {
    // Cleanup expired entries every minute
    this.cleanupInterval = setInterval(() => {
      const now = Date.now();
      for (const [key, entry] of this.store.entries()) {
        if (entry.resetAt < now) {
          this.store.delete(key);
        }
      }
    }, 60000);
  }

  /**
   * Check if IP is rate limited.
   */
  checkLimit(ip: string, maxRequests: number, windowMs: number): { allowed: boolean; remaining: number; resetAt: number } {
    const now = Date.now();
    const entry = this.store.get(ip);

    if (!entry || entry.resetAt < now) {
      // Create new entry
      const newEntry: RateLimitEntry = {
        count: 1,
        resetAt: now + windowMs
      };
      this.store.set(ip, newEntry);
      return {
        allowed: true,
        remaining: maxRequests - 1,
        resetAt: newEntry.resetAt
      };
    }

    if (entry.count >= maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        resetAt: entry.resetAt
      };
    }

    // Increment count
    entry.count++;
    this.store.set(ip, entry);

    return {
      allowed: true,
      remaining: maxRequests - entry.count,
      resetAt: entry.resetAt
    };
  }

  /**
   * Cleanup (for testing).
   */
  cleanup(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    this.store.clear();
  }
}

// Singleton instance
const rateLimitStore = new RateLimitStore();

/**
 * Get client IP from request.
 */
function getClientIp(request: FastifyRequest): string {
  // Check X-Forwarded-For header (for proxies)
  const forwarded = request.headers["x-forwarded-for"] as string | undefined;
  if (forwarded) {
    const firstIp = forwarded.split(",")[0];
    return firstIp ? firstIp.trim() : request.ip;
  }
  return request.ip;
}

/**
 * Rate limit configuration.
 */
export interface RateLimitConfig {
  maxRequests: number;
  windowMs: number;
  enabled: boolean;
}

/**
 * Get rate limit config from environment.
 */
export function getRateLimitConfig(): RateLimitConfig {
  const enabled = process.env.RATE_LIMIT_ENABLED !== "false"; // Default enabled
  const maxRequests = Number(process.env.RATE_LIMIT_MAX_REQUESTS || "100");
  const windowMs = Number(process.env.RATE_LIMIT_WINDOW_MS || "60000"); // 1 minute default

  return {
    enabled,
    maxRequests,
    windowMs
  };
}

/**
 * Rate limit middleware.
 */
export async function rateLimitMiddleware(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const config = getRateLimitConfig();

  if (!config.enabled) {
    return;
  }

  const ip = getClientIp(request);
  const result = rateLimitStore.checkLimit(ip, config.maxRequests, config.windowMs);

  // Set rate limit headers
  reply.header("X-RateLimit-Limit", config.maxRequests.toString());
  reply.header("X-RateLimit-Remaining", result.remaining.toString());
  reply.header("X-RateLimit-Reset", new Date(result.resetAt).toISOString());

  if (!result.allowed) {
    reply.code(429).send({
      error: "Rate limit exceeded",
      message: `Too many requests. Limit: ${config.maxRequests} per ${config.windowMs / 1000} seconds`,
      retryAfter: Math.ceil((result.resetAt - Date.now()) / 1000)
    });
    return;
  }
}

/**
 * Cleanup rate limit store (for testing).
 */
export function cleanupRateLimit(): void {
  rateLimitStore.cleanup();
}
