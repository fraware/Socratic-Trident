/**
 * Compatibility Banner
 * Displays version compatibility warnings/blocks with actionable guidance
 */

import { useState } from "react";
import { AlertTriangle, XCircle, ChevronDown, ChevronUp, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CompatibilityResult } from "@/lib/config";

interface CompatibilityBannerProps {
  result: CompatibilityResult;
  onDismiss?: () => void;
}

export function CompatibilityBanner({ result, onDismiss }: CompatibilityBannerProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  if (result.level === "ok") {
    return null;
  }

  const isBlocking = result.level === "block";

  return (
    <div
      role="alert"
      aria-live="assertive"
      className={`rounded-lg border-2 p-4 ${
        isBlocking
          ? "bg-destructive/10 border-destructive text-destructive"
          : "bg-warning/10 border-warning text-warning-foreground"
      }`}
    >
      {/* Header */}
      <div className="flex items-start gap-3">
        {isBlocking ? (
          <XCircle className="h-5 w-5 mt-0.5 flex-shrink-0" aria-hidden="true" />
        ) : (
          <AlertTriangle className="h-5 w-5 mt-0.5 flex-shrink-0" aria-hidden="true" />
        )}

        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-base">
            {isBlocking ? "Incompatible API Version" : "Version Compatibility Warning"}
          </h3>
          <p className="text-sm mt-1 opacity-90">
            {isBlocking
              ? "The backend API version is incompatible with this UI. Debate results cannot be displayed."
              : "The backend API version differs from expected. Some features may not work correctly."}
          </p>

          {/* Reasons summary (always visible) */}
          <ul className="mt-2 text-sm space-y-1">
            {result.reasons.slice(0, isExpanded ? undefined : 2).map((reason, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="opacity-60">•</span>
                <span>{reason}</span>
              </li>
            ))}
          </ul>

          {/* Expand/collapse for details */}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setIsExpanded(!isExpanded)}
            className="mt-2 -ml-2 h-8 text-xs"
          >
            {isExpanded ? (
              <>
                <ChevronUp className="h-3 w-3 mr-1" />
                Hide details
              </>
            ) : (
              <>
                <ChevronDown className="h-3 w-3 mr-1" />
                Show details
              </>
            )}
          </Button>

          {/* Expanded details */}
          {isExpanded && (
            <div className="mt-3 space-y-4 text-sm">
              {/* Version comparison table */}
              <div className="bg-background/50 rounded-md p-3 border border-border/50">
                <h4 className="font-medium mb-2 text-foreground">Version Details</h4>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="font-medium text-muted-foreground">Header</div>
                  <div className="font-medium text-muted-foreground">Received</div>
                  <div className="font-medium text-muted-foreground">Expected</div>

                  <div className="text-foreground">X-API-Version</div>
                  <div className="font-mono text-foreground">
                    {result.details.apiVersion.received || <span className="text-muted-foreground italic">missing</span>}
                  </div>
                  <div className="font-mono text-foreground">{result.details.apiVersion.expected}</div>

                  <div className="text-foreground">X-Schemas-Version</div>
                  <div className="font-mono text-foreground">
                    {result.details.schemasVersion.received || <span className="text-muted-foreground italic">missing</span>}
                  </div>
                  <div className="font-mono text-foreground">{result.details.schemasVersion.expected}</div>
                </div>
              </div>

              {/* Suggested actions */}
              {result.suggestedActions.length > 0 && (
                <div>
                  <h4 className="font-medium mb-2 text-foreground">Suggested Actions</h4>
                  <ul className="space-y-1">
                    {result.suggestedActions.map((action, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="text-primary">→</span>
                        <span className="text-foreground">{action}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Documentation link */}
              <a
                href="https://github.com/socratic-trident/docs/blob/main/versioning.md"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
              >
                <ExternalLink className="h-3 w-3" />
                Version compatibility documentation
              </a>
            </div>
          )}
        </div>

        {/* Dismiss button (only for warnings, not blocks) */}
        {!isBlocking && onDismiss && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onDismiss}
            className="h-8 px-2 text-xs opacity-70 hover:opacity-100"
            aria-label="Dismiss warning"
          >
            Dismiss
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * Blocking state component for when API version is incompatible
 * Prevents rendering of debate results
 */
interface CompatibilityBlockProps {
  result: CompatibilityResult;
  onBack?: () => void;
}

export function CompatibilityBlock({ result, onBack }: CompatibilityBlockProps) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[400px] p-8">
      <div className="max-w-lg w-full">
        <CompatibilityBanner result={result} />

        <div className="mt-6 text-center">
          <p className="text-sm text-muted-foreground mb-4">
            This page cannot display results until the version incompatibility is resolved.
            Please contact your administrator or try again with a compatible backend.
          </p>

          {onBack && (
            <Button variant="outline" onClick={onBack}>
              ← Back to home
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
