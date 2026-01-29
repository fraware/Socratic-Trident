import { useState, useCallback, useEffect } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import {
  ArrowLeft,
  Play,
  ExternalLink,
  AlertTriangle,
  X,
  FileText,
  AlertCircle,
  Lightbulb,
  HelpCircle,
  Target,
  MessageSquare,
  Sparkles,
  Check,
  RotateCcw,
  Database,
} from "lucide-react";
import { Layout } from "@/components/Layout";
import { LoadingState, CardSkeleton } from "@/components/LoadingState";
import { ApiErrorState, ErrorState } from "@/components/ErrorState";
import { useToast } from "@/components/Toast";
import { VerificationDrawer } from "@/components/VerificationDrawer";
import { RevisionHistory } from "@/components/RevisionHistory";
import { DebugPanel } from "@/components/DebugPanel";
import { ENABLE_DEBUG_PANEL } from "@/lib/config";
import { ShareControls } from "@/components/ShareControls";
import { PrintExportView } from "@/components/PrintExportView";
import { ArgumentGraphView } from "@/components/ArgumentGraphView";
import { TournamentPanel } from "@/components/TournamentPanel";
import { RoundTimelineView } from "@/components/RoundTimelineView";
import { CompatibilityBanner, CompatibilityBlock } from "@/components/CompatibilityBanner";
import { Button } from "@/components/ui/button";
import { runDebate, getLastVersionHeaders } from "@/lib/api";
import { assessCompatibility, type CompatibilityResult } from "@/lib/config";
import { useDebateCache } from "@/hooks/useDebateCache";
import { useDebugInfo } from "@/hooks/useDebugInfo";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { useAnnounce } from "@/components/ScreenReaderAnnouncer";
import {
  assertDefaultDissent,
  assertVerifiableReceipt,
  ContractViolationError,
} from "@/lib/contracts";
import {
  validateDebateResponse,
  validateEvidenceStrictFailContract,
  type ContractValidationError,
} from "@/lib/validation";
import { ContractMismatchPanel } from "@/components/ContractMismatchPanel";
import type {
  ResponseBundle,
  CommitReceipt,
  Position,
  Claim,
  EvidenceItem,
  Synthesis,
  ApiError,
  EvidenceViolation,
  DisplayWarning,
  TournamentResult,
  DebateRound,
} from "@/lib/types";
import { isEvidenceStrictFail } from "@/lib/types";
import { useLocalSettings } from "@/hooks/useLocalSettings";
import { useKeyboardShortcut, formatShortcut } from "@/hooks/useKeyboardShortcut";

// ============================================
// Evidence Drawer Component
// ============================================

interface EvidenceDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  evidenceId: string | null;
  evidencePack: Record<string, EvidenceItem>;
}

