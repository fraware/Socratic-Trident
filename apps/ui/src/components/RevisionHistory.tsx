import { useState } from "react";
import {
  GitBranch,
  GitCommit,
  ChevronDown,
  ChevronUp,
  Plus,
  Minus,
  RefreshCw,
  ArrowRight,
  Copy,
  Check,
  Info,
  FileText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ResponseBundle, JsonPatchOperation } from "@/lib/types";

interface RevisionHistoryProps {
  bundle: ResponseBundle;
  parentBundle?: ResponseBundle | null;
  /**
   * Fetch state for parent bundle body (when `revision.parent_bundle_hash` is set).
   * `idle` = not requested (e.g. legacy); `ready` = fetch finished (parent set or error handled elsewhere).
   */
  parentBundleLoadState?: "idle" | "loading" | "ready" | "error";
}

// Get operation icon and color
function getOperationStyle(op: JsonPatchOperation["op"]) {
  switch (op) {
    case "add":
      return { icon: Plus, colorClass: "text-pro bg-pro/10" };
    case "remove":
      return { icon: Minus, colorClass: "text-con bg-con/10" };
    case "replace":
      return { icon: RefreshCw, colorClass: "text-warning bg-warning/10" };
    case "move":
    case "copy":
      return { icon: ArrowRight, colorClass: "text-primary bg-primary/10" };
    case "test":
      return { icon: Check, colorClass: "text-muted-foreground bg-muted" };
    default:
      return { icon: FileText, colorClass: "text-muted-foreground bg-muted" };
  }
}

// Format path for display (make it more readable)
function formatPath(path: string): string {
  return path
    .replace(/\//g, " → ")
    .replace(/^→\s/, "")
    .replace(/(\d+)/g, "[$1]");
}

// Truncate value preview
function getValuePreview(value: unknown, maxLength = 60): string {
  if (value === undefined) return "—";
  if (value === null) return "null";
  if (typeof value === "string") {
    return value.length > maxLength ? `"${value.slice(0, maxLength)}..."` : `"${value}"`;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return `[${value.length} items]`;
  }
  if (typeof value === "object") {
    const keys = Object.keys(value);
    return `{${keys.slice(0, 3).join(", ")}${keys.length > 3 ? ", ..." : ""}}`;
  }
  return String(value);
}

// Single patch operation row
interface PatchOperationRowProps {
  operation: JsonPatchOperation;
  index: number;
}

function PatchOperationRow({ operation, index }: PatchOperationRowProps) {
  const { icon: Icon, colorClass } = getOperationStyle(operation.op);

  return (
    <div className="flex items-start gap-3 py-2 px-3 bg-background rounded border border-border">
      <span className="text-xs text-muted-foreground font-mono w-4 text-right shrink-0 pt-0.5">
        {index + 1}
      </span>
      <div className={`p-1 rounded ${colorClass} shrink-0`}>
        <Icon className="h-3 w-3" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-mono text-xs font-semibold uppercase">
            {operation.op}
          </span>
          <code className="text-xs bg-muted px-1.5 py-0.5 rounded break-all">
            {formatPath(operation.path)}
          </code>
        </div>
        {operation.from && (
          <div className="text-xs text-muted-foreground mt-1">
            from: <code className="bg-muted px-1 rounded">{formatPath(operation.from)}</code>
          </div>
        )}
        {operation.value !== undefined && (
          <div className="text-xs text-muted-foreground mt-1 break-all">
            value: <span className="font-mono">{getValuePreview(operation.value)}</span>
          </div>
        )}
      </div>
    </div>
  );
}

// Hash display with copy
interface HashDisplayProps {
  label: string;
  hash: string | undefined;
  isCurrent?: boolean;
}

function HashDisplay({ label, hash, isCurrent }: HashDisplayProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!hash) return;
    await navigator.clipboard.writeText(hash);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!hash) return null;

  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-muted-foreground">{label}:</span>
      <code className="text-xs font-mono bg-muted px-2 py-1 rounded flex items-center gap-2">
        <span className={isCurrent ? "text-primary" : "text-muted-foreground"}>
          {hash.slice(0, 12)}...{hash.slice(-8)}
        </span>
        <button
          onClick={handleCopy}
          className="p-0.5 hover:bg-background rounded transition-colors"
          title="Copy full hash"
        >
          {copied ? (
            <Check className="h-3 w-3 text-pro" />
          ) : (
            <Copy className="h-3 w-3 text-muted-foreground" />
          )}
        </button>
      </code>
      {isCurrent && (
        <span className="text-xs bg-primary/10 text-primary px-1.5 py-0.5 rounded">
          current
        </span>
      )}
    </div>
  );
}

