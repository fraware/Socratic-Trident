/**
 * Minimal Observability Hooks
 * No-op by default, can be wired to analytics/monitoring later
 */

// ============================================
// Event Types
// ============================================

export type ObservabilityEventName =
  | "run_debate_clicked"
  | "inquiry_completed"
  | "verification_failed"
  | "export_bundle_created"
  | "rate_limited"
  | "error_displayed"
  | "session_created"
  | "page_viewed";

export interface ObservabilityEventPayload {
  // Common fields
  timestamp?: number;
  sessionId?: string;
  requestId?: string;
  
  // Event-specific fields
  errorCode?: string;
  errorMessage?: string;
  verificationLevel?: string;
  exportFormat?: string;
  pageRoute?: string;
  
  // Allow additional custom fields
  [key: string]: unknown;
}

// ============================================
// Event Handler Type
// ============================================

export type EventHandler = (
  name: ObservabilityEventName,
  payload: ObservabilityEventPayload
) => void;

// ============================================
// Configurable Handler
// ============================================

let eventHandler: EventHandler | null = null;

/**
 * Configure the event handler for observability
 * Call this during app initialization to wire up analytics
 */
export function configureObservability(handler: EventHandler): void {
  eventHandler = handler;
}

/**
 * Reset the event handler (useful for testing)
 */
export function resetObservability(): void {
  eventHandler = null;
}

/**
 * Get the current event handler (useful for testing)
 */
export function getEventHandler(): EventHandler | null {
  return eventHandler;
}

// ============================================
// Track Event Function
// ============================================

/**
 * Track an observability event
 * No-op if no handler is configured
 */
export function trackEvent(
  name: ObservabilityEventName,
  payload: ObservabilityEventPayload = {}
): void {
  // Add timestamp if not present
  const enrichedPayload: ObservabilityEventPayload = {
    timestamp: Date.now(),
    ...payload,
  };
  
  // Log in development for debugging
  if (import.meta.env.DEV) {
    console.debug(`[Observability] ${name}`, enrichedPayload);
  }
  
  // Call handler if configured
  if (eventHandler) {
    try {
      eventHandler(name, enrichedPayload);
    } catch (error) {
      // Silently fail - observability should never break the app
      console.warn("[Observability] Event handler error:", error);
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
  errorMessage: string,
  requestId?: string
): void {
  trackEvent("verification_failed", {
    sessionId,
    errorMessage,
    requestId,
  });
}

export function trackExportCreated(
  sessionId: string,
  format: "json" | "markdown" | "zip"
): void {
  trackEvent("export_bundle_created", {
    sessionId,
    exportFormat: format,
  });
}

export function trackRateLimited(requestId?: string): void {
  trackEvent("rate_limited", { requestId });
}

export function trackErrorDisplayed(
  errorCode: string,
  errorMessage: string,
  requestId?: string
): void {
  trackEvent("error_displayed", {
    errorCode,
    errorMessage,
    requestId,
  });
}

export function trackPageViewed(pageRoute: string, sessionId?: string): void {
  trackEvent("page_viewed", {
    pageRoute,
    sessionId,
  });
}
