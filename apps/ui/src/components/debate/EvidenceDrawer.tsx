import { FileText, X, ExternalLink, AlertTriangle } from "lucide-react";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import type { EvidenceItem } from "@/lib/types";

export interface EvidenceDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  evidenceId: string | null;
  evidencePack: Record<string, EvidenceItem>;
}

export function EvidenceDrawer({
  isOpen,
  onClose,
  evidenceId,
  evidencePack,
}: EvidenceDrawerProps) {
  const focusTrapRef = useFocusTrap<HTMLDivElement>(isOpen, onClose);

  if (!isOpen || !evidenceId) return null;

  const evidence = evidencePack[evidenceId];
  const isMissing = !evidence;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="evidence-drawer-title"
    >
      <div
        className="absolute inset-0 bg-foreground/20 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        ref={focusTrapRef}
        className="relative w-full sm:max-w-lg bg-card border border-border rounded-t-xl sm:rounded-xl shadow-xl animate-slide-in-right sm:animate-fade-in max-h-[80vh] overflow-hidden flex flex-col"
      >
        <div className="flex items-center justify-between p-4 border-b border-border shrink-0">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span id="evidence-drawer-title" className="font-medium text-foreground">
              Evidence
            </span>
            <code className="text-xs bg-muted px-1.5 py-0.5 rounded font-mono">{evidenceId}</code>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-muted transition-colors"
            aria-label="Close evidence drawer"
            type="button"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto">
          {isMissing ? (
            <div
              className="flex items-start gap-3 p-4 bg-warning-muted rounded-lg border border-warning/30"
              role="alert"
            >
              <AlertTriangle className="h-5 w-5 text-warning shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-medium text-foreground">Missing evidence in pack</p>
                <p className="text-sm text-muted-foreground mt-1">
                  Evidence ID &quot;{evidenceId}&quot; was referenced but not found in the evidence
                  pack. This may indicate a data integrity issue.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {evidence.title && (
                <div>
                  <label className="text-xs text-muted-foreground uppercase tracking-wide">
                    Title
                  </label>
                  <p className="font-medium text-foreground mt-1">{evidence.title}</p>
                </div>
              )}

              {evidence.url && (
                <div>
                  <label className="text-xs text-muted-foreground uppercase tracking-wide">
                    Source URL
                  </label>
                  <a
                    href={evidence.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-sm text-primary hover:underline mt-1 break-all"
                  >
                    {evidence.url}
                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                  </a>
                </div>
              )}

              {evidence.snippet && (
                <div>
                  <label className="text-xs text-muted-foreground uppercase tracking-wide">
                    Excerpt
                  </label>
                  <blockquote className="mt-1 pl-3 border-l-2 border-primary/30 text-sm text-muted-foreground italic">
                    {evidence.snippet}
                  </blockquote>
                </div>
              )}

              {evidence.source && (
                <div>
                  <label className="text-xs text-muted-foreground uppercase tracking-wide">
                    Source
                  </label>
                  <p className="text-sm text-foreground mt-1">{evidence.source}</p>
                </div>
              )}

              {evidence.retrieved_at && (
                <div>
                  <label className="text-xs text-muted-foreground uppercase tracking-wide">
                    Retrieved
                  </label>
                  <p className="text-sm text-muted-foreground mt-1">
                    {new Date(evidence.retrieved_at).toLocaleString()}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