export function RevisionHistory({
  bundle,
  parentBundle,
  parentBundleLoadState = "idle",
}: RevisionHistoryProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [showDiff, setShowDiff] = useState(false);

  const revision = bundle.revision;
  const currentHash = bundle.commitment?.bundle_hash;
  const parentHash = revision?.parent_bundle_hash;
  const patchOps = revision?.json_patch_rfc6902 || [];
  const hasRevision = parentHash || patchOps.length > 0;

  // Determine if this is an initial bundle (no parent)
  const isInitialBundle = !parentHash;

  return (
    <div className="bg-muted/30 border border-border rounded-lg overflow-hidden">
      {/* Header */}
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full flex items-center justify-between p-4 hover:bg-muted/50 transition-colors text-left"
      >
        <div className="flex items-center gap-3">
          <div className="p-2 bg-primary/10 rounded-full">
            <GitBranch className="h-4 w-4 text-primary" />
          </div>
          <div>
            <h4 className="font-medium text-foreground">Revision History</h4>
            <p className="text-xs text-muted-foreground">
              {isInitialBundle
                ? "Initial bundle — no prior versions"
                : `${patchOps.length} change${patchOps.length !== 1 ? "s" : ""} from parent`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {hasRevision && (
            <span className="text-xs bg-verify-muted text-verify px-2 py-1 rounded">
              Committed
            </span>
          )}
          {isExpanded ? (
            <ChevronUp className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          )}
        </div>
      </button>

      {/* Expanded content */}
      {isExpanded && (
        <div className="border-t border-border p-4 space-y-4 animate-fade-in">
          {/* Hash lineage */}
          <div className="space-y-2">
            <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
              <GitCommit className="h-3 w-3" />
              Bundle Lineage
            </h5>
            <div className="flex flex-col gap-2 p-3 bg-background rounded border border-border">
              {parentHash && (
                <>
                  <HashDisplay label="Parent" hash={parentHash} />
                  <div className="flex items-center gap-2 text-muted-foreground pl-4">
                    <ArrowRight className="h-3 w-3" />
                    <span className="text-xs">
                      {patchOps.length} operation{patchOps.length !== 1 ? "s" : ""}
                    </span>
                  </div>
                </>
              )}
              <HashDisplay label="Current" hash={currentHash} isCurrent />
              {isInitialBundle && (
                <p className="text-xs text-muted-foreground italic">
                  This is the initial bundle for this session.
                </p>
              )}
            </div>
          </div>

          {/* Product guarantee notice */}
          <div className="flex items-start gap-2 p-3 bg-verify-muted rounded border border-verify/20">
            <Info className="h-4 w-4 text-verify shrink-0 mt-0.5" />
            <p className="text-xs text-foreground">
              <strong>No silent edits:</strong> Every change produces a new committed bundle hash. 
              Revisions include lineage (parent hash) and a patch description for full auditability.
            </p>
          </div>

          {/* Patch operations */}
          {patchOps.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  RFC6902 Patch Operations
                </h5>
                {parentBundle && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowDiff(!showDiff)}
                    className="h-7 text-xs"
                  >
                    {showDiff ? "Show patch only" : "What changed?"}
                  </Button>
                )}
              </div>

              {!showDiff ? (
                <div className="space-y-2">
                  {patchOps.map((op, i) => (
                    <PatchOperationRow key={i} operation={op} index={i} />
                  ))}
                </div>
              ) : (
                // Before/after diff view (when parent is available)
                <div className="space-y-3">
                  {patchOps.map((op, i) => (
                    <DiffView key={i} operation={op} parentBundle={parentBundle} />
                  ))}
                </div>
              )}

              {/* No parent bundle notice */}
              {!parentBundle && parentHash && parentBundleLoadState === "loading" && (
                <div className="flex items-start gap-2 p-3 bg-muted rounded border border-border">
                  <Info className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                  <p className="text-xs text-muted-foreground">
                    Loading parent bundle from the session archive…
                  </p>
                </div>
              )}
              {!parentBundle && parentHash && parentBundleLoadState === "error" && (
                <div className="flex items-start gap-2 p-3 bg-muted rounded border border-border">
                  <Info className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                  <div className="text-xs text-muted-foreground">
                    <p className="font-medium text-foreground mb-1">
                      Could not load parent bundle
                    </p>
                    <p>
                      Download both artifacts (bundle.json and receipt.json) for external
                      verification to compare before/after states.
                    </p>
                  </div>
                </div>
              )}
              {!parentBundle && parentHash && (parentBundleLoadState === "idle" || parentBundleLoadState === "ready") && (
                <div className="flex items-start gap-2 p-3 bg-muted rounded border border-border">
                  <Info className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                  <div className="text-xs text-muted-foreground">
                    <p className="font-medium text-foreground mb-1">
                      Parent bundle not in cache
                    </p>
                    <p>
                      Download both artifacts (bundle.json and receipt.json) for external
                      verification to compare before/after states.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Revision description (if present) */}
          {revision?.description && (
            <div className="p-3 bg-background rounded border border-border">
              <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1">
                Revision Description
              </h5>
              <p className="text-sm text-foreground">{revision.description}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Diff view component for before/after comparison
interface DiffViewProps {
  operation: JsonPatchOperation;
  parentBundle: ResponseBundle;
}

function DiffView({ operation, parentBundle }: DiffViewProps) {
  const { icon: Icon, colorClass } = getOperationStyle(operation.op);

  // Get value at path from bundle (simplified - real impl would parse path properly)
  const getValueAtPath = (bundle: ResponseBundle, path: string): unknown => {
    const segments = path.split("/").filter(Boolean);
    let current: unknown = bundle;
    for (const segment of segments) {
      if (current === null || current === undefined) return undefined;
      if (typeof current === "object" && segment in (current as Record<string, unknown>)) {
        current = (current as Record<string, unknown>)[segment];
      } else if (Array.isArray(current) && !isNaN(Number(segment))) {
        current = current[Number(segment)];
      } else {
        return undefined;
      }
    }
    return current;
  };

  const beforeValue = getValueAtPath(parentBundle, operation.path);

  return (
    <div className="bg-background rounded border border-border overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2 bg-muted/50 border-b border-border">
        <div className={`p-1 rounded ${colorClass}`}>
          <Icon className="h-3 w-3" />
        </div>
        <span className="font-mono text-xs font-semibold uppercase">{operation.op}</span>
        <code className="text-xs bg-muted px-1.5 py-0.5 rounded">
          {formatPath(operation.path)}
        </code>
      </div>
      <div className="grid grid-cols-2 divide-x divide-border">
        <div className="p-3">
          <div className="text-xs text-muted-foreground mb-1 flex items-center gap-1">
            <Minus className="h-3 w-3 text-con" />
            Before
          </div>
          <pre className="text-xs font-mono text-muted-foreground whitespace-pre-wrap break-all max-h-24 overflow-auto">
            {beforeValue !== undefined ? JSON.stringify(beforeValue, null, 2) : "—"}
          </pre>
        </div>
        <div className="p-3">
          <div className="text-xs text-muted-foreground mb-1 flex items-center gap-1">
            <Plus className="h-3 w-3 text-pro" />
            After
          </div>
          <pre className="text-xs font-mono text-foreground whitespace-pre-wrap break-all max-h-24 overflow-auto">
            {operation.value !== undefined ? JSON.stringify(operation.value, null, 2) : "—"}
          </pre>
        </div>
      </div>
    </div>
  );
}