/**
 * Unified Error Presenter Component
 * Displays structured errors with requestId surfacing
 */

import { AlertCircle, RefreshCw, ArrowLeft, Copy, Check, Clock, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { 
  type UIError, 
  UI_ERROR_CODES, 
  isEvidenceStrictFailError,
  isRateLimitError 
} from "@/lib/errors";
import { trackErrorDisplayed } from "@/lib/observability";
import { useEffect, useState, useCallback } from "react";

interface ErrorPresenterProps {
  error: UIError;
  onRetry?: () => void;
  onBack?: () => void;
  onRelaxStrictness?: () => void;
  showDetails?: boolean;
  compact?: boolean;
}

export function ErrorPresenter({
  error,
  onRetry,
  onBack,
  onRelaxStrictness,
  showDetails = false,
  compact = false,
}: ErrorPresenterProps) {
  const [copied, setCopied] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  // Track error display on mount
  useEffect(() => {
    trackErrorDisplayed(error.code);
  }, [error.code]);

  // Use specialized components for specific error types
  if (isRateLimitError(error)) {
    return (
      <RateLimitError
        requestId={error.requestId}
        retryAfter={error.details && typeof error.details === "object" && "retryAfter" in error.details
          ? Number(error.details.retryAfter)
          : undefined}
        onRetry={onRetry}
      />
    );
  }

  if (isEvidenceStrictFailError(error) && error.details && Array.isArray(error.details)) {
    return (
      <EvidenceDisciplineFailure
        violations={error.details as Array<{
          type?: string;
          message?: string;
          source_uri?: string;
          [key: string]: unknown;
        }>}
        requestId={error.requestId}
        onRetry={onRetry}
        onRelaxStrictness={onRelaxStrictness}
      />
    );
  }

  const copyErrorDetails = useCallback(() => {
    const details = {
      code: error.code,
      title: error.title,
      message: error.message,
      requestId: error.requestId,
      httpStatus: error.httpStatus,
      timestamp: new Date(error.timestamp).toISOString(),
      details: error.details,
    };
    navigator.clipboard.writeText(JSON.stringify(details, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [error]);

  // Determine variant styling
  const isDestructive = error.httpStatus && error.httpStatus >= 500;
  const isWarning = isRateLimitError(error) || error.code === UI_ERROR_CODES.CONFLICT;

  const containerClass = compact
    ? "flex items-start gap-3 p-4 rounded-lg border"
    : "flex flex-col items-center justify-center py-8 px-6 rounded-lg border";

  const borderColor = isDestructive
    ? "border-destructive/30 bg-destructive/5"
    : isWarning
    ? "border-yellow-500/30 bg-yellow-500/5"
    : "border-border bg-muted/30";

  return (
    <div 
      className={`${containerClass} ${borderColor} animate-fade-in max-w-lg w-full`}
      role="alert"
      aria-live="polite"
      data-testid="error-presenter"
      data-error-code={error.code}
    >
      <AlertCircle
        className={`${
          compact ? "h-5 w-5 mt-0.5" : "h-10 w-10 mb-4"
        } ${isDestructive ? "text-destructive" : isWarning ? "text-yellow-500" : "text-destructive"} shrink-0`}
        aria-hidden="true"
      />
      
      <div className={compact ? "flex-1" : "text-center"}>
        {/* Error Code Badge */}
        <div className={`flex items-center gap-2 ${compact ? "" : "justify-center mb-2"}`}>
          <Badge 
            variant="outline" 
            className="font-mono text-xs"
            data-testid="error-code-badge"
          >
            {error.code}
          </Badge>
          {error.httpStatus && (
            <Badge 
              variant="secondary" 
              className="font-mono text-xs"
              data-testid="http-status-badge"
            >
              HTTP {error.httpStatus}
            </Badge>
          )}
        </div>

        {/* Title and Message */}
        <h3
          className={`font-semibold ${
            compact ? "text-sm mt-1" : "text-lg mt-2"
          } text-foreground`}
          data-testid="error-title"
        >
          {error.title}
        </h3>
        <p
          className={`text-muted-foreground ${
            compact ? "text-sm mt-1" : "mt-2"
          }`}
          data-testid="error-message"
        >
          {error.message}
        </p>

        {/* Request ID */}
        {error.requestId && (
          <div 
            className={`flex items-center gap-2 text-xs text-muted-foreground ${
              compact ? "mt-2" : "mt-3 justify-center"
            }`}
            data-testid="request-id"
          >
            <Clock className="h-3 w-3" aria-hidden="true" />
            <span className="font-mono">Request ID: {error.requestId}</span>
          </div>
        )}

        {/* Timestamp */}
        <div 
          className={`text-xs text-muted-foreground/70 ${compact ? "mt-1" : "mt-2"}`}
          data-testid="error-timestamp"
        >
          {new Date(error.timestamp).toLocaleString()}
        </div>

        {/* Expandable Details */}
        {showDetails && error.details && (
          <details 
            className={`mt-3 text-left ${compact ? "" : "w-full"}`}
            open={isExpanded}
            onToggle={(e) => setIsExpanded(e.currentTarget.open)}
          >
            <summary className="text-xs text-muted-foreground cursor-pointer hover:text-foreground">
              Technical details
            </summary>
            <pre className="mt-2 text-xs font-mono bg-muted p-3 rounded overflow-x-auto max-h-48">
              {typeof error.details === "string"
                ? error.details
                : JSON.stringify(error.details, null, 2)}
            </pre>
          </details>
        )}

        {/* Actions */}
        {!compact && (
          <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
            {onBack && (
              <Button variant="outline" onClick={onBack} size="sm">
                <ArrowLeft className="h-4 w-4 mr-2" aria-hidden="true" />
                Go back
              </Button>
            )}
            {onRetry && error.recoverable && (
              <Button onClick={onRetry} size="sm">
                <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
                Try again
              </Button>
            )}
            {isEvidenceStrictFailError(error) && onRelaxStrictness && (
              <Button 
                variant="secondary" 
                onClick={onRelaxStrictness} 
                size="sm"
              >
                Relax strictness
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={copyErrorDetails}
              className="text-muted-foreground"
            >
              {copied ? (
                <Check className="h-4 w-4 mr-2" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4 mr-2" aria-hidden="true" />
              )}
              {copied ? "Copied" : "Copy details"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Evidence Discipline Failure - Dedicated 422 View
 */
interface EvidenceDisciplineFailureProps {
  violations: Array<{
    type?: string;
    message?: string;
    source_uri?: string;
    [key: string]: unknown;
  }>;
  requestId?: string | null;
  onRetry?: () => void;
  onRelaxStrictness?: () => void;
}

export function EvidenceDisciplineFailure({
  violations,
  requestId,
  onRetry,
  onRelaxStrictness,
}: EvidenceDisciplineFailureProps) {
  const [copied, setCopied] = useState(false);

  const copyViolations = useCallback(() => {
    const data = {
      type: "EVIDENCE_STRICT_FAIL",
      requestId,
      violations,
      timestamp: new Date().toISOString(),
    };
    navigator.clipboard.writeText(JSON.stringify(data, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [violations, requestId]);

  // Group violations by type
  const groupedViolations = violations.reduce((acc, v) => {
    const type = v.type || "general";
    if (!acc[type]) acc[type] = [];
    acc[type].push(v);
    return acc;
  }, {} as Record<string, typeof violations>);

  return (
    <div 
      className="max-w-2xl w-full mx-auto p-6 rounded-lg border border-destructive/30 bg-destructive/5"
      role="alert"
      aria-live="polite"
      data-testid="evidence-discipline-failure"
    >
      {/* Header */}
      <div className="flex items-start gap-4 mb-6">
        <div className="p-3 rounded-full bg-destructive/10">
          <AlertCircle className="h-6 w-6 text-destructive" aria-hidden="true" />
        </div>
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Badge 
              variant="destructive" 
              className="font-mono"
              data-testid="error-code-badge"
            >
              EVIDENCE_STRICT_FAIL
            </Badge>
            <Badge variant="secondary" className="font-mono">HTTP 422</Badge>
          </div>
          <h2 className="text-xl font-semibold text-foreground">
            Evidence Discipline Failure
          </h2>
          <p className="text-muted-foreground mt-1">
            The debate could not be completed due to evidence quality issues.
          </p>
        </div>
      </div>

      {/* Request ID */}
      {requestId && (
        <div 
          className="flex items-center gap-2 text-xs text-muted-foreground mb-4 p-2 bg-muted rounded"
          data-testid="request-id"
        >
          <Clock className="h-3 w-3" aria-hidden="true" />
          <span className="font-mono">Request ID: {requestId}</span>
        </div>
      )}

      {/* Violations List */}
      <div className="space-y-4 mb-6">
        <h3 className="font-medium text-foreground flex items-center gap-2">
          <span className="text-destructive font-bold">{violations.length}</span>
          {violations.length === 1 ? "Violation" : "Violations"} Detected
        </h3>
        
        {Object.entries(groupedViolations).map(([type, items]) => (
          <div key={type} className="border border-border rounded-lg overflow-hidden">
            <div className="px-3 py-2 bg-muted border-b border-border">
              <span className="font-mono text-sm font-medium capitalize">
                {type.replace(/_/g, " ")}
              </span>
              <Badge variant="secondary" className="ml-2 text-xs">
                {items.length}
              </Badge>
            </div>
            <ul className="divide-y divide-border">
              {items.map((violation, idx) => (
                <li 
                  key={idx} 
                  className="p-3 text-sm"
                  data-testid={`violation-item-${idx}`}
                >
                  <p className="text-foreground">
                    {violation.message || "Evidence quality issue detected"}
                  </p>
                  {violation.source_uri && (
                    <p className="text-xs text-muted-foreground mt-1 font-mono truncate">
                      Source: {violation.source_uri}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {/* Guidance Link */}
      <div className="p-4 bg-muted rounded-lg mb-6">
        <h4 className="font-medium text-foreground mb-2">What can you do?</h4>
        <ul className="space-y-2 text-sm text-muted-foreground">
          <li className="flex items-start gap-2">
            <span className="text-primary">•</span>
            <span>Review the violations above and refine your query</span>
          </li>
          <li className="flex items-start gap-2">
            <span className="text-primary">•</span>
            <span>Relax evidence strictness to allow warnings instead of failures</span>
          </li>
          <li className="flex items-start gap-2">
            <span className="text-primary">•</span>
            <span>Retry the debate with different inquiry answers</span>
          </li>
        </ul>
        <a
          href="https://docs.trident.example/evidence-discipline"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-sm text-primary hover:underline mt-3"
        >
          Learn more about evidence discipline
          <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-3">
        {onRelaxStrictness && (
          <Button 
            onClick={onRelaxStrictness}
            data-testid="relax-strictness-button"
          >
            Relax to warning mode
          </Button>
        )}
        {onRetry && (
          <Button variant="outline" onClick={onRetry} data-testid="retry-button">
            <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
            Retry debate
          </Button>
        )}
        <Button
          variant="ghost"
          onClick={copyViolations}
          className="text-muted-foreground"
        >
          {copied ? (
            <Check className="h-4 w-4 mr-2" aria-hidden="true" />
          ) : (
            <Copy className="h-4 w-4 mr-2" aria-hidden="true" />
          )}
          {copied ? "Copied" : "Copy details"}
        </Button>
      </div>
    </div>
  );
}

/**
 * Rate Limit Error - Dedicated 429 View
 */
interface RateLimitErrorProps {
  requestId?: string | null;
  retryAfter?: number;
  onRetry?: () => void;
}

export function RateLimitError({
  requestId,
  retryAfter,
  onRetry,
}: RateLimitErrorProps) {
  const [countdown, setCountdown] = useState(retryAfter || 60);

  useEffect(() => {
    if (countdown <= 0) return;
    
    const timer = setInterval(() => {
      setCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => clearInterval(timer);
  }, [countdown]);

  return (
    <div 
      className="max-w-md w-full mx-auto p-6 rounded-lg border border-yellow-500/30 bg-yellow-500/5"
      role="alert"
      aria-live="polite"
      data-testid="rate-limit-error"
    >
      <div className="flex items-start gap-4">
        <div className="p-3 rounded-full bg-yellow-500/10">
          <Clock className="h-6 w-6 text-yellow-600" aria-hidden="true" />
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1">
            <Badge 
              className="font-mono bg-yellow-500/20 text-yellow-700 border-yellow-500/30"
              data-testid="error-code-badge"
            >
              RATE_LIMITED
            </Badge>
            <Badge
              variant="secondary"
              className="font-mono"
              data-testid="http-status-badge"
            >
              HTTP 429
            </Badge>
          </div>
          <h2 className="text-lg font-semibold text-foreground">
            Too Many Requests
          </h2>
          <p className="text-muted-foreground mt-1 text-sm">
            You've made too many requests. Please wait before trying again.
          </p>

          {requestId && (
            <div 
              className="flex items-center gap-2 text-xs text-muted-foreground mt-3"
              data-testid="request-id"
            >
              <span className="font-mono">Request ID: {requestId}</span>
            </div>
          )}

          {countdown > 0 && (
            <div className="mt-4 p-3 bg-muted rounded-lg text-center">
              <p className="text-sm text-muted-foreground">Retry available in</p>
              <p className="text-2xl font-mono font-bold text-foreground">
                {countdown}s
              </p>
            </div>
          )}

          {onRetry && (
            <Button
              onClick={onRetry}
              disabled={countdown > 0}
              className="mt-4 w-full"
              data-testid="retry-button"
            >
              <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />
              {countdown > 0 ? `Wait ${countdown}s` : "Try again"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
