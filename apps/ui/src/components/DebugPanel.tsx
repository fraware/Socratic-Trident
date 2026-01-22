import { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Bug,
  Clock,
  CheckCircle,
  XCircle,
  AlertCircle,
  Trash2,
  Wifi,
  Server,
  Hash,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ENABLE_MOCK_API } from "@/lib/config";
import type { DebugInfo, DebugEntry, VersionHeaders } from "@/hooks/useDebugInfo";

interface DebugPanelProps {
  debugInfo: DebugInfo;
  onClear?: () => void;
}

function formatTimestamp(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatRelativeTime(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 1000) return "just now";
  if (diff < 60000) return `${Math.floor(diff / 1000)}s ago`;
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  return formatTimestamp(ts);
}

function VersionHeadersDisplay({ headers }: { headers: VersionHeaders }) {
  return (
    <div className="bg-muted/50 rounded p-2 space-y-1.5">
      <p className="text-xs text-muted-foreground font-medium flex items-center gap-1.5">
        <Server className="h-3 w-3" />
        API Version Headers
      </p>
      <div className="grid grid-cols-1 gap-1">
        {headers.requestId && (
          <div className="flex items-center gap-2 text-xs">
            <Hash className="h-3 w-3 text-muted-foreground shrink-0" />
            <span className="text-muted-foreground">Request ID:</span>
            <code className="font-mono text-foreground truncate flex-1" title={headers.requestId}>
              {headers.requestId.length > 12 
                ? `${headers.requestId.slice(0, 8)}...${headers.requestId.slice(-4)}`
                : headers.requestId}
            </code>
          </div>
        )}
        {headers.apiVersion && (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-muted-foreground">API:</span>
            <code className="font-mono bg-primary/10 text-primary px-1.5 py-0.5 rounded">
              {headers.apiVersion}
            </code>
          </div>
        )}
        {headers.schemasVersion && (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-muted-foreground">Schemas:</span>
            <code className="font-mono bg-accent/50 text-accent-foreground px-1.5 py-0.5 rounded">
              {headers.schemasVersion}
            </code>
          </div>
        )}
        {!headers.apiVersion && !headers.schemasVersion && !headers.requestId && (
          <span className="text-xs text-muted-foreground italic">No version headers received</span>
        )}
      </div>
    </div>
  );
}

