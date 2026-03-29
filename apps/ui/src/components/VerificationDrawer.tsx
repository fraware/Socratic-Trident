import { useState, useCallback } from "react";
import {
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  Download,
  Terminal,
  AlertCircle,
  CheckCircle,
  XCircle,
  FileJson,
  Hash,
  GitBranch,
  Clock,
  ExternalLink,
  Loader2,
  ShieldAlert,
  ShieldOff,
  KeyRound,
  TreeDeciduous,
  FileCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/Toast";
import {
  verifyReceipt,
  isVerifierAvailable,
  type FullVerificationResult,
  type VerificationCheckResult,
} from "@/lib/verifier-canonical";
import type {
  ResponseBundle,
  CommitReceipt,
  SignedTreeHead,
  InclusionProof,
} from "@/lib/types";

// ============================================
// Types
// ============================================

type VerificationStatus = "not_verified" | "verifying" | "verified" | "partial_verified" | "failed";

interface VerificationDrawerProps {
  bundle: ResponseBundle;
  receipt: CommitReceipt;
  /** Callback when verification completes - used for fail-closed gate */
  onVerificationComplete?: (result: FullVerificationResult) => void;
}

// ============================================
// Helper Functions
// ============================================

function truncateHash(hash: string, chars: number = 12): string {
  if (hash.length <= chars * 2 + 3) return hash;
  return `${hash.slice(0, chars)}...${hash.slice(-chars)}`;
}

function downloadJson(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function getInclusionProofInfo(proof: InclusionProof | string[] | undefined): {
  nodeCount: number;
  leafIndex: number | null;
} {
  if (!proof) return { nodeCount: 0, leafIndex: null };

  if (Array.isArray(proof)) {
    return { nodeCount: proof.length, leafIndex: null };
  }

  return {
    nodeCount: proof.hashes?.length || 0,
    leafIndex: proof.leaf_index ?? null,
  };
}

function getCategoryIcon(category: VerificationCheckResult["category"]) {
  switch (category) {
    case "bundle":
      return Hash;
    case "signature":
      return KeyRound;
    case "sth":
      return TreeDeciduous;
    case "inclusion":
      return GitBranch;
    case "consistency":
      return FileCheck;
    case "structural":
      return FileJson;
    default:
      return CheckCircle;
  }
}

// ============================================
// Status Pill Component
// ============================================

function StatusPill({ status }: { status: VerificationStatus }) {
  const config = {
    not_verified: {
      label: "Not verified",
      icon: ShieldOff,
      className: "bg-muted text-muted-foreground",
    },
    verifying: {
      label: "Verifying...",
      icon: Loader2,
      className: "bg-primary/10 text-primary",
      animate: true,
    },
    verified: {
      label: "Fully verified",
      icon: ShieldCheck,
      className: "bg-pro/20 text-pro border border-pro/30",
    },
    partial_verified: {
      label: "Partial verified",
      icon: ShieldAlert,
      className: "bg-warning/20 text-warning-foreground border border-warning/30",
    },
    failed: {
      label: "Verification failed",
      icon: XCircle,
      className: "bg-destructive/10 text-destructive border border-destructive/20",
    },
  };

  const { label, icon: Icon, className, animate } = config[status] as {
    label: string;
    icon: React.ElementType;
    className: string;
    animate?: boolean;
  };

  return (
    <div
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${className}`}
    >
      <Icon className={`h-3 w-3 ${animate ? "animate-spin" : ""}`} />
      {label}
    </div>
  );
}

// ============================================
// Verification Mode Banner
// ============================================

function VerificationModeBanner({ mode }: { mode: "full" | "fallback" }) {
  if (mode === "full") {
    return (
      <div className="bg-pro/10 border border-pro/20 rounded-lg p-3 flex items-start gap-3">
        <ShieldCheck className="h-5 w-5 text-pro shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-medium text-foreground">Full Verification Mode</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Cryptographic signatures and Merkle proofs are being verified in-browser.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-warning/10 border border-warning/20 rounded-lg p-3 flex items-start gap-3">
      <ShieldAlert className="h-5 w-5 text-warning shrink-0 mt-0.5" />
      <div>
        <p className="text-sm font-medium text-foreground">Fallback Verification Mode</p>
        <p className="text-xs text-muted-foreground mt-0.5">
          Only hash and structural checks performed. For full cryptographic verification
          (signatures + Merkle proofs), use the CLI tool or enable full verifier.
        </p>
      </div>
    </div>
  );
}

// ============================================
// Structured Verification Report
// ============================================

function VerificationReport({
  result,
  onRerun,
}: {
  result: FullVerificationResult;
  onRerun: () => void;
}) {
  const passedCount = result.checks.filter((c) => c.passed).length;
  const totalCount = result.checks.length;

  // Group checks by category
  const groupedChecks = result.checks.reduce((acc, check) => {
    const category = check.category;
    if (!acc[category]) acc[category] = [];
    acc[category].push(check);
    return acc;
  }, {} as Record<string, VerificationCheckResult[]>);

  const categoryOrder: VerificationCheckResult["category"][] = [
    "bundle",
    "signature",
    "sth",
    "inclusion",
    "consistency",
    "structural",
  ];

  const categoryLabels: Record<string, string> = {
    bundle: "Bundle Hash",
    signature: "Publisher Signature",
    sth: "Signed Tree Head",
    inclusion: "Inclusion Proof",
    consistency: "Consistency Proof",
    structural: "Structural Integrity",
  };

  return (
    <div
      data-testid="verification-report"
      className={`rounded-lg border p-4 space-y-4 ${result.level === "full"
          ? "bg-pro/5 border-pro/30"
          : result.success
            ? "bg-warning/5 border-warning/30"
            : "bg-destructive/5 border-destructive/30"
        }`}
    >
      {/* Header */}
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-2">
          {result.level === "full" ? (
            <ShieldCheck className="h-5 w-5 text-pro" />
          ) : result.success ? (
            <ShieldAlert className="h-5 w-5 text-warning" />
          ) : (
            <XCircle className="h-5 w-5 text-destructive" />
          )}
          <div>
            <p className="font-medium text-foreground">
              {result.level === "full"
                ? "Full Verification Passed"
                : result.success
                  ? "Partial Verification Passed"
                  : "Verification Failed"}
            </p>
            <p className="text-xs text-muted-foreground">
              {passedCount}/{totalCount} checks passed • Mode: {result.verifierMode}
            </p>
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={onRerun} className="text-xs">
          Re-run
        </Button>
      </div>

      {/* Verification Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {/* Bundle Hash */}
        <div className={`p-2 rounded-lg border ${result.bundleHash.matched ? "bg-pro/5 border-pro/20" : "bg-destructive/5 border-destructive/20"}`}>
          <div className="flex items-center gap-1.5 mb-1">
            {result.bundleHash.matched ? (
              <CheckCircle className="h-3.5 w-3.5 text-pro" />
            ) : (
              <XCircle className="h-3.5 w-3.5 text-destructive" />
            )}
            <span className="text-xs font-medium">Bundle Hash</span>
          </div>
          <p className="text-xs text-muted-foreground">
            {result.bundleHash.matched ? "Matched" : "Mismatch"}
          </p>
        </div>

        {/* Publisher Signature */}
        <div className={`p-2 rounded-lg border ${result.publisherSignature.verified === true
            ? "bg-pro/5 border-pro/20"
            : result.publisherSignature.verified === false
              ? "bg-destructive/5 border-destructive/20"
              : "bg-muted/50 border-border"
          }`}>
          <div className="flex items-center gap-1.5 mb-1">
            {result.publisherSignature.verified === true ? (
              <CheckCircle className="h-3.5 w-3.5 text-pro" />
            ) : result.publisherSignature.verified === false ? (
              <XCircle className="h-3.5 w-3.5 text-destructive" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 text-muted-foreground" />
            )}
            <span className="text-xs font-medium">Publisher Sig</span>
          </div>
          <p className="text-xs text-muted-foreground">
            {result.publisherSignature.verified === true
              ? "Verified"
              : result.publisherSignature.verified === false
                ? "Failed"
                : result.publisherSignature.present
                  ? "Needs CLI"
                  : "Missing"}
          </p>
        </div>

        {/* STH Signature */}
        <div className={`p-2 rounded-lg border ${result.sthSignature.verified === true
            ? "bg-pro/5 border-pro/20"
            : result.sthSignature.verified === false
              ? "bg-destructive/5 border-destructive/20"
              : "bg-muted/50 border-border"
          }`}>
          <div className="flex items-center gap-1.5 mb-1">
            {result.sthSignature.verified === true ? (
              <CheckCircle className="h-3.5 w-3.5 text-pro" />
            ) : result.sthSignature.verified === false ? (
              <XCircle className="h-3.5 w-3.5 text-destructive" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 text-muted-foreground" />
            )}
            <span className="text-xs font-medium">STH Sig</span>
          </div>
          <p className="text-xs text-muted-foreground">
            {result.sthSignature.verified === true
              ? "Verified"
              : result.sthSignature.verified === false
                ? "Failed"
                : result.sthSignature.present
                  ? "Needs CLI"
                  : "Missing"}
          </p>
        </div>

        {/* Inclusion Proof */}
        <div className={`p-2 rounded-lg border ${result.inclusionProof.verified === true
            ? "bg-pro/5 border-pro/20"
            : result.inclusionProof.verified === false
              ? "bg-destructive/5 border-destructive/20"
              : "bg-muted/50 border-border"
          }`}>
          <div className="flex items-center gap-1.5 mb-1">
            {result.inclusionProof.verified === true ? (
              <CheckCircle className="h-3.5 w-3.5 text-pro" />
            ) : result.inclusionProof.verified === false ? (
              <XCircle className="h-3.5 w-3.5 text-destructive" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 text-muted-foreground" />
            )}
            <span className="text-xs font-medium">Inclusion</span>
          </div>
          <p className="text-xs text-muted-foreground">
            {result.inclusionProof.verified === true
              ? `${result.inclusionProof.nodeCount} nodes`
              : result.inclusionProof.verified === false
                ? "Failed"
                : result.inclusionProof.present
                  ? "Needs CLI"
                  : "Missing"}
          </p>
        </div>
      </div>

      {/* Errors List */}
      {result.errors.length > 0 && (
        <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-3 space-y-2">
          <p className="text-sm font-medium text-destructive flex items-center gap-1.5">
            <AlertCircle className="h-4 w-4" />
            Verification Errors ({result.errors.length})
          </p>
          <ul className="text-xs text-destructive space-y-1">
            {result.errors.map((error, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="shrink-0">•</span>
                <span>{error}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Detailed Checks by Category */}
      <div className="space-y-3">
        {categoryOrder.map((category) => {
          const checks = groupedChecks[category];
          if (!checks || checks.length === 0) return null;

          const CategoryIcon = getCategoryIcon(category);
          const allPassed = checks.every((c) => c.passed);

          return (
            <div key={category} className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <CategoryIcon className="h-3.5 w-3.5" />
                {categoryLabels[category]}
                <span className={allPassed ? "text-pro" : "text-destructive"}>
                  ({checks.filter((c) => c.passed).length}/{checks.length})
                </span>
              </div>
              <div className="space-y-1">
                {checks.map((check, i) => (
                  <div
                    key={i}
                    className={`flex items-start gap-2 text-sm p-2 rounded ${check.passed ? "bg-pro/5" : "bg-destructive/5"
                      }`}
                  >
                    {check.passed ? (
                      <CheckCircle className="h-4 w-4 text-pro shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-foreground text-sm">{check.name}</p>
                      <p className="text-xs text-muted-foreground">{check.message}</p>
                      {check.details && (
                        <code className="text-xs text-muted-foreground block truncate mt-0.5">
                          {check.details}
                        </code>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Hash Details */}
      {result.bundleHash.computed && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="bg-muted/50 rounded p-2">
            <p className="text-muted-foreground">Computed Hash</p>
            <code className="text-foreground truncate block">
              {truncateHash(result.bundleHash.computed, 10)}
            </code>
          </div>
          <div className="bg-muted/50 rounded p-2">
            <p className="text-muted-foreground">Claimed Hash</p>
            <code className="text-foreground truncate block">
              {result.bundleHash.claimed
                ? truncateHash(result.bundleHash.claimed, 10)
                : "N/A"}
            </code>
          </div>
        </div>
      )}

      {/* Timestamp */}
      <p className="text-xs text-muted-foreground text-right">
        Verified at {new Date(result.timestamp).toLocaleTimeString()}
      </p>
    </div>
  );
}

// ============================================
// Copyable Field Component
// ============================================

function CopyableField({
  label,
  value,
  truncated,
  icon: Icon,
}: {
  label: string;
  value: string | undefined;
  truncated?: boolean;
  icon?: React.ElementType;
}) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();

  const handleCopy = async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success("Copied", `${label} copied to clipboard`);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Copy failed", "Unable to copy to clipboard");
    }
  };

  if (!value) {
    return (
      <div className="space-y-1">
        <label className="text-xs text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
          {Icon && <Icon className="h-3 w-3" />}
          {label}
        </label>
        <p className="text-sm text-muted-foreground italic">Not available</p>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <label className="text-xs text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
        {Icon && <Icon className="h-3 w-3" />}
        {label}
      </label>
      <div className="flex items-center gap-2">
        <code className="flex-1 text-xs font-mono bg-muted px-2 py-1.5 rounded truncate">
          {truncated ? truncateHash(value, 16) : value}
        </code>
        <Button variant="ghost" size="sm" onClick={handleCopy} className="h-7 w-7 p-0">
          {copied ? (
            <Check className="h-3.5 w-3.5 text-pro" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </Button>
      </div>
    </div>
  );
}

// ============================================
// CLI Instructions Panel
// ============================================

function CLIInstructionsPanel({ sessionId }: { sessionId: string }) {
  const [copiedCommand, setCopiedCommand] = useState(false);
  const [copiedInstall, setCopiedInstall] = useState(false);
  const toast = useToast();

  const bundleFilename = `bundle-${sessionId}.json`;
  const receiptFilename = `receipt-${sessionId}.json`;
  const verifyCommand = `st-verify receipt --bundle ${bundleFilename} --receipt ${receiptFilename}`;
  const installCommand = `npm install -g @socratic-trident/st-verify`;

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(verifyCommand);
      setCopiedCommand(true);
      toast.success("Copied", "Verify command copied to clipboard");
      setTimeout(() => setCopiedCommand(false), 2000);
    } catch {
      toast.error("Copy failed", "Unable to copy to clipboard");
    }
  };

  const handleCopyInstall = async () => {
    try {
      await navigator.clipboard.writeText(installCommand);
      setCopiedInstall(true);
      toast.success("Copied", "Install command copied to clipboard");
      setTimeout(() => setCopiedInstall(false), 2000);
    } catch {
      toast.error("Copy failed", "Unable to copy to clipboard");
    }
  };

  return (
    <div className="bg-foreground/5 border-2 border-primary/20 rounded-lg p-4 space-y-4">
      <div className="flex items-center gap-2">
        <Terminal className="h-5 w-5 text-primary" />
        <span className="text-sm font-semibold text-foreground">
          Verify with CLI
        </span>
      </div>

      <p className="text-sm text-muted-foreground">
        For independent verification outside the browser:
      </p>

      {/* Step 1: Download files */}
      <div className="space-y-2">
        <p className="text-xs font-medium text-foreground flex items-center gap-2">
          <span className="bg-primary text-primary-foreground rounded-full w-5 h-5 flex items-center justify-center text-xs">1</span>
          Download artifacts
        </p>
        <p className="text-xs text-muted-foreground ml-7">
          Use the download buttons to save <code className="bg-muted px-1 rounded">{bundleFilename}</code> and{" "}
          <code className="bg-muted px-1 rounded">{receiptFilename}</code>
        </p>
      </div>

      {/* Step 2: Install CLI */}
      <div className="space-y-2">
        <p className="text-xs font-medium text-foreground flex items-center gap-2">
          <span className="bg-primary text-primary-foreground rounded-full w-5 h-5 flex items-center justify-center text-xs">2</span>
          Install CLI
        </p>
        <div className="relative ml-7">
          <pre className="text-xs font-mono bg-muted border border-border rounded p-2.5 pr-10 overflow-x-auto">
            {installCommand}
          </pre>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleCopyInstall}
            className="absolute top-1 right-1 h-6 w-6 p-0"
          >
            {copiedInstall ? (
              <Check className="h-3 w-3 text-pro" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
          </Button>
        </div>
      </div>

      {/* Step 3: Run verification */}
      <div className="space-y-2">
        <p className="text-xs font-medium text-foreground flex items-center gap-2">
          <span className="bg-primary text-primary-foreground rounded-full w-5 h-5 flex items-center justify-center text-xs">3</span>
          Verify
        </p>
        <div className="relative ml-7">
          <pre className="text-xs font-mono bg-muted border border-border rounded p-2.5 pr-10 overflow-x-auto">
            {verifyCommand}
          </pre>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleCopyCommand}
            className="absolute top-1 right-1 h-6 w-6 p-0"
          >
            {copiedCommand ? (
              <Check className="h-3 w-3 text-pro" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
          </Button>
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        See{" "}
        <a
          href="https://github.com/socratic-trident/st-verify"
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary hover:underline inline-flex items-center gap-0.5"
        >
          st-verify documentation
          <ExternalLink className="h-3 w-3" />
        </a>{" "}
        for detailed usage.
      </p>
    </div>
  );
}

// ============================================
// Main Verification Drawer
// ============================================

export function VerificationDrawer({
  bundle,
  receipt,
  onVerificationComplete,
}: VerificationDrawerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const toast = useToast();

  // Verification state
  const [verificationStatus, setVerificationStatus] = useState<VerificationStatus>("not_verified");
  const [verificationResult, setVerificationResult] = useState<FullVerificationResult | null>(null);

  // Extract cryptographic information for display
  const bundleHash =
    bundle.commitment?.bundle_hash || receipt.bundle_hash || receipt.leaf_hash;
  const merkleRoot =
    bundle.commitment?.merkle_root ||
    receipt.merkle_root ||
    receipt.sth?.root_hash ||
    receipt.sth?.sha256_root_hash;

  const sth: SignedTreeHead | undefined = receipt.sth;
  const inclusionProofInfo = getInclusionProofInfo(receipt.inclusion_proof);
  const verifierAvailable = isVerifierAvailable();

  // Run verification
  const handleVerify = useCallback(async () => {
    setVerificationStatus("verifying");
    setVerificationResult(null);

    try {
      const result = await verifyReceipt(bundle, receipt);
      setVerificationResult(result);

      // Determine status based on result
      if (result.level === "full") {
        setVerificationStatus("verified");
        toast.success("Full verification passed", "All cryptographic checks verified");
      } else if (result.success) {
        setVerificationStatus("partial_verified");
        toast.success("Partial verification passed", "Hash and structure verified");
      } else {
        setVerificationStatus("failed");
        toast.error("Verification failed", "One or more checks did not pass");
      }

      onVerificationComplete?.(result);
    } catch (error) {
      setVerificationStatus("failed");
      const msg = error instanceof Error ? error.message : "Unknown error";
      toast.error("Verification error", msg);
      const failed: FullVerificationResult = {
        level: "none",
        success: false,
        checks: [
          {
            name: "Unexpected error",
            passed: false,
            message: msg,
            category: "structural",
          },
        ],
        errors: [msg],
        timestamp: Date.now(),
        bundleHash: {
          computed: null,
          claimed: bundle.commitment?.bundle_hash || receipt.bundle_hash || null,
          matched: false,
        },
        publisherSignature: { present: false, verified: false },
        sthSignature: { present: false, verified: false },
        inclusionProof: { present: false, verified: false },
        verifierMode: "full",
      };
      setVerificationResult(failed);
      onVerificationComplete?.(failed);
    }
  }, [bundle, receipt, toast, onVerificationComplete]);

  // Download handlers
  const handleDownloadBundle = useCallback(() => {
    const sessionId = bundle.session_id || "unknown";
    downloadJson(bundle, `bundle-${sessionId}.json`);
    toast.success("Downloaded", "bundle.json saved");
  }, [bundle, toast]);

  const handleDownloadReceipt = useCallback(() => {
    const sessionId = bundle.session_id || "unknown";
    downloadJson(receipt, `receipt-${sessionId}.json`);
    toast.success("Downloaded", "receipt.json saved");
  }, [bundle, receipt, toast]);

  return (
    <div className="verification-panel">
      {/* Header - Always visible */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between text-left"
      >
        <div className="flex items-center gap-3">
          <ShieldCheck className="h-5 w-5 text-verify" />
          <span className="font-medium text-foreground">Verification</span>
          <StatusPill status={verificationStatus} />
        </div>
        {isOpen ? (
          <ChevronUp className="h-4 w-4 text-muted-foreground" />
        ) : (
          <ChevronDown className="h-4 w-4 text-muted-foreground" />
        )}
      </button>

      {/* Expandable Content */}
      {isOpen && (
        <div className="mt-5 space-y-6 animate-fade-in">
          {/* Verification Mode Banner */}
          <VerificationModeBanner mode={verifierAvailable ? "full" : "fallback"} />

          {/* Verify Now Button */}
          {verificationStatus === "not_verified" && (
            <div className="bg-primary/5 border border-primary/20 rounded-lg p-4">
              <div className="flex items-start gap-3">
                <ShieldCheck className="h-5 w-5 text-primary shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-medium text-foreground">
                    Run receipt verification
                  </p>
                  <p className="text-sm text-muted-foreground mt-1">
                    {verifierAvailable
                      ? "Performs full cryptographic verification including signatures and Merkle proofs."
                      : "Computes bundle hash and verifies structural integrity. For full cryptographic verification, use CLI."}
                  </p>
                  <Button
                    onClick={handleVerify}
                    className="mt-3"
                    size="sm"
                  >
                    <ShieldCheck className="h-4 w-4 mr-2" />
                    {verifierAvailable ? "Verify receipt (full)" : "Verify receipt"}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Verifying State */}
          {verificationStatus === "verifying" && (
            <div className="bg-primary/5 border border-primary/20 rounded-lg p-4 flex items-center gap-3">
              <Loader2 className="h-5 w-5 text-primary animate-spin" />
              <p className="text-foreground">Verifying receipt...</p>
            </div>
          )}

          {/* Verification Result */}
          {verificationResult && (
            <VerificationReport result={verificationResult} onRerun={handleVerify} />
          )}

          {/* CLI Instructions - Only show in fallback mode or after partial verification */}
          {(!verifierAvailable || verificationResult?.level === "partial") && (
            <CLIInstructionsPanel sessionId={bundle.session_id || "session"} />
          )}

          {/* Download Actions */}
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" size="sm" onClick={handleDownloadBundle}>
              <Download className="h-4 w-4 mr-2" />
              <FileJson className="h-4 w-4 mr-1" />
              bundle.json
            </Button>
            <Button variant="outline" size="sm" onClick={handleDownloadReceipt}>
              <Download className="h-4 w-4 mr-2" />
              <FileJson className="h-4 w-4 mr-1" />
              receipt.json
            </Button>
          </div>

          {/* Cryptographic Details */}
          <div className="space-y-4">
            <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Cryptographic Commitment
            </h4>

            <div className="grid sm:grid-cols-2 gap-4">
              <CopyableField
                label="Bundle Hash"
                value={bundleHash}
                truncated
                icon={Hash}
              />
              <CopyableField
                label="Merkle Root"
                value={merkleRoot}
                truncated
                icon={GitBranch}
              />
            </div>

            <CopyableField
              label="Commit ID"
              value={receipt.commit_id}
              truncated
              icon={Hash}
            />
          </div>

          {/* Ledger STH */}
          {sth && (
            <div className="space-y-4">
              <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Ledger Signed Tree Head (STH)
              </h4>

              <div className="bg-muted/30 rounded-lg p-4 space-y-3">
                <div className="grid sm:grid-cols-2 gap-4">
                  {/* Tree Size */}
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground uppercase tracking-wide">
                      Tree Size
                    </label>
                    <p className="text-sm font-mono text-foreground">
                      {sth.tree_size?.toLocaleString() || "N/A"}
                    </p>
                  </div>

                  {/* Timestamp */}
                  {sth.timestamp && (
                    <div className="space-y-1">
                      <label className="text-xs text-muted-foreground uppercase tracking-wide flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        Timestamp
                      </label>
                      <p className="text-sm text-foreground">
                        {new Date(sth.timestamp).toLocaleString()}
                      </p>
                    </div>
                  )}
                </div>

                <CopyableField
                  label="STH Root Hash"
                  value={sth.root_hash || sth.sha256_root_hash}
                  truncated
                  icon={Hash}
                />

                {/* Signature Presence */}
                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground uppercase tracking-wide">
                    Signature
                  </label>
                  <div className="flex items-center gap-2">
                    {sth.signature ? (
                      <>
                        <CheckCircle className="h-4 w-4 text-pro" />
                        <span className="text-sm text-foreground">Present</span>
                        <code className="text-xs font-mono text-muted-foreground">
                          ({sth.signature.length} chars)
                        </code>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm text-muted-foreground">
                          Not provided
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {sth.log_id && (
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground uppercase tracking-wide">
                      Log ID
                    </label>
                    <code className="text-xs font-mono text-muted-foreground block">
                      {sth.log_id}
                    </code>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Inclusion Proof Summary */}
          <div className="space-y-4">
            <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Inclusion Proof
            </h4>

            <div className="bg-muted/30 rounded-lg p-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground uppercase tracking-wide">
                    Proof Nodes
                  </label>
                  <p className="text-sm font-mono text-foreground">
                    {inclusionProofInfo.nodeCount > 0
                      ? `${inclusionProofInfo.nodeCount} nodes`
                      : "Not available"}
                  </p>
                </div>

                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground uppercase tracking-wide">
                    Leaf Index
                  </label>
                  <p className="text-sm font-mono text-foreground">
                    {inclusionProofInfo.leafIndex !== null
                      ? inclusionProofInfo.leafIndex.toLocaleString()
                      : "Not available"}
                  </p>
                </div>
              </div>

              {inclusionProofInfo.nodeCount === 0 && (
                <p className="text-xs text-muted-foreground mt-3 italic">
                  Inclusion proof data not present in this receipt.
                </p>
              )}
            </div>
          </div>

          {/* Full Receipt JSON */}
          <details className="text-sm">
            <summary className="text-muted-foreground cursor-pointer hover:text-foreground">
              View full receipt JSON
            </summary>
            <pre className="receipt-display mt-2 max-h-64 overflow-auto text-xs">
              {JSON.stringify(receipt, null, 2)}
            </pre>
          </details>
        </div>
      )}
    </div>
  );
}

// Re-export types for consumers
export type { FullVerificationResult, VerificationCheckResult };
