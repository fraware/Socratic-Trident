import { AlertTriangle, Code, ChevronDown, ChevronUp, Copy, Check } from "lucide-react";
import { useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import type { ContractValidationError } from "@/lib/validation";

interface ContractMismatchPanelProps {
  title?: string;
  schemaId: string;
  errors: ContractValidationError[];
  rawData?: unknown;
  onDismiss?: () => void;
}

export function ContractMismatchPanel({
  title = "Contract Mismatch Detected",
  schemaId,
  errors,
  rawData,
  onDismiss,
}: ContractMismatchPanelProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [showRawData, setShowRawData] = useState(false);
  const [copied, setCopied] = useState(false);

  const copyErrorDetails = useCallback(() => {
    const details = {
      schemaId,
      errors,
      rawData,
      timestamp: new Date().toISOString(),
    };
    navigator.clipboard.writeText(JSON.stringify(details, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [schemaId, errors, rawData]);

  // Group errors by path prefix for better readability
  const groupedErrors = errors.reduce((acc, err) => {
    const prefix = err.path.split("/").slice(0, 3).join("/") || "(root)";
    if (!acc[prefix]) acc[prefix] = [];
    acc[prefix].push(err);
    return acc;
  }, {} as Record<string, ContractValidationError[]>);

  return (
    <div className="bg-destructive/5 border-2 border-destructive/30 rounded-lg overflow-hidden animate-fade-in">
      {/* Header */}
      <div className="bg-destructive/10 px-4 py-3 flex items-start gap-3">
        <AlertTriangle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-foreground">{title}</h3>
          <p className="text-sm text-muted-foreground mt-1">
            The API response does not match the expected contract. This may indicate a
            backend change that requires UI updates.
          </p>
        </div>
        {onDismiss && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onDismiss}
            className="shrink-0"
          >
            Dismiss
          </Button>
        )}
      </div>

      {/* Schema Info */}
      <div className="px-4 py-3 border-b border-destructive/20">
        <div className="flex items-center gap-2 text-sm">
          <Code className="h-4 w-4 text-muted-foreground" />
          <span className="text-muted-foreground">Schema:</span>
          <code className="bg-muted px-2 py-0.5 rounded text-xs font-mono">
            {schemaId}
          </code>
          <span className="text-muted-foreground ml-2">
            {errors.length} validation error{errors.length !== 1 ? "s" : ""}
          </span>
        </div>
      </div>

      {/* Error Summary (always visible) */}
      <div className="px-4 py-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-foreground">
            Missing or invalid fields:
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setIsExpanded(!isExpanded)}
            className="text-xs"
          >
            {isExpanded ? (
              <>
                <ChevronUp className="h-3 w-3 mr-1" />
                Collapse
              </>
            ) : (
              <>
                <ChevronDown className="h-3 w-3 mr-1" />
                Expand details
              </>
            )}
          </Button>
        </div>

        {/* Quick view of unique paths */}
        <div className="flex flex-wrap gap-1.5">
          {Object.keys(groupedErrors).slice(0, isExpanded ? undefined : 5).map((path) => (
            <code
              key={path}
              className="bg-destructive/10 text-destructive px-2 py-0.5 rounded text-xs font-mono"
            >
              {path}
            </code>
          ))}
          {!isExpanded && Object.keys(groupedErrors).length > 5 && (
            <span className="text-xs text-muted-foreground">
              +{Object.keys(groupedErrors).length - 5} more
            </span>
          )}
        </div>
      </div>

      {/* Expanded Details */}
      {isExpanded && (
        <div className="px-4 pb-4 space-y-4">
          {/* Grouped Errors */}
          <div className="space-y-3">
            {Object.entries(groupedErrors).map(([prefix, errs]) => (
              <div key={prefix} className="bg-muted/50 rounded-lg p-3">
                <code className="text-xs font-mono text-foreground font-medium">
                  {prefix}
                </code>
                <ul className="mt-2 space-y-1">
                  {errs.map((err, idx) => (
                    <li key={idx} className="text-sm text-muted-foreground flex items-start gap-2">
                      <span className="text-destructive">•</span>
                      <span>
                        <code className="text-xs bg-background px-1 rounded">
                          {err.keyword}
                        </code>{" "}
                        {err.message}
                        {err.path !== prefix && (
                          <code className="text-xs text-muted-foreground ml-1">
                            at {err.path}
                          </code>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          {/* Raw Data Toggle */}
          {rawData && (
            <div className="border-t border-border pt-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowRawData(!showRawData)}
                className="text-xs"
              >
                <Code className="h-3 w-3 mr-1" />
                {showRawData ? "Hide" : "Show"} raw response
              </Button>
              {showRawData && (
                <pre className="mt-2 bg-muted p-3 rounded-lg text-xs overflow-x-auto max-h-48 overflow-y-auto">
                  {JSON.stringify(rawData, null, 2)}
                </pre>
              )}
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center gap-2 pt-2 border-t border-border">
            <Button
              variant="outline"
              size="sm"
              onClick={copyErrorDetails}
              className="text-xs"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 mr-1" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3 mr-1" />
                  Copy error details
                </>
              )}
            </Button>
            <span className="text-xs text-muted-foreground">
              Share with the backend team to resolve
            </span>
          </div>
        </div>
      )}

      {/* Developer Guidance */}
      <div className="bg-muted/30 px-4 py-3 border-t border-border">
        <p className="text-xs text-muted-foreground">
          <strong>For developers:</strong> Contract schemas are defined in{" "}
          <code className="bg-muted px-1 rounded">src/contracts/*.contract.json</code>.
          Update schemas if API changes are intentional, or fix the backend if this is a regression.
        </p>
      </div>
    </div>
  );
}