function DebugEntryRow({ entry }: { entry: DebugEntry }) {
  const Icon =
    entry.type === "request"
      ? Clock
      : entry.type === "response"
      ? CheckCircle
      : XCircle;
  const colorClass =
    entry.type === "request"
      ? "text-primary"
      : entry.type === "response"
      ? "text-pro"
      : "text-destructive";

  return (
    <div className="flex items-start gap-2 py-1.5 border-b border-border last:border-0">
      <Icon className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${colorClass}`} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-xs font-mono text-muted-foreground">
            {formatTimestamp(entry.timestamp)}
          </span>
          <span className="text-xs font-medium uppercase">{entry.type}</span>
          {entry.status && (
            <span
              className={`text-xs font-mono px-1.5 py-0.5 rounded ${
                entry.status >= 200 && entry.status < 300
                  ? "bg-pro/10 text-pro"
                  : "bg-destructive/10 text-destructive"
              }`}
            >
              {entry.status}
            </span>
          )}
        </div>
        {entry.endpoint && (
          <code className="text-xs text-muted-foreground break-all">
            {entry.endpoint}
          </code>
        )}
        {entry.message && (
          <p className="text-xs text-muted-foreground truncate">{entry.message}</p>
        )}
        {entry.versionHeaders?.requestId && (
          <code className="text-xs text-muted-foreground font-mono">
            req: {entry.versionHeaders.requestId.slice(0, 8)}...
          </code>
        )}
      </div>
    </div>
  );
}

export function DebugPanel({ debugInfo, onClear }: DebugPanelProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  const hasError = !!debugInfo.lastError;
  const hasData =
    debugInfo.lastRequestTimestamp !== null ||
    debugInfo.lastResponseStatus !== null ||
    debugInfo.lastVersionHeaders !== null ||
    hasError;

  return (
    <div className="fixed bottom-4 right-4 z-40 w-80 max-w-[calc(100vw-2rem)]">
      <div className="bg-card border border-border rounded-lg shadow-lg overflow-hidden">
        {/* Header */}
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          className="w-full flex items-center justify-between p-3 hover:bg-muted/50 transition-colors text-left"
        >
          <div className="flex items-center gap-2">
            <Bug className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm font-medium">Debug Panel</span>
            {hasError && (
              <AlertCircle className="h-4 w-4 text-destructive animate-pulse" />
            )}
          </div>
          <div className="flex items-center gap-2">
            {hasData && !isExpanded && (
              <span className="text-xs text-muted-foreground">
                {debugInfo.lastRequestTimestamp
                  ? formatRelativeTime(debugInfo.lastRequestTimestamp)
                  : "—"}
              </span>
            )}
            {isExpanded ? (
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            ) : (
              <ChevronUp className="h-4 w-4 text-muted-foreground" />
            )}
          </div>
        </button>

        {/* Expanded content */}
        {isExpanded && (
          <div className="border-t border-border p-3 space-y-3 animate-fade-in">
            {/* Mock API indicator */}
            {ENABLE_MOCK_API && (
              <div className="flex items-center gap-2 p-2 bg-warning/10 border border-warning/30 rounded">
                <Wifi className="h-4 w-4 text-warning" />
                <span className="text-xs font-medium text-warning">
                  Mock API Active
                </span>
                <span className="text-xs text-muted-foreground">
                  Responses are deterministic test data
                </span>
              </div>
            )}

            {/* Version Headers */}
            {debugInfo.lastVersionHeaders && (
              <VersionHeadersDisplay headers={debugInfo.lastVersionHeaders} />
            )}

            {/* Summary stats */}
            <div className="grid grid-cols-2 gap-2">
              <div className="bg-muted/50 rounded p-2">
                <p className="text-xs text-muted-foreground">Last Request</p>
                <p className="text-sm font-mono">
                  {debugInfo.lastRequestTimestamp
                    ? formatRelativeTime(debugInfo.lastRequestTimestamp)
                    : "—"}
                </p>
              </div>
              <div className="bg-muted/50 rounded p-2">
                <p className="text-xs text-muted-foreground">Last Status</p>
                <p className="text-sm font-mono">
                  {debugInfo.lastResponseStatus !== null ? (
                    <span
                      className={
                        debugInfo.lastResponseStatus >= 200 &&
                        debugInfo.lastResponseStatus < 300
                          ? "text-pro"
                          : "text-destructive"
                      }
                    >
                      {debugInfo.lastResponseStatus}
                    </span>
                  ) : (
                    "—"
                  )}
                </p>
              </div>
            </div>

            {/* Last error */}
            {debugInfo.lastError && (
              <div className="bg-destructive/10 border border-destructive/20 rounded p-2">
                <p className="text-xs text-destructive font-medium mb-1">
                  Last Error
                </p>
                <p className="text-xs text-foreground">
                  {debugInfo.lastError.message}
                </p>
                {debugInfo.lastError.code && (
                  <code className="text-xs text-muted-foreground">
                    {debugInfo.lastError.code}
                  </code>
                )}
              </div>
            )}

            {/* History */}
            {debugInfo.history.length > 0 && (
              <div>
                <p className="text-xs text-muted-foreground font-medium mb-1.5">
                  History ({debugInfo.history.length})
                </p>
                <div className="max-h-32 overflow-y-auto bg-muted/30 rounded border border-border">
                  {debugInfo.history.map((entry, i) => (
                    <DebugEntryRow key={i} entry={entry} />
                  ))}
                </div>
              </div>
            )}

            {/* Clear button */}
            {onClear && hasData && (
              <Button
                variant="ghost"
                size="sm"
                onClick={onClear}
                className="w-full text-xs"
              >
                <Trash2 className="h-3 w-3 mr-1" />
                Clear Debug Info
              </Button>
            )}

            {!hasData && (
              <p className="text-xs text-muted-foreground text-center py-2">
                No debug data yet. Run a debate to see API activity.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}