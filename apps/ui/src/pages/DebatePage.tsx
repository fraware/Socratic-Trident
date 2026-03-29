import { useState, useCallback, useEffect, useLayoutEffect, useMemo } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import {
  ArrowLeft,
  Play,
  AlertTriangle,
  FileText,
  AlertCircle,
  RotateCcw,
  Database,
  ChevronDown,
  Receipt,
} from "lucide-react";
import { Layout } from "@/components/Layout";
import { LoadingState, CardSkeleton } from "@/components/LoadingState";
import { ApiErrorState, ErrorState } from "@/components/ErrorState";
import { useToast } from "@/components/Toast";
import { VerificationDrawer } from "@/components/VerificationDrawer";
import { EvidenceDrawer } from "@/components/debate/EvidenceDrawer";
import { PositionCard } from "@/components/debate/PositionCard";
import { SynthesisSection } from "@/components/debate/SynthesisSection";
import { WarningsBanner } from "@/components/debate/WarningsBanner";
import { ResultsSectionNav } from "@/components/debate/ResultsSectionNav";
import { DebateResultsSection } from "@/components/debate/DebateResultsSection";
import { DecisionSupportPanel } from "@/components/debate/DecisionSupportPanel";
import { EvidenceStrengthPanel } from "@/components/debate/EvidenceStrengthPanel";
import { ScenarioSimulatorPanel } from "@/components/debate/ScenarioSimulatorPanel";
import { DebugPanel } from "@/components/DebugPanel";
import { ENABLE_DEBUG_PANEL } from "@/lib/config";
import { ShareControls } from "@/components/ShareControls";
import { PrintExportView } from "@/components/PrintExportView";
import { ArgumentGraphView } from "@/components/ArgumentGraphView";
import { TournamentPanel } from "@/components/TournamentPanel";
import { RoundTimelineView } from "@/components/RoundTimelineView";
import { CompatibilityBanner, CompatibilityBlock } from "@/components/CompatibilityBanner";
import { Button } from "@/components/ui/button";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  runDebate,
  getLastVersionHeaders,
  getSessionBundleByHash,
  getDebateRunStatus
} from "@/lib/api";
import { assessCompatibility, type CompatibilityResult } from "@/lib/config";
import { useDebateCache } from "@/hooks/useDebateCache";
import { useDebugInfo } from "@/hooks/useDebugInfo";
import { useAnnounce } from "@/components/ScreenReaderAnnouncer";
import {
  assertDefaultDissent,
  assertVerifiableReceipt,
  ContractViolationError,
} from "@/lib/contracts";
import {
  validateDebateResponse,
  validateEvidenceStrictFailContract,
  validateTournamentContract,
  validateDecisionSupportContract,
  validateClaimEvidenceDiagnosticsContract,
  validateScenarioSimulatorContract,
  type ContractValidationError,
} from "@/lib/validation";
import { ContractMismatchPanel } from "@/components/ContractMismatchPanel";
import type {
  ResponseBundle,
  CommitReceipt,
  ApiError,
  EvidenceViolation,
  DebateRunStatusResponse
} from "@/lib/types";
import type { FullVerificationResult } from "@/lib/verifier-shim";
import {
  buildDebateResultsViewModel,
  getPositionsFromBundle,
  getPositionStableKey,
} from "@/lib/debateResultsViewModel";
import { isEvidenceStrictFail, isInsufficientPositions } from "@/lib/types";
import { useLocalSettings } from "@/hooks/useLocalSettings";
import { useKeyboardShortcut, formatShortcut } from "@/hooks/useKeyboardShortcut";

