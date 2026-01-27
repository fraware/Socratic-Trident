/**
 * Privacy-Safe Observability System
 * 
 * Safe-by-default: No PII, no debate content, strict allowlists
 * 
 * Architecture:
 * - Adapter pattern: routes to console in dev, provided sink in prod
 * - Strict allowlists: only approved event names and payload keys
 * - Automatic redaction: removes PII and debate content
 * - Correlation IDs: X-Request-ID (always), session_id (policy-controlled)
 * 
 * Configuration:
 * - Build-time: VITE_ENABLE_OBSERVABILITY=true|false
 * - Runtime: configureObservability() with custom sink
 */

import { getLastRequestId } from "./api";

// ============================================
// Configuration
// ============================================

/**
 * Enable observability at build time
 * Default: false (safe-by-default)
 * Set VITE_ENABLE_OBSERVABILITY=true to enable
 */
export const ENABLE_OBSERVABILITY: boolean =
  import.meta.env.VITE_ENABLE_OBSERVABILITY === "true";

/**
 * Allow session_id in events (policy-controlled)
 * Default: false (safe-by-default)
 * Set VITE_OBSERVABILITY_ALLOW_SESSION_ID=true to enable
 */
export const ALLOW_SESSION_ID: boolean =
  import.meta.env.VITE_OBSERVABILITY_ALLOW_SESSION_ID === "true";

/**
 * Observability mode
 * - "disabled": No events tracked
 * - "console": Events logged to console (development)
 * - "sink": Events sent to configured sink (production)
 */
export type ObservabilityMode = "disabled" | "console" | "sink";

// ============================================
// Strict Allowlists
// ============================================

/**
 * Allowed event names (strict allowlist)
 * Only these events can be tracked
 */
export const ALLOWED_EVENT_NAMES = [
  "run_debate_clicked",
  "inquiry_completed",
  "verification_failed",
  "export_bundle_created",
  "rate_limited",
  "error_displayed",
  "session_created",
  "page_viewed",
] as const;

export type ObservabilityEventName = typeof ALLOWED_EVENT_NAMES[number];

/**
 * Allowed payload keys by event (strict allowlist)
 * Only these keys are allowed in event payloads
 * 
 * Keys are categorized:
 * - "common": Available for all events
 * - Event-specific: Only for that event
 */
const ALLOWED_PAYLOAD_KEYS: Record<ObservabilityEventName, readonly string[]> = {
  // Common keys (available for all events)
  run_debate_clicked: ["timestamp", "requestId", "sessionId"],
  inquiry_completed: ["timestamp", "requestId", "sessionId", "questionCount"],
  verification_failed: ["timestamp", "requestId", "sessionId", "errorCode", "verificationLevel"],
  export_bundle_created: ["timestamp", "requestId", "sessionId", "exportFormat"],
  rate_limited: ["timestamp", "requestId"],
  error_displayed: ["timestamp", "requestId", "errorCode"],
  session_created: ["timestamp", "requestId", "sessionId"],
  page_viewed: ["timestamp", "requestId", "sessionId", "pageRoute"],
} as const;

/**
 * Keys that are NEVER allowed (safety check)
 * These are automatically redacted even if in allowlist
 */
const FORBIDDEN_KEYS = [
  // PII
  "email",
  "name",
  "username",
  "userId",
  "user_id",
  "ip",
  "ipAddress",
  "ip_address",
  // Debate content
  "query",
  "question",
  "answer",
  "position",
  "argument",
  "synthesis",
  "evidence",
  "bundle",
  "receipt",
  "content",
  "text",
  "message", // Error messages may contain content
  "errorMessage", // Error messages may contain content
  // Sensitive
  "token",
  "auth",
  "password",
  "secret",
  "key",
] as const;

// ============================================
// Event Payload Types
// ============================================

/**
 * Base event payload (only allowed keys)
 */
export interface ObservabilityEventPayload {
  timestamp?: number;
  requestId?: string;
  sessionId?: string;
  
  // Event-specific fields (strictly typed)
  questionCount?: number;
  errorCode?: string;
  verificationLevel?: string;
  exportFormat?: string;
  pageRoute?: string;
}

// ============================================
// Event Sink Interface
// ============================================

/**
 * Event sink interface for production analytics
 * Implement this to send events to your analytics service
 */
export interface EventSink {
  /**
   * Send an event to the analytics service
   * @param name - Event name (already validated)
   * @param payload - Event payload (already sanitized)
   */
  send(name: ObservabilityEventName, payload: ObservabilityEventPayload): void | Promise<void>;
}

// ============================================
// Redaction Utilities
// ============================================

/**
 * Explicitly allowed keys that might match forbidden patterns but are safe
 * These override the forbidden key check
 */
const ALLOWED_KEYS_WHITELIST = [
  "errorCode", // Contains "error" but is safe (code, not message)
  "requestId", // Contains "id" but is safe (correlation ID, not user ID)
] as const;