function EvidenceDrawer({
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
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-foreground/20 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Drawer */}
      <div 
        ref={focusTrapRef}
        className="relative w-full sm:max-w-lg bg-card border border-border rounded-t-xl sm:rounded-xl shadow-xl animate-slide-in-right sm:animate-fade-in max-h-[80vh] overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-border shrink-0">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span id="evidence-drawer-title" className="font-medium text-foreground">Evidence</span>
            <code className="text-xs bg-muted px-1.5 py-0.5 rounded font-mono">
              {evidenceId}
            </code>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-muted transition-colors"
            aria-label="Close evidence drawer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 overflow-y-auto">
          {isMissing ? (
            <div className="flex items-start gap-3 p-4 bg-warning-muted rounded-lg border border-warning/30" role="alert">
              <AlertTriangle className="h-5 w-5 text-warning shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-medium text-foreground">
                  Missing evidence in pack
                </p>
                <p className="text-sm text-muted-foreground mt-1">
                  Evidence ID "{evidenceId}" was referenced but not found in the
                  evidence pack. This may indicate a data integrity issue.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Title */}
              {evidence.title && (
                <div>
                  <label className="text-xs text-muted-foreground uppercase tracking-wide">
                    Title
                  </label>
                  <p className="font-medium text-foreground mt-1">
                    {evidence.title}
                  </p>
                </div>
              )}

              {/* URL */}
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

              {/* Snippet */}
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

              {/* Source */}
              {evidence.source && (
                <div>
                  <label className="text-xs text-muted-foreground uppercase tracking-wide">
                    Source
                  </label>
                  <p className="text-sm text-foreground mt-1">
                    {evidence.source}
                  </p>
                </div>
              )}

              {/* Retrieved at */}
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

// ============================================
// Citation Chip Component
// ============================================

interface CitationChipProps {
  evidenceId: string;
  evidencePack: Record<string, EvidenceItem>;
  onClick: (id: string) => void;
}

function CitationChip({ evidenceId, evidencePack, onClick }: CitationChipProps) {
  const exists = !!evidencePack[evidenceId];

  return (
    <button
      onClick={() => onClick(evidenceId)}
      className={`
        inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-mono
        transition-colors cursor-pointer
        ${
          exists
            ? "bg-verify-muted text-verify hover:bg-verify/20"
            : "bg-warning-muted text-warning-foreground hover:bg-warning/20"
        }
      `}
      title={exists ? `View evidence: ${evidenceId}` : "Evidence not found"}
    >
      <FileText className="h-3 w-3" />
      {evidenceId.slice(0, 8)}
      {!exists && <AlertCircle className="h-3 w-3" />}
    </button>
  );
}

// ============================================
// Claim Item Component
// ============================================

interface ClaimItemProps {
  claim: Claim;
  evidencePack: Record<string, EvidenceItem>;
  onEvidenceClick: (id: string) => void;
}

function ClaimItem({ claim, evidencePack, onEvidenceClick }: ClaimItemProps) {
  return (
    <li className="text-sm text-foreground">
      <span>{claim.text}</span>

      {/* Citation chips */}
      {claim.supported_by && claim.supported_by.length > 0 && (
        <span className="inline-flex flex-wrap gap-1 ml-2">
          {claim.supported_by.map((evidenceId) => (
            <CitationChip
              key={evidenceId}
              evidenceId={evidenceId}
              evidencePack={evidencePack}
              onClick={onEvidenceClick}
            />
          ))}
        </span>
      )}

      {/* Uncertainty note */}
      {claim.uncertainty_note && (
        <p className="text-xs text-muted-foreground italic mt-1 pl-3 border-l-2 border-muted">
          ⚠️ {claim.uncertainty_note}
        </p>
      )}
    </li>
  );
}

// ============================================
// Position Card Component
// ============================================

interface PositionCardProps {
  position: Position;
  evidencePack: Record<string, EvidenceItem>;
  onEvidenceClick: (id: string) => void;
}

function PositionCard({
  position,
  evidencePack,
  onEvidenceClick,
}: PositionCardProps) {
  const stanceLabel = position.stance.replace(/_/g, " ");
  const claims = position.key_claims || position.claims || [];
  const vulnerabilities =
    position.vulnerabilities || position.what_would_change_mind || [];

  // Determine stance styling
  const isProponent =
    position.stance === "PROPONENT" ||
    position.stance === "pro" ||
    position.stance.toLowerCase().includes("pro");
  const isDevil =
    position.stance === "DEVILS_ADVOCATE" ||
    position.stance === "con" ||
    position.stance.toLowerCase().includes("devil") ||
    position.stance.toLowerCase().includes("con");

  const stanceClass = isProponent ? "pro" : isDevil ? "con" : "alt";
  const badgeClass = isProponent
    ? "bg-pro text-pro-foreground"
    : isDevil
    ? "bg-con text-con-foreground"
    : "bg-alt text-alt-foreground";

  return (
    <div className={`position-card ${stanceClass} flex flex-col h-full`} data-testid="position-card">
      {/* Stance Label */}
      <div className="flex items-center gap-2 mb-4">
        <span className={`px-2.5 py-1 text-xs font-semibold rounded ${badgeClass}`}>
          {stanceLabel}
        </span>
        {position.title && (
          <span className="text-sm font-medium text-foreground">
            {position.title}
          </span>
        )}
      </div>

      {/* Argument (if present) */}
      {position.argument && (
        <p className="text-foreground mb-4">{position.argument}</p>
      )}

      {/* Key Claims */}
      {claims.length > 0 && (
        <div className="mb-4">
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2 flex items-center gap-1.5">
            <Target className="h-3 w-3" />
            Key Claims
          </h4>
          <ul className="space-y-2">
            {claims.map((claim, i) => (
              <ClaimItem
                key={i}
                claim={typeof claim === "string" ? { text: claim } : claim}
                evidencePack={evidencePack}
                onEvidenceClick={onEvidenceClick}
              />
            ))}
          </ul>
        </div>
      )}

      {/* Vulnerabilities / What Would Change Mind */}
      {vulnerabilities.length > 0 && (
        <div className="mt-auto pt-4 border-t border-border/50">
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2 flex items-center gap-1.5">
            <HelpCircle className="h-3 w-3" />
            What would change this view
          </h4>
          <ul className="space-y-1.5">
            {vulnerabilities.map((v, i) => {
              // Handle both string and object vulnerability formats
              const vulnText = typeof v === "string" ? v : v?.text || "";
              const vulnSeverity = typeof v === "object" && v !== null ? v.severity : undefined;
              
              return (
                <li key={i} className="text-sm text-muted-foreground flex items-start gap-2">
                  <span className="text-muted-foreground/50">•</span>
                  <span>
                    {vulnText}
                    {vulnSeverity && (
                      <span className="ml-2 text-xs opacity-75">({vulnSeverity})</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Uncertainty note (position-level) */}
      {position.uncertainty_note && (
        <p className="text-xs text-muted-foreground italic mt-3 p-2 bg-muted/50 rounded">
          ⚠️ {position.uncertainty_note}
        </p>
      )}
    </div>
  );
}

// ============================================
// Synthesis Section Component
// ============================================

interface SynthesisSectionProps {
  synthesis: Synthesis;
}

function SynthesisSection({ synthesis }: SynthesisSectionProps) {
  return (
    <div className="bg-muted/30 border border-border rounded-lg p-6 space-y-6">
      <h3 className="font-serif text-xl font-semibold text-foreground flex items-center gap-2">
        <Sparkles className="h-5 w-5 text-primary" />
        Synthesis
      </h3>

      {/* Minimal Answer */}
      {synthesis.minimal_answer && (
        <div>
          <h4 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-1.5">
            <MessageSquare className="h-4 w-4 text-primary" />
            Minimal Answer
          </h4>
          <p className="text-foreground bg-card p-4 rounded-lg border border-border">
            {synthesis.minimal_answer}
          </p>
        </div>
      )}

      {/* Common Ground */}
      {synthesis.common_ground && synthesis.common_ground.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-1.5">
            <Check className="h-4 w-4 text-pro" />
            Common Ground
          </h4>
          <ul className="space-y-2">
            {synthesis.common_ground.map((item, i) => (
              <li key={i} className="text-sm text-foreground flex items-start gap-2">
                <span className="text-pro">✓</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Cruxes */}
      {synthesis.cruxes && synthesis.cruxes.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-1.5">
            <Lightbulb className="h-4 w-4 text-warning" />
            Key Cruxes (Points of Disagreement)
          </h4>
          <ul className="space-y-2">
            {synthesis.cruxes.map((crux, i) => {
              // Handle both string and object crux formats
              const cruxText = typeof crux === "string" ? crux : crux?.text || "";
              const cruxId = typeof crux === "object" && crux !== null ? crux.crux_id : `crux-${i}`;
              
              return (
                <li
                  key={cruxId}
                  className="text-sm text-foreground p-3 bg-warning-muted rounded-lg border border-warning/20"
                >
                  {cruxText}
                  {typeof crux === "object" && crux !== null && crux.why_it_matters && (
                    <div className="mt-2 text-xs text-muted-foreground italic">
                      {crux.why_it_matters}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Next Questions */}
      {synthesis.next_questions && synthesis.next_questions.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-1.5">
            <HelpCircle className="h-4 w-4 text-muted-foreground" />
            Questions for Further Inquiry
          </h4>
          <ul className="space-y-2">
            {synthesis.next_questions.map((q, i) => (
              <li key={i} className="text-sm text-muted-foreground flex items-start gap-2">
                <span className="font-mono text-xs bg-muted px-1.5 rounded">
                  {i + 1}
                </span>
                <span>{q}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Summary fallback */}
      {synthesis.summary && !synthesis.minimal_answer && (
        <p className="text-foreground">{synthesis.summary}</p>
      )}
    </div>
  );
}

// ============================================
// (VerificationDrawer is now imported from components)
// ============================================

// ============================================
// Warnings Banner Component (warn mode)
// ============================================

interface WarningsBannerProps {
  warnings: DisplayWarning[];
}

function WarningsBanner({ warnings }: WarningsBannerProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  if (warnings.length === 0) return null;

  // Group warnings by type
  const grouped = warnings.reduce((acc, warning) => {
    const type = warning.type || "general";
    if (!acc[type]) acc[type] = [];
    acc[type].push(warning);
    return acc;
  }, {} as Record<string, DisplayWarning[]>);

  const typeLabels: Record<string, string> = {
    uncited_claim: "Uncited Claims",
    unknown_evidence: "Unknown Evidence IDs",
    decoy_citation: "Decoy Citations",
    general: "General Warnings",
  };

  return (
    <div className="bg-warning-muted border border-warning/30 rounded-lg p-4 mb-6 animate-fade-in">
      <div className="flex items-start gap-3">
        <AlertTriangle className="h-5 w-5 text-warning shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="font-medium text-foreground">
                Evidence warnings detected
              </h4>
              <p className="text-sm text-muted-foreground mt-0.5">
                {warnings.length} warning{warnings.length !== 1 ? "s" : ""} found during debate generation. 
                Results are available but may have epistemic gaps.
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setIsExpanded(!isExpanded)}
              className="shrink-0"
            >
              {isExpanded ? "Hide" : "Show"} details
            </Button>
          </div>

          {isExpanded && (
            <div className="mt-4 space-y-4">
              {Object.entries(grouped).map(([type, typeWarnings]) => (
                <div key={type}>
                  <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                    {typeLabels[type] || type.replace(/_/g, " ")} ({typeWarnings.length})
                  </h5>
                  <ul className="space-y-2">
                    {typeWarnings.map((warning, i) => (
                      <li
                        key={i}
                        className="text-sm bg-background border border-border rounded p-2"
                      >
                        <span className="text-foreground">{warning.message}</span>
                        {warning.claim_text && (
                          <p className="text-xs text-muted-foreground mt-1 italic">
                            Claim: "{warning.claim_text}"
                          </p>
                        )}
                        {warning.evidence_id && (
                          <code className="text-xs bg-muted px-1 py-0.5 rounded ml-1">
                            {warning.evidence_id}
                          </code>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================
// Evidence Violations Panel (hard_fail mode)
// ============================================

interface EvidenceViolationsPanelProps {
  violations: EvidenceViolation[];
  sessionId: string;
  onRetry: () => void;
  onRelaxStrictness: () => void;
}

function EvidenceViolationsPanel({
  violations,
  sessionId,
  onRetry,
  onRelaxStrictness,
}: EvidenceViolationsPanelProps) {
  // Group violations by type
  const grouped = violations.reduce((acc, violation) => {
    const type = violation.type || "unknown";
    if (!acc[type]) acc[type] = [];
    acc[type].push(violation);
    return acc;
  }, {} as Record<string, EvidenceViolation[]>);

  const typeLabels: Record<string, { label: string; description: string }> = {
    unknown_evidence: {
      label: "Unknown Evidence IDs",
      description: "Citations reference evidence not found in the pack",
    },
    uncited_claim: {
      label: "Uncited Claims",
      description: "Factual claims lack supporting evidence citations",
    },
    decoy_citation: {
      label: "Decoy Citations",
      description: "Citations don't support the claims they're attached to",
    },
    unknown: {
      label: "Other Violations",
      description: "Evidence policy violations",
    },
  };

  return (
    <div className="bg-destructive/5 border border-destructive/20 rounded-lg p-6 animate-fade-in">
      <div className="flex items-start gap-3 mb-6">
        <div className="p-2 bg-destructive/10 rounded-full">
          <AlertTriangle className="h-6 w-6 text-destructive" />
        </div>
        <div>
          <h3 className="font-semibold text-foreground text-lg">
            Debate failed strict evidence checks
          </h3>
          <p className="text-muted-foreground mt-1">
            The debate could not complete due to {violations.length} evidence policy violation
            {violations.length !== 1 ? "s" : ""}. This protects against claims that cannot be verified.
          </p>
        </div>
      </div>

      {/* Grouped violations */}
      <div className="space-y-4 mb-6">
        {Object.entries(grouped).map(([type, typeViolations]) => (
          <div key={type} className="bg-background border border-border rounded-lg overflow-hidden">
            <div className="px-4 py-3 bg-muted/50 border-b border-border">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs bg-destructive/10 text-destructive px-2 py-0.5 rounded">
                  {typeViolations.length}
                </span>
                <span className="font-medium text-foreground">
                  {typeLabels[type]?.label || type.replace(/_/g, " ")}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                {typeLabels[type]?.description}
              </p>
            </div>
            <ul className="divide-y divide-border">
              {typeViolations.map((violation, i) => (
                <li key={i} className="px-4 py-3 text-sm">
                  <span className="text-foreground">
                    {violation.message || JSON.stringify(violation)}
                  </span>
                  {violation.source_uri && (
                    <div className="mt-1 text-xs text-muted-foreground flex items-center gap-1">
                      <FileText className="h-3 w-3" />
                      Source: {violation.source_uri}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {/* Actions */}
      <div className="flex flex-col sm:flex-row gap-3 pt-4 border-t border-destructive/20">
        <Button
          variant="outline"
          onClick={onRelaxStrictness}
          className="border-warning text-warning hover:bg-warning/10"
        >
          <AlertCircle className="h-4 w-4 mr-2" />
          Relax to warn mode
        </Button>
        <Button variant="outline" onClick={onRetry}>
          Retry Debate
        </Button>
        <Link to={`/s/${sessionId}/inquiry`}>
          <Button variant="ghost">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Inquiry
          </Button>
        </Link>
      </div>

      <p className="text-xs text-muted-foreground mt-4">
        Tip: "Relax to warn mode" allows the debate to complete with warnings instead of failing.
        You can change this setting permanently on the landing page.
      </p>
    </div>
  );
}

// ============================================
// Main Debate Page
// ============================================

export default function DebatePage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const { updateSetting } = useLocalSettings();
  const { announce, announceImmediate } = useAnnounce();

  // Cache hook
  const {
    bundle: cachedBundle,
    receipt: cachedReceipt,
    isFromCache,
    cacheDebateResult,
    clearCache,
  } = useDebateCache(sessionId);

  // Debug info hook
  const { debugInfo, logRequest, logResponse, logError, clearDebugInfo } =
    useDebugInfo();

  // Data states (prefer cached if available)
  const [bundle, setBundle] = useState<ResponseBundle | null>(null);
  const [receipt, setReceipt] = useState<CommitReceipt | null>(null);
  const [violations, setViolations] = useState<EvidenceViolation[] | null>(null);
  const [restoredFromCache, setRestoredFromCache] = useState(false);

  // Contract validation state
  const [contractErrors, setContractErrors] = useState<ContractValidationError[] | null>(null);
  const [contractSchemaId, setContractSchemaId] = useState<string>("");
  const [contractRawData, setContractRawData] = useState<unknown>(null);

  // Compatibility state
  const [compatibility, setCompatibility] = useState<CompatibilityResult | null>(null);
  const [compatibilityDismissed, setCompatibilityDismissed] = useState(false);

  // UI states
  const [isLoading, setIsLoading] = useState(false);
  const [hasRun, setHasRun] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  // Evidence drawer state
  const [selectedEvidenceId, setSelectedEvidenceId] = useState<string | null>(null);

  // Restore from cache on mount
  useEffect(() => {
    if (cachedBundle && cachedReceipt && !bundle && !hasRun) {
      setBundle(cachedBundle);
      setReceipt(cachedReceipt);
      setHasRun(true);
      setRestoredFromCache(true);
    }
  }, [cachedBundle, cachedReceipt, bundle, hasRun]);

  // Handle relaxing strictness from hard_fail to warn
  const handleRelaxStrictness = useCallback(() => {
    updateSetting("evidenceStrictness", "warn");
    toast.success(
      "Strictness relaxed",
      "Evidence policy changed to warn mode. Retrying debate..."
    );
    // Clear violations and retry
    setViolations(null);
  }, [updateSetting, toast]);

  // Run the debate
  const handleRunDebate = useCallback(async () => {
    if (!sessionId) return;

    setIsLoading(true);
    setError(null);
    setViolations(null);
    setBundle(null);
    setReceipt(null);
    setRestoredFromCache(false);
    setContractErrors(null);
    setContractSchemaId("");
    setContractRawData(null);
    setCompatibility(null);
    setCompatibilityDismissed(false);

    // Announce loading state for screen readers
    announce("Running structured debate. Please wait.");

    const endpoint = `/v1/sessions/${sessionId}/debate/run`;
    logRequest(endpoint);

    try {
      const response = await runDebate(sessionId);

      // Check for evidence strict fail (422)
      if (isEvidenceStrictFail(response)) {
        // Validate the 422 response shape
        const strictFailValidation = validateEvidenceStrictFailContract(response);
        if (!strictFailValidation.valid) {
          setContractErrors(strictFailValidation.errors);
          setContractSchemaId(strictFailValidation.schemaId);
          setContractRawData(response);
          setHasRun(true);
          logResponse(422, "Evidence strict fail (contract mismatch)", getLastVersionHeaders() || undefined);
          return;
        }

        logResponse(422, "Evidence strict fail", getLastVersionHeaders() || undefined);
        setViolations(response.violations);
        setHasRun(true);
        return;
      }

      // Validate response against JSON Schema contracts
      const { allValid, allErrors, bundleResult, receiptResult } = validateDebateResponse(
        response.bundle,
        response.receipt
      );

      if (!allValid) {
        // Contract mismatch - show validation errors
        setContractErrors(allErrors);
        setContractSchemaId(
          !bundleResult.valid
            ? bundleResult.schemaId
            : receiptResult.schemaId
        );
        setContractRawData(response);
        setHasRun(true);
        logResponse(200, "Response received but contract mismatch detected", getLastVersionHeaders() || undefined);
        return;
      }

      // Validate semantic contracts using centralized assertions
      try {
        assertVerifiableReceipt(response.bundle, response.receipt);
      } catch (e) {
        if (e instanceof ContractViolationError) {
          const error = {
            message: e.message,
            status: 500,
            code: "CONTRACT_VIOLATION",
            details: "The debate response must include both bundle and receipt for auditability.",
          } as ApiError;
          logError(error);
          throw error;
        }
        throw e;
      }

      // Extract positions from nested or flat structure
      const debateOutput = response.bundle.debate?.debate_output;
      const positions = debateOutput?.positions || response.bundle.positions || [];

      // Validate contract: must have at least 2 positions (default dissent)
      try {
        assertDefaultDissent(positions);
      } catch (e) {
        if (e instanceof ContractViolationError) {
          const error = {
            message: e.message,
            status: 500,
            code: "DEFAULT_DISSENT_VIOLATION",
            details: `Expected at least 2 opposing positions for default dissent, but received ${positions.length}`,
          } as ApiError;
          logError(error);
          throw error;
        }
        throw e;
      }

      const versionHeaders = getLastVersionHeaders();
      logResponse(200, "Debate completed successfully", versionHeaders || undefined);

      // Assess version compatibility
      const compatResult = assessCompatibility({
        apiVersion: versionHeaders?.apiVersion || null,
        schemasVersion: versionHeaders?.schemasVersion || null,
      });
      setCompatibility(compatResult);

      // If blocked by version incompatibility, don't set results
      if (compatResult.level === "block") {
        setHasRun(true);
        announceImmediate("Incompatible API version detected. Results cannot be displayed.");
        return;
      }

      setBundle(response.bundle);
      setReceipt(response.receipt);
      setHasRun(true);

      // Cache the result
      cacheDebateResult(response.bundle, response.receipt);

      toast.success("Debate complete", "Results verified and ready to review.");
      announce("Debate completed successfully. Results are ready to review.");
    } catch (err) {
      const apiError = err as ApiError;
      logError(apiError);
      setError(apiError);
      setHasRun(true);
      announceImmediate(`Error: ${apiError.message || "Debate failed"}`);
    } finally {
      setIsLoading(false);
    }
  }, [sessionId, toast, logRequest, logResponse, logError, cacheDebateResult, announce, announceImmediate]);

  // Keyboard shortcut: Ctrl+Enter or Cmd+Enter to run debate
  // Only enabled when debate hasn't run yet and not loading
  const canRunDebate = !hasRun && !isLoading && !!sessionId;
  
  useKeyboardShortcut({
    onTrigger: handleRunDebate,
    enabled: canRunDebate,
    isLoading,
    allowInTextarea: false,
  });

  // Extract data from bundle
  const getDebateData = useCallback(() => {
    if (!bundle) return { positions: [], synthesis: null, argumentGraph: undefined, evidencePack: {}, warnings: [] };

    const debateOutput = bundle.debate?.debate_output;
    const positions = debateOutput?.positions || bundle.positions || [];
    const synthesis = debateOutput?.synthesis || (bundle.synthesis as Synthesis) || null;
    const argumentGraph = debateOutput?.argument_graph;
    
    // Flatten evidence pack from arrays (provided/retrieved/decoy) to map by evidence_id
    const packRaw = bundle.evidence_context?.pack || {};
    let evidencePack: Record<string, EvidenceItem> = {};
    
    // Handle both formats: flat map or arrays
    if (Array.isArray(packRaw.provided) || Array.isArray(packRaw.retrieved) || Array.isArray(packRaw.decoy) || Array.isArray(packRaw.decoys) || Array.isArray(packRaw.withheld)) {
      // Flatten arrays into a map
      const allEvidence: Array<{ evidence_id?: string; id?: string; [key: string]: unknown }> = [
        ...(Array.isArray(packRaw.provided) ? packRaw.provided : []),
        ...(Array.isArray(packRaw.retrieved) ? packRaw.retrieved : []),
        ...(Array.isArray(packRaw.decoy) ? packRaw.decoy : []),
        ...(Array.isArray(packRaw.decoys) ? packRaw.decoys : []),
        ...(Array.isArray(packRaw.withheld) ? packRaw.withheld : []),
      ];
      
      evidencePack = allEvidence.reduce((acc, item) => {
        const evidenceId = item.evidence_id || item.id;
        if (evidenceId) {
          acc[evidenceId] = {
            id: evidenceId,
            evidence_id: evidenceId,
            ...item,
          } as EvidenceItem;
        }
        return acc;
      }, {} as Record<string, EvidenceItem>);
    } else {
      // Already a flat map
      evidencePack = packRaw as Record<string, EvidenceItem>;
    }
    
    const warnings = bundle.display?.warnings || [];

    return { positions, synthesis, argumentGraph, evidencePack, warnings };
  }, [bundle]);

  // Invalid session
  if (!sessionId) {
    return (
      <Layout>
        <ErrorState
          title="Invalid session"
          message="No session ID provided."
          onBack={() => navigate("/")}
        />
      </Layout>
    );
  }

  const { positions, synthesis, argumentGraph, tournament, rounds, evidencePack, warnings } = getDebateData();

  return (
    <Layout>
      <div className="max-w-5xl mx-auto">
        {/* Header */}
        <div className="mb-8 animate-fade-in">
          <div className="flex items-center gap-2 text-sm text-muted-foreground mb-2">
            <Link
              to={`/s/${sessionId}/inquiry`}
              className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
            >
              <ArrowLeft className="h-3 w-3" />
              Inquiry
            </Link>
            <span>→</span>
            <span className="font-mono">Session {sessionId.slice(0, 8)}...</span>
            <span>•</span>
            <span>Debate</span>
          </div>
          <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-foreground mb-2">
            Structured Debate
          </h2>
          <p className="text-muted-foreground">
            Default dissent: every claim faces structured opposition. Results are
            cryptographically logged for auditability.
          </p>
        </div>

        {/* Run Debate Button (before running) */}
        {!hasRun && !isLoading && (
          <div className="text-center py-16 bg-muted/30 rounded-lg border border-border animate-fade-in">
            <Play className="h-12 w-12 text-primary mx-auto mb-4" />
            <h3 className="font-serif text-xl font-semibold text-foreground mb-2">
              Ready to run debate
            </h3>
            <p className="text-muted-foreground mb-6 max-w-md mx-auto">
              Click below to generate opposing positions based on your inquiry
              answers. This will produce a verifiable receipt.
            </p>
            <div className="flex flex-col items-center gap-2">
              <Button onClick={handleRunDebate} size="lg">
                <Play className="h-4 w-4 mr-2" />
                Run Debate
              </Button>
              <span className="text-xs text-muted-foreground">
                or press <kbd className="px-1.5 py-0.5 bg-muted border border-border rounded text-xs font-mono">{formatShortcut("Enter")}</kbd>
              </span>
            </div>
          </div>
        )}

        {/* Loading State */}
        {isLoading && (
          <div className="space-y-6">
            <LoadingState message="Running structured debate..." />
            <div className="grid md:grid-cols-2 gap-6">
              <CardSkeleton />
              <CardSkeleton />
            </div>
          </div>
        )}

        {/* Error State */}
        {error && !isLoading && (
          <ApiErrorState
            error={error}
            onRetry={handleRunDebate}
            onBack={() => navigate(`/s/${sessionId}/inquiry`)}
          />
        )}
        
        {/* CRITICAL: Ensure no results are rendered when errors occur (fail-closed) */}
        {/* Results section below only renders if bundle && receipt && no errors */}

        {/* Contract Mismatch Panel */}
        {contractErrors && contractErrors.length > 0 && !isLoading && (
          <ContractMismatchPanel
            schemaId={contractSchemaId}
            errors={contractErrors}
            rawData={contractRawData}
            onDismiss={() => {
              setContractErrors(null);
              setContractSchemaId("");
              setContractRawData(null);
            }}
          />
        )}

        {/* Version Compatibility Block */}
        {compatibility?.level === "block" && !isLoading && (
          <CompatibilityBlock
            result={compatibility}
            onBack={() => navigate("/")}
          />
        )}

        {/* Evidence Violations (422 hard_fail) */}
        {violations && !isLoading && !contractErrors && compatibility?.level !== "block" && (
          <EvidenceViolationsPanel
            violations={violations}
            sessionId={sessionId}
            onRetry={handleRunDebate}
            onRelaxStrictness={handleRelaxStrictness}
          />
        )}

        {/* Results - FAIL-CLOSED: Only render if bundle && receipt && no errors */}
        {/* This ensures UI never renders debate results when verification or contracts fail */}
        {bundle && receipt && !isLoading && !error && !contractErrors && compatibility?.level !== "block" && (
          <div className="space-y-8 animate-fade-in">
            {/* Version Compatibility Warning (non-blocking) */}
            {compatibility?.level === "warn" && !compatibilityDismissed && (
              <CompatibilityBanner
                result={compatibility}
                onDismiss={() => setCompatibilityDismissed(true)}
              />
            )}
            {/* Restored from cache banner */}
            {restoredFromCache && (
              <div className="flex items-center justify-between gap-3 p-3 bg-muted/50 border border-border rounded-lg">
                <div className="flex items-center gap-2">
                  <Database className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">
                    Restored from cache
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      clearCache();
                      setBundle(null);
                      setReceipt(null);
                      setHasRun(false);
                      setRestoredFromCache(false);
                    }}
                    className="text-xs"
                  >
                    Clear cache
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleRunDebate}
                    disabled={isLoading}
                    className="text-xs"
                  >
                    <RotateCcw className="h-3 w-3 mr-1" />
                    Re-fetch
                  </Button>
                </div>
              </div>
            )}

            {/* Warnings Banner (warn mode) */}
            {warnings.length > 0 && <WarningsBanner warnings={warnings} />}

            {/* Positions Grid */}
            <div>
              <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-4">
                Opposing Positions ({positions.length})
              </h3>
              <div className="grid md:grid-cols-2 gap-6">
                {positions.map((position, index) => (
                  <PositionCard
                    key={index}
                    position={position}
                    evidencePack={evidencePack}
                    onEvidenceClick={setSelectedEvidenceId}
                  />
                ))}
              </div>
            </div>

            {/* Synthesis */}
            {synthesis && <SynthesisSection synthesis={synthesis} />}

            {/* Argument Graph */}
            {argumentGraph && <ArgumentGraphView graph={argumentGraph} />}

            {/* Tournament Panel */}
            <TournamentPanel tournament={tournament} positions={positions} />

            {/* Round Timeline View */}
            <RoundTimelineView rounds={rounds} positions={positions} />

            {/* Revision History */}
            <RevisionHistory bundle={bundle} />

            {/* Share Controls */}
            <ShareControls bundle={bundle} receipt={receipt} />

            {/* Print / Export */}
            <div className="bg-muted/30 border border-border rounded-lg p-4">
              <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                Export & Print
              </h3>
              <PrintExportView bundle={bundle} receipt={receipt} />
            </div>

            {/* Verification Drawer */}
            <VerificationDrawer bundle={bundle} receipt={receipt} />

            {/* Actions */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-border">
              <Link to="/">
                <Button variant="outline" disabled={isLoading}>
                  <ArrowLeft className="h-4 w-4 mr-2" />
                  New Query
                </Button>
              </Link>
              <div className="flex items-center gap-4">
                <Button
                  variant="outline"
                  onClick={handleRunDebate}
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <>
                      <RotateCcw className="h-4 w-4 mr-2 animate-spin" />
                      Running...
                    </>
                  ) : (
                    <>
                      <RotateCcw className="h-4 w-4 mr-2" />
                      Re-run Debate
                    </>
                  )}
                </Button>
                <span className="text-sm text-muted-foreground font-mono">
                  {bundle.created_at
                    ? new Date(bundle.created_at).toLocaleString()
                    : "Completed"}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Evidence Drawer */}
        <EvidenceDrawer
          isOpen={!!selectedEvidenceId}
          onClose={() => setSelectedEvidenceId(null)}
          evidenceId={selectedEvidenceId}
          evidencePack={evidencePack}
        />

        {/* Debug Panel - only rendered if explicitly enabled */}
        {ENABLE_DEBUG_PANEL && (
          <DebugPanel debugInfo={debugInfo} onClear={clearDebugInfo} />
        )}
      </div>
    </Layout>
  );
}