function formatRelativeCompleted(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const diff = Date.now() - t;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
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
  const { settings, updateSetting } = useLocalSettings();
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
  const [debateRunStatus, setDebateRunStatus] = useState<DebateRunStatusResponse | null>(null);
  const [hasRun, setHasRun] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);

  const loadingMessage = useMemo(() => {
    const current = debateRunStatus?.current_stage;
    if (current?.label) {
      return `Running structured debate: ${current.label}...`;
    }
    return "Running structured debate...";
  }, [debateRunStatus]);

  const stageList = useMemo(() => {
    if (debateRunStatus?.stages && debateRunStatus.stages.length > 0) {
      return debateRunStatus.stages;
    }
    return [
      { id: "debate_generate", label: "Generate debate positions and synthesis", state: "pending" },
      { id: "bundle_assemble", label: "Assemble response bundle", state: "pending" },
      { id: "ledger_submit", label: "Submit commitment to ledger", state: "pending" },
      { id: "persist_session", label: "Persist session artifacts", state: "pending" }
    ] as Array<{ id: string; label: string; state: "pending" | "running" | "completed" | "failed" }>;
  }, [debateRunStatus]);

  useEffect(() => {
    if (!isLoading || !sessionId) {
      return;
    }
    let cancelled = false;
    const poll = async () => {
      try {
        const status = await getDebateRunStatus(sessionId);
        if (cancelled) return;
        setDebateRunStatus(status);
      } catch {
        // Polling is best-effort; keep the main run path authoritative.
      }
    };

    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, 1500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isLoading, sessionId]);

  // Evidence drawer state
  const [selectedEvidenceId, setSelectedEvidenceId] = useState<string | null>(null);

  /** Last in-browser verification result for the current artifact (export metadata). */
  const [lastVerificationResult, setLastVerificationResult] =
    useState<FullVerificationResult | null>(null);

  const verificationArtifactKey = useMemo(() => {
    if (!bundle || !receipt) return null;
    const bh = bundle.commitment?.bundle_hash ?? "";
    return `${bh}|${receipt.commit_id}|${receipt.leaf_hash ?? ""}`;
  }, [bundle, receipt]);

  useEffect(() => {
    setLastVerificationResult(null);
  }, [verificationArtifactKey]);

  const parentBundleHash = bundle?.revision?.parent_bundle_hash;
  const parentPatchOps = bundle?.revision?.json_patch_rfc6902;
  const needsParentBundleBody =
    !!parentBundleHash &&
    Array.isArray(parentPatchOps) &&
    parentPatchOps.length > 0;

  const [parentBundle, setParentBundle] = useState<ResponseBundle | null>(null);
  const [parentBundleLoadState, setParentBundleLoadState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");

  useLayoutEffect(() => {
    if (!sessionId || !parentBundleHash || !needsParentBundleBody) {
      setParentBundle(null);
      setParentBundleLoadState("idle");
    } else {
      setParentBundleLoadState("loading");
      setParentBundle(null);
    }
  }, [sessionId, parentBundleHash, needsParentBundleBody]);

  useEffect(() => {
    if (!sessionId || !parentBundleHash || !needsParentBundleBody) {
      return;
    }
    let cancelled = false;
    getSessionBundleByHash(sessionId, parentBundleHash)
      .then((res) => {
        if (cancelled) return;
        setParentBundle(res.bundle);
        setParentBundleLoadState("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setParentBundle(null);
        setParentBundleLoadState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, parentBundleHash, needsParentBundleBody]);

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
    setDebateRunStatus(null);
    setRestoredFromCache(false);
    setContractErrors(null);
    setContractSchemaId("");
    setContractRawData(null);
    setCompatibility(null);
    setCompatibilityDismissed(false);
    setLastVerificationResult(null);

    // Announce loading state for screen readers
    announce("Running structured debate. Please wait.");

    const endpoint = `/v1/sessions/${sessionId}/debate/run`;
    logRequest(endpoint);

    try {
      const response = await runDebate(sessionId, {
        debate_config: {
          evidence_strictness: settings.evidenceStrictness,
          synthesis_style: settings.synthesisStyle
        }
      });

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

      if (isInsufficientPositions(response)) {
        logResponse(424, "Insufficient valid positions", getLastVersionHeaders() || undefined);
        const apiError: ApiError = {
          message: response.message,
          status: 424,
          code: "INSUFFICIENT_POSITIONS",
          details: {
            detail_lines: response.details,
            failed_positions: response.failed_positions,
            trace_summary: response.trace_summary
          },
          requestId: response.requestId ?? null
        };
        setError(apiError);
        setHasRun(true);
        announceImmediate(`Error: ${response.message}`);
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

      // Validate tournament payload strictly (fail-closed for dev/staging regression visibility).
      const tournamentValidation = validateTournamentContract(response.bundle);
      if (!tournamentValidation.valid) {
        setContractErrors(tournamentValidation.errors);
        setContractSchemaId(tournamentValidation.schemaId);
        setContractRawData(response);
        setHasRun(true);
        logResponse(200, "Tournament contract mismatch detected", getLastVersionHeaders() || undefined);
        return;
      }

      const decisionSupportValidation = validateDecisionSupportContract(response.bundle);
      if (!decisionSupportValidation.valid) {
        setContractErrors(decisionSupportValidation.errors);
        setContractSchemaId(decisionSupportValidation.schemaId);
        setContractRawData(response);
        setHasRun(true);
        logResponse(200, "Decision support contract mismatch detected", getLastVersionHeaders() || undefined);
        return;
      }

      const claimEvidenceDiagnosticsValidation = validateClaimEvidenceDiagnosticsContract(
        response.bundle
      );
      if (!claimEvidenceDiagnosticsValidation.valid) {
        setContractErrors(claimEvidenceDiagnosticsValidation.errors);
        setContractSchemaId(claimEvidenceDiagnosticsValidation.schemaId);
        setContractRawData(response);
        setHasRun(true);
        logResponse(
          200,
          "Claim evidence diagnostics contract mismatch detected",
          getLastVersionHeaders() || undefined
        );
        return;
      }

      const scenarioSimulatorValidation = validateScenarioSimulatorContract(response.bundle);
      if (!scenarioSimulatorValidation.valid) {
        setContractErrors(scenarioSimulatorValidation.errors);
        setContractSchemaId(scenarioSimulatorValidation.schemaId);
        setContractRawData(response);
        setHasRun(true);
        logResponse(200, "Scenario simulator contract mismatch detected", getLastVersionHeaders() || undefined);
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

      const positions = getPositionsFromBundle(response.bundle);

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

      toast.success(
        "Debate complete",
        "Response passed schema and receipt contracts. Run Verification below for cryptographic checks."
      );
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
  }, [
    sessionId,
    settings.evidenceStrictness,
    settings.synthesisStyle,
    toast,
    logRequest,
    logResponse,
    logError,
    cacheDebateResult,
    announce,
    announceImmediate,
  ]);

  // Keyboard shortcut: Ctrl+Enter or Cmd+Enter to run debate
  // Only enabled when debate hasn't run yet and not loading
  const canRunDebate = !hasRun && !isLoading && !!sessionId;
  
  useKeyboardShortcut({
    onTrigger: handleRunDebate,
    enabled: canRunDebate,
    isLoading,
    allowInTextarea: false,
  });

  const debateViewModel = useMemo(() => buildDebateResultsViewModel(bundle), [bundle]);

  const handleVerificationComplete = useCallback((result: FullVerificationResult) => {
    setLastVerificationResult(result);
  }, []);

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

  const {
    positions,
    synthesis,
    argumentGraph,
    tournament,
    decisionSupport,
    claimEvidenceDiagnostics,
    scenarioSimulator,
    rounds,
    evidencePack,
    warnings,
    expectedTournament,
    expectedDecisionSupport,
    expectedClaimEvidenceDiagnostics,
    expectedScenarioSimulator,
    expectedMultiRound,
  } = debateViewModel;

  const showTournamentSection = !!tournament || expectedTournament;
  const showRoundsSection = (rounds?.length ?? 0) > 0 || expectedMultiRound;

  const sessionShort = sessionId.slice(0, 8);

  return (
    <Layout>
      <div className="max-w-6xl mx-auto px-1 sm:px-0">
        {/* Header */}
        <div className="mb-8 animate-fade-in">
          <Breadcrumb className="mb-3">
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link to={`/s/${sessionId}/inquiry`} className="inline-flex items-center gap-1">
                    <ArrowLeft className="h-3 w-3" />
                    Inquiry
                  </Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <span
                  className="inline-flex items-center rounded-md border border-border bg-muted/40 px-2 py-0.5 font-mono text-xs text-muted-foreground"
                  title={sessionId}
                >
                  {sessionShort}…
                </span>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>Debate</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
          <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-foreground mb-2">
            Structured Debate
          </h2>
          <div className="text-sm text-muted-foreground">
            <span>Opposing positions, synthesis, and a committed receipt. </span>
            <Collapsible open={aboutOpen} onOpenChange={setAboutOpen}>
              <CollapsibleTrigger className="inline-flex items-center gap-1 text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded">
                <ChevronDown
                  className={`h-4 w-4 shrink-0 transition-transform duration-200 ${aboutOpen ? "rotate-180" : ""}`}
                  aria-hidden
                />
                About this page
              </CollapsibleTrigger>
              <CollapsibleContent className="overflow-hidden">
                <p className="text-sm text-muted-foreground pt-2 max-w-3xl border-l-2 border-border pl-3 mt-2">
                  Default dissent means every claim faces structured opposition. Output is anchored
                  to a transparency receipt; open{" "}
                  <a href="#results-verification" className="text-primary underline-offset-2 hover:underline">
                    Verification
                  </a>{" "}
                  when you need in-browser cryptographic checks (separate from schema checks at
                  save time).
                </p>
              </CollapsibleContent>
            </Collapsible>
          </div>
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
            <LoadingState message={loadingMessage} />
            <div className="max-w-2xl mx-auto rounded-lg border border-border bg-card p-4">
              <p className="text-sm font-medium text-foreground mb-3">Live progress</p>
              <ol className="space-y-2">
                {stageList.map((stage) => {
                  const isDone = stage.state === "completed";
                  const isRunning = stage.state === "running";
                  const isFailed = stage.state === "failed";
                  return (
                    <li key={stage.id} className="flex items-center justify-between gap-3 text-sm">
                      <span
                        className={
                          isDone
                            ? "text-pro"
                            : isRunning
                              ? "text-foreground"
                              : isFailed
                                ? "text-destructive"
                                : "text-muted-foreground"
                        }
                      >
                        {stage.label}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {isDone
                          ? "done"
                          : isRunning
                            ? "running"
                            : isFailed
                              ? "failed"
                              : "pending"}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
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
        
        {/* CRITICAL: Fail-closed — no results when loading/errors/contracts/compatibility block */}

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

        {/* Results - FAIL-CLOSED: bundle + receipt + contracts + compatibility (crypto verification is optional) */}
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

            <div className="flex flex-col gap-8 xl:grid xl:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] xl:gap-10 xl:items-start">
              <ResultsSectionNav
                hasSynthesis={!!synthesis}
                hasArgumentGraph={!!argumentGraph}
                showDecisionSupportSection={!!decisionSupport || expectedDecisionSupport}
                showEvidenceStrengthSection={
                  !!claimEvidenceDiagnostics || expectedClaimEvidenceDiagnostics
                }
                showScenarioSimulatorSection={!!scenarioSimulator || expectedScenarioSimulator}
                showTournamentSection={showTournamentSection}
                showRoundsSection={showRoundsSection}
                className="xl:sticky xl:top-4 xl:self-start shrink-0"
              />

              <div className="min-w-0 space-y-8">
                {bundle.created_at && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-verify-border/60 bg-verify-muted/40 px-3 py-2 text-sm text-foreground">
                    <Receipt className="h-4 w-4 text-verify shrink-0" aria-hidden />
                    <span>
                      Receipt committed{" "}
                      <span className="text-muted-foreground">
                        ({formatRelativeCompleted(bundle.created_at)})
                      </span>
                      .{" "}
                      <a
                        href="#results-verification"
                        className="text-primary font-medium underline-offset-2 hover:underline"
                      >
                        Run verification
                      </a>{" "}
                      for cryptographic checks.
                    </span>
                  </div>
                )}

                <DebateResultsSection
                  id="results-positions"
                  title="Opposing positions"
                  description={`${positions.length} structured stances with default dissent.`}
                >
                  <div className="grid md:grid-cols-2 gap-6">
                    {positions.map((position, index) => (
                      <PositionCard
                        key={getPositionStableKey(position, index)}
                        position={position}
                        evidencePack={evidencePack}
                        onEvidenceClick={setSelectedEvidenceId}
                      />
                    ))}
                  </div>
                </DebateResultsSection>

                {synthesis && <SynthesisSection synthesis={synthesis} />}

                <DecisionSupportPanel decisionSupport={decisionSupport} />
                <EvidenceStrengthPanel diagnostics={claimEvidenceDiagnostics} />
                <ScenarioSimulatorPanel simulationModel={scenarioSimulator} />

                {argumentGraph && (
                  <DebateResultsSection
                    id="results-argument-graph"
                    title="Argument graph"
                    description="Claims, assumptions, and relationships across positions."
                  >
                    <ArgumentGraphView graph={argumentGraph} embedded />
                  </DebateResultsSection>
                )}

                <TournamentPanel
                  tournament={tournament}
                  positions={positions}
                  rounds={rounds}
                  expectedTournament={expectedTournament}
                />

                <RoundTimelineView
                  rounds={rounds}
                  positions={positions}
                  expectedMultiRound={expectedMultiRound}
                />

                <DebateResultsSection id="results-export" title="Share, export & print">
                  <ShareControls bundle={bundle} receipt={receipt} />
                  <PrintExportView
                    bundle={bundle}
                    receipt={receipt}
                    verificationResult={lastVerificationResult}
                    debugHistory={debugInfo.history}
                  />
                </DebateResultsSection>

                <DebateResultsSection
                  id="results-verification"
                  title="Verification"
                  description="In-browser checks against the committed receipt (optional; distinct from schema checks when results load)."
                >
                  <VerificationDrawer
                    bundle={bundle}
                    receipt={receipt}
                    onVerificationComplete={handleVerificationComplete}
                  />
                </DebateResultsSection>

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