/**
 * Check if a key is forbidden (contains PII or content)
 * 
 * Strategy:
 * 1. Check explicit whitelist first (allows "errorCode", "requestId", etc.)
 * 2. Check exact matches against forbidden list
 * 3. Check common forbidden patterns
 * 
 * This ensures "errorCode" is allowed but "errorMessage" is blocked
 */
function isForbiddenKey(key: string): boolean {
  // Explicitly allowed keys override forbidden check
  if (ALLOWED_KEYS_WHITELIST.includes(key as any)) {
    return false;
  }
  
  const lowerKey = key.toLowerCase();
  
  // Check exact matches
  if (FORBIDDEN_KEYS.some((forbidden) => lowerKey === forbidden.toLowerCase())) {
    return true;
  }
  
  // Check common forbidden patterns (exact known variations)
  const forbiddenPatterns = [
    /^error(message|msg|text|detail|body)/i,
    /^user(name|id|email|_id)/i,
    /^ip(address|addr|_address)?$/i,
    /(message|msg|text|content|body|detail)$/i,
  ];
  
  if (forbiddenPatterns.some((pattern) => pattern.test(lowerKey))) {
    return true;
  }
  
  return false;
}

/**
 * Redact a payload to only include allowed keys
 * Removes forbidden keys and validates against allowlist
 * 
 * Safety: Even if a key is in the allowlist, if it's forbidden (PII/content), it's redacted
 */
function redactPayload(
  eventName: ObservabilityEventName,
  payload: Record<string, unknown>
): ObservabilityEventPayload {
  const allowedKeys = ALLOWED_PAYLOAD_KEYS[eventName];
  const redacted: ObservabilityEventPayload = {};
  
  // First, filter payload to only include allowed keys
  const filteredPayload: Record<string, unknown> = {};
  for (const key of allowedKeys) {
    if (key in payload) {
      filteredPayload[key] = payload[key];
    }
  }
  
  // Then, process each allowed key (with forbidden key check as safety net)
  for (const key of allowedKeys) {
    // Safety check: skip if key is explicitly forbidden (even if in allowlist)
    // This prevents accidental inclusion of forbidden keys in allowlist
    if (isForbiddenKey(key)) {
      continue;
    }
    
    // Only include if present in filtered payload
    if (key in filteredPayload) {
      const value = filteredPayload[key];
      
      // Additional safety: redact if value looks like content
      // Exception: pageRoute can be longer (it's just a path, not content)
      if (typeof value === "string" && value.length > 100 && key !== "pageRoute") {
        // Long strings might be content - redact
        continue;
      }
      
      // Type-safe assignment
      if (key === "timestamp" && typeof value === "number") {
        redacted.timestamp = value;
      } else if (key === "requestId" && typeof value === "string") {
        redacted.requestId = value;
      } else if (key === "sessionId" && typeof value === "string") {
        // Only include sessionId if policy allows
        if (ALLOW_SESSION_ID) {
          redacted.sessionId = value;
        }
      } else if (key === "questionCount" && typeof value === "number") {
        redacted.questionCount = value;
      } else if (key === "errorCode" && typeof value === "string") {
        redacted.errorCode = value;
      } else if (key === "verificationLevel" && typeof value === "string") {
        redacted.verificationLevel = value;
      } else if (key === "exportFormat" && typeof value === "string") {
        redacted.exportFormat = value;
      } else if (key === "pageRoute" && typeof value === "string") {
        redacted.pageRoute = value;
      }
    }
  }
  
  return redacted;
}

/**
 * Enrich payload with correlation IDs
 */
function enrichPayload(payload: ObservabilityEventPayload): ObservabilityEventPayload {
  const enriched: ObservabilityEventPayload = {
    ...payload,
    timestamp: payload.timestamp || Date.now(),
  };
  
  // Always include X-Request-ID if available
  const requestId = getLastRequestId();
  if (requestId) {
    enriched.requestId = requestId;
  }
  
  // Include session_id only if policy allows
  if (ALLOW_SESSION_ID && payload.sessionId) {
    enriched.sessionId = payload.sessionId;
  } else if (payload.sessionId) {
    // Remove sessionId if policy doesn't allow
    delete enriched.sessionId;
  }
  
  return enriched;
}

// ============================================
// Adapter Implementation
// ============================================

/**
 * Console sink (development)
 * Always logs to console for easy debugging
 */
class ConsoleSink implements EventSink {
  send(name: ObservabilityEventName, payload: ObservabilityEventPayload): void {
    console.debug(`[Observability] ${name}`, payload);
  }
}

/**
 * Null sink (disabled)
 */
class NullSink implements EventSink {
  send(): void {
    // No-op
  }
}

// ============================================
// Global State
// ============================================

let eventSink: EventSink | null = null;
let observabilityMode: ObservabilityMode = "disabled";

/**
 * Initialize observability system
 * Called automatically, but can be called manually to reconfigure
 */
