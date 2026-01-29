/**
 * Legacy Error State Components
 * These are preserved for backward compatibility.
 * New code should use ErrorPresenter from @/components/ErrorPresenter
 */

import { AlertCircle, RefreshCw, ArrowLeft, Clock, Copy, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { isApiError, type ApiError } from "@/lib/types";
import { createUIError, type UIError } from "@/lib/errors";
import { ErrorPresenter } from "@/components/ErrorPresenter";
import { useState, useCallback } from "react";
import { getLastRequestId } from "@/lib/api";

interface ErrorStateProps {
  title?: string;
  message: string;
  details?: unknown;
  onRetry?: () => void;
  onBack?: () => void;
  variant?: "default" | "inline" | "destructive";
  requestId?: string | null;
}

export function ErrorState({
  title = "Something went wrong",
  message,
  details,
  onRetry,
  onBack,
  variant = "default",
  requestId,
}: ErrorStateProps) {
  const [copied, setCopied] = useState(false);
  const isInline = variant === "inline";
  const isDestructive = variant === "destructive";

  // Get request ID from API if not provided
  const displayRequestId = requestId ?? getLastRequestId();

  const copyDetails = useCallback(() => {
    const data = {
      title,
      message,
      details,
      requestId: displayRequestId,
      timestamp: new Date().toISOString(),
    };
    navigator.clipboard.writeText(JSON.stringify(data, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [title, message, details, displayRequestId]);

  const containerClass = isInline
    ? "flex items-start gap-3 p-4 bg-destructive/10 border border-destructive/20 rounded-lg"
    : isDestructive
    ? "flex flex-col items-center justify-center py-12 px-6 bg-destructive/5 border border-destructive/20 rounded-lg"
    : "flex flex-col items-center justify-center py-12 px-6";

  return (
    <div 
      className={`${containerClass} animate-fade-in`}
      role="alert"
      aria-live="polite"
      data-testid="error-state"
    >
      <AlertCircle
        className={`${
          isInline ? "h-5 w-5 mt-0.5" : "h-10 w-10 mb-4"
        } text-destructive shrink-0`}
        aria-hidden="true"
      />
      <div className={isInline ? "flex-1" : "text-center max-w-md"}>
        <h3
          className={`font-semibold ${
            isInline ? "text-sm" : "text-lg mb-2"
          } text-foreground`}
          data-testid="error-title"
        >
          {title}
        </h3>
        <p
          className={`text-muted-foreground ${
            isInline ? "text-sm mt-1" : "mb-4"
          }`}
          data-testid="error-message"
        >
          {message}
        </p>

        {/* Request ID Display */}
        {displayRequestId && !isInline && (
          <div 
            className="flex items-center justify-center gap-2 text-xs text-muted-foreground mb-3"
            data-testid="request-id"
          >
            <Clock className="h-3 w-3" aria-hidden="true" />
            <span className="font-mono">Request ID: {displayRequestId}</span>
          </div>
        )}

        {details && (
          <details className="mt-3 text-left">
            <summary className="text-xs text-muted-foreground cursor-pointer hover:text-foreground">
              Technical details
            </summary>
            <pre className="mt-2 text-xs font-mono bg-muted p-3 rounded overflow-x-auto">
              {typeof details === "string"
                ? details
                : JSON.stringify(details, null, 2)}
            </pre>
          </details>
        )}
        {(onRetry || onBack) && !isInline && (
          <div className="flex items-center justify-center gap-3 mt-4">
            {onBack && (
              <Button variant="outline" onClick={onBack} size="sm">
                <ArrowLeft className="h-4 w-4 mr-2" aria-hidden="true" />
                Go back
              </Button>
            )}
            {onRetry && (
              <Button onClick={onRetry} size="sm">
                <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
                Try again
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={copyDetails}
              className="text-muted-foreground"
            >
              {copied ? (
                <Check className="h-4 w-4 mr-2" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4 mr-2" aria-hidden="true" />
              )}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

export function ApiErrorState({
  error,
  onRetry,
  onBack,
}: {
  error: unknown;
  onRetry?: () => void;
  onBack?: () => void;
}) {
  // Extract request ID from error if available, otherwise use last request ID
  let requestId: string | null = null;
  if (
    typeof error === "object" &&
    error !== null &&
    "requestId" in error
  ) {
    requestId = (error as { requestId?: string | null }).requestId || null;
  }
  if (!requestId) {
    requestId = getLastRequestId();
  }
  
  // Convert to UIError for unified handling
  const uiError = createUIError(error, requestId);
  
  // Use new ErrorPresenter for structured display
  return (
    <ErrorPresenter
      error={uiError}
      onRetry={onRetry}
      onBack={onBack}
      showDetails
    />
  );
}