function initializeObservability(): void {
  if (!ENABLE_OBSERVABILITY) {
    observabilityMode = "disabled";
    eventSink = new NullSink();
    return;
  }
  
  // In development, always use console sink (for debugging)
  if (import.meta.env.DEV) {
    observabilityMode = "console";
    eventSink = new ConsoleSink();
  } else {
    // In production, use configured sink (if any), otherwise disabled
    // Note: sink must be configured via configureObservability() before use
    if (eventSink && !(eventSink instanceof NullSink) && !(eventSink instanceof ConsoleSink)) {
      observabilityMode = "sink";
    } else {
      observabilityMode = "disabled";
      eventSink = new NullSink();
    }
  }
}

// Initialize on module load
initializeObservability();

// ============================================
// Public API
// ============================================

/**
 * Configure a custom event sink for production
 * Call this during app initialization to wire up analytics
 * 
 * @param sink - Event sink implementation
 * 
 * @example
 * ```typescript
 * import { configureObservability } from "@/lib/observability";
 * 
 * configureObservability({
 *   send: async (name, payload) => {
 *     await fetch("/api/analytics", {
 *       method: "POST",
 *       body: JSON.stringify({ name, payload }),
 *     });
 *   },
 * });
 * ```
 */
export function configureObservability(sink: EventSink): void {
  if (!ENABLE_OBSERVABILITY) {
    if (import.meta.env.DEV) {
      console.warn("[Observability] Observability is disabled at build time. Set VITE_ENABLE_OBSERVABILITY=true to enable.");
    }
    return;
  }
  
  // In development, always use console (sink parameter is ignored for simplicity)
  // In production, use the provided sink
  if (import.meta.env.DEV) {
    // In dev, we always use console sink regardless of what's passed
    // This ensures easy debugging without needing to configure anything
    observabilityMode = "console";
    eventSink = new ConsoleSink();
  } else {
    // In production, use the provided sink
    eventSink = sink;
    observabilityMode = "sink";
  }
}

/**
 * Reset observability (useful for testing)
 */
export function resetObservability(): void {
  initializeObservability();
}

/**
 * Get current observability mode
 */
export function getObservabilityMode(): ObservabilityMode {
  return observabilityMode;
}

/**
 * Get current event sink (useful for testing)
 */
export function getEventSink(): EventSink | null {
  return eventSink;
}

// ============================================
// Track Event Function
// ============================================

/**
 * Track an observability event
 * 
 * Safety guarantees:
 * - Event name must be in allowlist
 * - Payload keys must be in allowlist for that event
 * - Forbidden keys (PII, content) are automatically redacted
 * - Session ID only included if policy allows
 * - Request ID always included if available
 * 
 * @param name - Event name (must be in ALLOWED_EVENT_NAMES)
 * @param payload - Event payload (will be redacted and validated)
 * 
 * @throws Error if event name is not in allowlist
 */
export function trackEvent(
  name: string,
  payload: Record<string, unknown> = {}
): void {
  // Validate event name
  if (!ALLOWED_EVENT_NAMES.includes(name as ObservabilityEventName)) {
    if (import.meta.env.DEV) {
      console.warn(`[Observability] Event name "${name}" is not in allowlist. Allowed: ${ALLOWED_EVENT_NAMES.join(", ")}`);
    }
    return; // Silently ignore in production
  }
  
  const eventName = name as ObservabilityEventName;
  
  // Redact payload (remove forbidden keys, validate allowlist)
  const redacted = redactPayload(eventName, payload);
  
  // Enrich with correlation IDs
  const enriched = enrichPayload(redacted);
  
  // Send to sink
  if (eventSink) {
    try {
      eventSink.send(eventName, enriched);
    } catch (error) {
      // Silently fail - observability should never break the app
      if (import.meta.env.DEV) {
        console.warn("[Observability] Event sink error:", error);
      }
    }
  }
}

// ============================================
// Convenience Functions
// ============================================

export function trackDebateClicked(sessionId: string): void {
  trackEvent("run_debate_clicked", { sessionId });
}

export function trackInquiryCompleted(sessionId: string, questionCount: number): void {
  trackEvent("inquiry_completed", { sessionId, questionCount });
}

export function trackVerificationFailed(
  sessionId: string,
  errorCode: string,
  verificationLevel?: string
): void {
  trackEvent("verification_failed", {
    sessionId,
    errorCode, // Only error code, not error message (may contain content)
    verificationLevel,
  });
}

export function trackExportCreated(
  sessionId: string,
  format: "json" | "html" | "txt" | "zip"
): void {
  trackEvent("export_bundle_created", {
    sessionId,
    exportFormat: format,
  });
}

export function trackRateLimited(): void {
  trackEvent("rate_limited", {});
}

export function trackErrorDisplayed(errorCode: string): void {
  trackEvent("error_displayed", {
    errorCode, // Only error code, not error message (may contain content)
  });
}

export function trackPageViewed(pageRoute: string, sessionId?: string): void {
  trackEvent("page_viewed", {
    pageRoute,
    sessionId,
  });
}

export function trackSessionCreated(sessionId: string): void {
  trackEvent("session_created", {
    sessionId,
  });
}
