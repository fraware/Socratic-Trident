import { useState, useCallback, useRef, useMemo } from "react";
import { Printer, Download, FileText, X, Check, Copy, Package, FileArchive } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/Toast";
import {
  downloadExportZip,
  openHtmlForPdf,
  generatePlainText,
} from "@/lib/export";
import type {
  ResponseBundle,
  CommitReceipt,
  Position,
  Claim,
  Synthesis,
  EvidenceItem,
  DecisionSupport,
} from "@/lib/types";
import { mergeFollowUpQuestions } from "@/lib/synthesisMerge";
import { getCruxDisplayText, getCruxStableKey } from "@/lib/synthesisCrux";
import { buildDebateResultsViewModel } from "@/lib/debateResultsViewModel";
import type { FullVerificationResult } from "@/lib/verifier-shim";
import type { DebugEntry } from "@/hooks/useDebugInfo";
import tridentLogo from "@/assets/Trident-Logo.png";

// ============================================
// Types
// ============================================

interface PrintExportViewProps {
  bundle: ResponseBundle;
  receipt: CommitReceipt;
  verificationResult?: FullVerificationResult | null;
  /** Capped debug history from useDebugInfo (export when toggle enabled). */
  debugHistory?: DebugEntry[];
}

// ============================================
// Helper Functions
// ============================================

function truncateHash(hash: string, chars: number = 16): string {
  if (hash.length <= chars * 2 + 3) return hash;
  return `${hash.slice(0, chars)}...${hash.slice(-chars)}`;
}

function formatDate(dateString?: string): string {
  if (!dateString) return "N/A";
  return new Date(dateString).toLocaleString();
}

function extractAllCitations(positions: Position[]): string[] {
  const citations = new Set<string>();
  
  positions.forEach((position) => {
    const claims = position.key_claims || position.claims || [];
    claims.forEach((claim) => {
      const claimObj = typeof claim === "string" ? { text: claim } : claim;
      claimObj.supported_by?.forEach((id) => citations.add(id));
    });
  });
  
  return Array.from(citations).sort();
}

// ============================================
// Print Content Component (for HTML export)
// ============================================

function PrintContent({
  bundle,
  receipt,
  positions,
  synthesis,
  evidencePack,
  decisionSupport,
}: {
  bundle: ResponseBundle;
  receipt: CommitReceipt;
  positions: Position[];
  synthesis: Synthesis | null;
  evidencePack: Record<string, EvidenceItem>;
  decisionSupport?: DecisionSupport;
}) {
  const citations = extractAllCitations(positions);
  const bundleHash = bundle.commitment?.bundle_hash || receipt.bundle_hash || receipt.leaf_hash;
  const merkleRoot = bundle.commitment?.merkle_root || receipt.merkle_root || receipt.sth?.root_hash;
  const followUps = synthesis ? mergeFollowUpQuestions(synthesis) : [];

  return (
    <div className="print-content bg-white text-black p-8 max-w-4xl mx-auto font-sans">
      {/* Header */}
      <header className="border-b-2 border-gray-900 pb-4 mb-6">
        <div className="flex items-center gap-3 mb-1">
          <img src={tridentLogo} alt="Socratic Trident logo" className="h-7 w-7 object-contain opacity-90" />
          <h1 className="text-2xl font-bold">Socratic Trident - Debate Summary</h1>
        </div>
        <p className="text-sm text-gray-600">
          Session: {bundle.session_id} | Generated: {formatDate(bundle.created_at)}
        </p>
      </header>

      {/* Elegant metadata strip */}
      <section className="mb-6 border border-gray-200 rounded-md px-3 py-2 bg-gray-50/70">
        <div className="flex items-center justify-between gap-4 text-[11px] text-gray-600">
          <div className="flex items-center gap-2">
            <img src={tridentLogo} alt="" aria-hidden className="h-4 w-4 object-contain opacity-75" />
            <span className="tracking-wide uppercase">Export metadata</span>
          </div>
          <span className="font-mono">{receipt.commit_id}</span>
        </div>
      </section>

      {/* Synthesis Section */}
      {synthesis && (
        <section className="mb-8">
          <h2 className="text-xl font-bold border-b border-gray-300 pb-2 mb-4">
            Synthesis
          </h2>

          {synthesis.minimal_answer && (
            <div className="mb-4">
              <h3 className="font-semibold text-sm uppercase tracking-wide text-gray-600 mb-2">
                Minimal Answer
              </h3>
              <p className="bg-gray-50 p-4 rounded border border-gray-200">
                {synthesis.minimal_answer}
              </p>
            </div>
          )}

          {synthesis.common_ground && synthesis.common_ground.length > 0 && (
            <div className="mb-4">
              <h3 className="font-semibold text-sm uppercase tracking-wide text-gray-600 mb-2">
                Common Ground
              </h3>
              <ul className="list-disc list-inside space-y-1">
                {synthesis.common_ground.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {synthesis.cruxes && synthesis.cruxes.length > 0 && (
            <div className="mb-4">
              <h3 className="font-semibold text-sm uppercase tracking-wide text-gray-600 mb-2">
                Key Cruxes
              </h3>
              <ul className="list-disc list-inside space-y-1">
                {synthesis.cruxes.map((crux, i) => {
                  const cruxText = getCruxDisplayText(crux);
                  return <li key={`${getCruxStableKey(crux, i)}-${i}`}>{cruxText}</li>;
                })}
              </ul>
            </div>
          )}

          {synthesis.decision_surface &&
            (synthesis.decision_surface.if_assumption_A_then ||
              synthesis.decision_surface.if_assumption_not_A_then) && (
              <div className="mb-4">
                <h3 className="font-semibold text-sm uppercase tracking-wide text-gray-600 mb-2">
                  Decision Surface
                </h3>
                <div className="space-y-2 text-sm text-gray-800">
                  {synthesis.decision_surface.if_assumption_A_then && (
                    <p>
                      <span className="font-medium text-gray-600">If A: </span>
                      {synthesis.decision_surface.if_assumption_A_then}
                    </p>
                  )}
                  {synthesis.decision_surface.if_assumption_not_A_then && (
                    <p>
                      <span className="font-medium text-gray-600">If not A: </span>
                      {synthesis.decision_surface.if_assumption_not_A_then}
                    </p>
                  )}
                </div>
              </div>
            )}

          {followUps.length > 0 && (
            <div className="mb-4">
              <h3 className="font-semibold text-sm uppercase tracking-wide text-gray-600 mb-2">
                Questions for Further Inquiry
              </h3>
              <ol className="list-decimal list-inside space-y-1">
                {followUps.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ol>
            </div>
          )}
        </section>
      )}

      {/* Positions Section */}
      <section className="mb-8">
        <h2 className="text-xl font-bold border-b border-gray-300 pb-2 mb-4">
          Positions ({positions.length})
        </h2>

        <div className="space-y-6">
          {positions.map((position, index) => {
            const claims = position.key_claims || position.claims || [];
            const vulnerabilities = position.vulnerabilities || position.what_would_change_mind || [];

            return (
              <div key={index} className="border border-gray-200 rounded p-4 bg-gray-50">
                <div className="flex items-center gap-2 mb-3">
                  <span className="px-2 py-1 text-xs font-bold rounded bg-gray-800 text-white">
                    {position.stance.replace(/_/g, " ")}
                  </span>
                  {position.title && (
                    <span className="font-medium">{position.title}</span>
                  )}
                </div>

                {position.argument && (
                  <p className="mb-3">{position.argument}</p>
                )}

                {claims.length > 0 && (
                  <div className="mb-3">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-2">
                      Key Claims
                    </h4>
                    <ul className="list-disc list-inside space-y-1">
                      {claims.map((claim, i) => {
                        const claimObj = typeof claim === "string" ? { text: claim } : claim;
                        return (
                          <li key={i}>
                            {claimObj.text}
                            {claimObj.supported_by && claimObj.supported_by.length > 0 && (
                              <span className="text-xs text-gray-500 ml-1">
                                [cites: {claimObj.supported_by.join(", ")}]
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {vulnerabilities.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-gray-200">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-2">
                      What Would Change This View
                    </h4>
                    <ul className="list-disc list-inside space-y-1 text-gray-600">
                      {vulnerabilities.map((v, i) => {
                        const vulnText = typeof v === "string" ? v : v?.text || "";
                        return <li key={i}>{vulnText}</li>;
                      })}
                    </ul>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Decision support (aligned with results panel / export HTML) */}
      {decisionSupport?.options?.length ? (
        <section className="mb-8">
          <h2 className="text-xl font-bold border-b border-gray-300 pb-2 mb-4">
            Decision support
          </h2>
          <p className="text-sm text-gray-600 mb-4">
            Deterministic option ranking with explicit upside/downside trade-offs and confidence bounds.
          </p>
          <div className="space-y-5">
            {decisionSupport.options.map((option, index) => (
              <div
                key={`${option.id}-${index}`}
                className="border border-gray-200 rounded-md p-4 bg-gray-50/70"
              >
                <div className="flex items-center justify-between gap-3 mb-2">
                  <span className="text-[15px] font-semibold leading-tight">{option.title}</span>
                  {option.recommended ? (
                    <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-black text-white">
                      RECOMMENDED
                    </span>
                  ) : null}
                </div>
                <div className="grid grid-cols-2 gap-2 mb-3 text-[11px]">
                  <div className="rounded border border-gray-200 bg-white px-2 py-1.5">
                    <p className="uppercase tracking-wide text-gray-500">Upside</p>
                    <p className="font-semibold text-gray-900">
                      {option.expected_upside.score_0_100}/100
                    </p>
                  </div>
                  <div className="rounded border border-gray-200 bg-white px-2 py-1.5">
                    <p className="uppercase tracking-wide text-gray-500">Downside</p>
                    <p className="font-semibold text-gray-900">
                      {option.expected_downside.score_0_100}/100
                    </p>
                  </div>
                  <div className="rounded border border-gray-200 bg-white px-2 py-1.5">
                    <p className="uppercase tracking-wide text-gray-500">Confidence Band</p>
                    <p className="font-semibold text-gray-900">{option.confidence_band}</p>
                  </div>
                  <div className="rounded border border-gray-200 bg-white px-2 py-1.5">
                    <p className="uppercase tracking-wide text-gray-500">Confidence Interval</p>
                    <p className="font-semibold text-gray-900">
                      {Math.round(option.confidence_interval.low * 100)}-
                      {Math.round(option.confidence_interval.high * 100)}%
                    </p>
                  </div>
                </div>
                <div className="space-y-2 text-[12px] leading-relaxed">
                  <p>
                    <span className="font-semibold text-gray-800">Upside thesis: </span>
                    <span className="text-gray-700">{option.expected_upside.text}</span>
                  </p>
                  <p>
                    <span className="font-semibold text-gray-800">Downside thesis: </span>
                    <span className="text-gray-600">{option.expected_downside.text}</span>
                  </p>
                  {option.safe_next_step ? (
                    <p>
                      <span className="font-semibold text-gray-800">Reversible next step: </span>
                      <span className="text-gray-700">{option.safe_next_step}</span>
                    </p>
                  ) : null}
                </div>
                <div className="mt-3 pt-2 border-t border-gray-200 text-[11px] text-gray-600">
                  Trace links: claims={option.links.claim_ids.length}, cruxes=
                  {option.links.crux_ids.length}, evidence={option.links.evidence_ids.length}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Citations List */}
      {citations.length > 0 && (
        <section className="mb-8">
          <h2 className="text-xl font-bold border-b border-gray-300 pb-2 mb-4">
            Citations ({citations.length})
          </h2>

          <div className="space-y-3">
            {citations.map((citationId) => {
              const evidence = evidencePack[citationId];
              return (
                <div key={citationId} className="border-l-4 border-gray-300 pl-4 py-2">
                  <code className="text-xs bg-gray-100 px-1 py-0.5 rounded font-mono">
                    {citationId}
                  </code>
                  {evidence ? (
                    <div className="mt-1">
                      {evidence.title && (
                        <p className="font-medium text-sm">{evidence.title}</p>
                      )}
                      {evidence.url && (
                        <p className="text-xs text-blue-600 break-all">{evidence.url}</p>
                      )}
                      {evidence.snippet && (
                        <p className="text-sm text-gray-600 italic mt-1">
                          "{evidence.snippet}"
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-sm text-red-600 mt-1">
                      Evidence not found in pack
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Receipt Summary */}
      <section className="mb-8">
        <h2 className="text-xl font-bold border-b border-gray-300 pb-2 mb-4">
          Verification Receipt
        </h2>

        <div className="bg-gray-100 rounded p-4 font-mono text-xs space-y-2">
          <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <span className="font-bold">Commit ID:</span>
            <span className="break-all">{receipt.commit_id}</span>
            
            {bundleHash && (
              <>
                <span className="font-bold">Bundle Hash:</span>
                <span className="break-all">{bundleHash}</span>
              </>
            )}
            
            {merkleRoot && (
              <>
                <span className="font-bold">Merkle Root:</span>
                <span className="break-all">{merkleRoot}</span>
              </>
            )}
            
            {receipt.timestamp && (
              <>
                <span className="font-bold">Timestamp:</span>
                <span>{formatDate(receipt.timestamp)}</span>
              </>
            )}
            
            {receipt.sth?.tree_size !== undefined && (
              <>
                <span className="font-bold">Tree Size:</span>
                <span>{receipt.sth.tree_size}</span>
              </>
            )}
            
            {receipt.inclusion_proof && (
              <>
                <span className="font-bold">Inclusion Proof:</span>
                <span>
                  {Array.isArray(receipt.inclusion_proof)
                    ? `${receipt.inclusion_proof.length} hashes`
                    : `${(receipt.inclusion_proof as { audit_path?: string[]; hashes?: string[] }).audit_path?.length ?? (receipt.inclusion_proof as { hashes?: string[] }).hashes?.length ?? 0} hashes (leaf index: ${(receipt.inclusion_proof as { leaf_index?: number }).leaf_index ?? "N/A"})`}
                </span>
              </>
            )}
          </div>
        </div>

        <p className="text-xs text-gray-500 mt-3">
          Full verification requires the st-verify CLI tool. Download bundle.json and receipt.json 
          from the application to perform cryptographic verification.
        </p>
      </section>

      {/* Footer */}
      <footer className="border-t-2 border-gray-900 pt-4 mt-8 text-xs text-gray-500">
        <p>
          Generated by Socratic Trident • Verifiable epistemic assistant
        </p>
        <p className="mt-1">
          This document represents a point-in-time snapshot. For the authoritative record,
          refer to the cryptographic receipt and transparency log.
        </p>
      </footer>
    </div>
  );
}

// ============================================
// Main Print/Export Component
// ============================================

export function PrintExportView({
  bundle,
  receipt,
  verificationResult,
  debugHistory,
}: PrintExportViewProps) {
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [includeDebugHistory, setIncludeDebugHistory] = useState(false);
  const printContentRef = useRef<HTMLDivElement>(null);
  const toast = useToast();

  const { positions, synthesis, evidencePack, decisionSupport } = useMemo(
    () => buildDebateResultsViewModel(bundle),
    [bundle]
  );

  // Print handler
  const handlePrint = useCallback(() => {
    setIsPreviewOpen(true);
    // Use setTimeout to ensure preview is rendered before print
    setTimeout(() => {
      window.print();
    }, 100);
  }, []);

  // Export to HTML handler
  const handleExportHtml = useCallback(() => {
    if (!printContentRef.current) return;

    const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Socratic Trident - Debate Summary - ${bundle.session_id}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.5; color: #1a1a1a; background: #fff; }
    .print-content { max-width: 800px; margin: 0 auto; padding: 2rem; }
    header { border-bottom: 2px solid #1a1a1a; padding-bottom: 1rem; margin-bottom: 1.5rem; }
    h1 { font-size: 1.5rem; font-weight: bold; margin-bottom: 0.25rem; }
    h2 { font-size: 1.25rem; font-weight: bold; border-bottom: 1px solid #ddd; padding-bottom: 0.5rem; margin-bottom: 1rem; }
    h3, h4 { font-size: 0.75rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: #666; margin-bottom: 0.5rem; }
    section { margin-bottom: 2rem; }
    .position-card { border: 1px solid #ddd; border-radius: 0.25rem; padding: 1rem; background: #f9f9f9; margin-bottom: 1rem; }
    .stance-badge { display: inline-block; padding: 0.25rem 0.5rem; font-size: 0.75rem; font-weight: bold; border-radius: 0.25rem; background: #1a1a1a; color: #fff; }
    .citation { border-left: 4px solid #ddd; padding-left: 1rem; padding-top: 0.5rem; padding-bottom: 0.5rem; margin-bottom: 0.75rem; }
    .receipt-box { background: #f0f0f0; border-radius: 0.25rem; padding: 1rem; font-family: monospace; font-size: 0.75rem; }
    .receipt-row { display: grid; grid-template-columns: 120px 1fr; gap: 1rem; margin-bottom: 0.25rem; }
    .receipt-label { font-weight: bold; }
    ul, ol { padding-left: 1.5rem; }
    li { margin-bottom: 0.25rem; }
    code { background: #e0e0e0; padding: 0.125rem 0.25rem; border-radius: 0.125rem; font-family: monospace; font-size: 0.75rem; }
    footer { border-top: 2px solid #1a1a1a; padding-top: 1rem; margin-top: 2rem; font-size: 0.75rem; color: #666; }
    @media print { body { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
  </style>
</head>
<body>
  ${printContentRef.current.innerHTML}
</body>
</html>
    `.trim();

    const blob = new Blob([htmlContent], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `debate-summary-${bundle.session_id}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    
    toast.success("Exported", "HTML summary downloaded");
  }, [bundle.session_id, toast]);

  // Copy as plain text (using shared export utility)
  const handleCopyText = useCallback(async () => {
    const text = generatePlainText(bundle, receipt);
    
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success("Copied", "Summary copied to clipboard");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Copy failed", "Unable to copy to clipboard");
    }
  }, [bundle, receipt, toast]);

  // Export bundle as ZIP
  const handleExportBundle = useCallback(async () => {
    setIsExporting(true);
    try {
      const result = await downloadExportZip(bundle, receipt, {
        includeDebugHistory,
        debugHistory:
          includeDebugHistory && debugHistory && debugHistory.length > 0
            ? debugHistory
            : undefined,
        verificationResult: verificationResult || undefined,
      });
      toast.success(
        "Bundle exported",
        `Downloaded ${result.filename} with ${result.files.length} files`
      );
    } catch (err) {
      toast.error("Export failed", "Unable to generate export bundle");
      console.error("Export error:", err);
    } finally {
      setIsExporting(false);
    }
  }, [bundle, receipt, includeDebugHistory, debugHistory, verificationResult, toast]);

  // PDF export via print dialog
  const handleExportPdf = useCallback(() => {
    openHtmlForPdf(bundle, receipt);
    toast.info(
      "Print dialog opened",
      "Select 'Save as PDF' as the destination to export"
    );
  }, [bundle, receipt, toast]);

  return (
    <>
      {/* Always mounted so HTML export can read innerHTML without opening print preview */}
      <div ref={printContentRef} className="sr-only" aria-hidden="true">
        <PrintContent
          bundle={bundle}
          receipt={receipt}
          positions={positions}
          synthesis={synthesis}
          evidencePack={evidencePack}
          decisionSupport={decisionSupport}
        />
      </div>

      {/* Export Buttons */}
      <div className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-4">
        <div className="space-y-1">
          <h4 className="font-medium text-foreground">Export & print</h4>
          <p className="text-xs text-muted-foreground">
            Download full artifacts, save a printable report, or copy a plain text summary.
          </p>
        </div>

        {/* Primary Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="default"
            size="sm"
            onClick={handleExportBundle}
            disabled={isExporting}
            data-testid="export-bundle-btn"
          >
            <FileArchive className="h-4 w-4 mr-2" />
            {isExporting ? "Exporting..." : "Export Bundle"}
          </Button>
          <Button variant="outline" size="sm" onClick={handlePrint}>
            <Printer className="h-4 w-4 mr-2" />
            Print
          </Button>
          <Button variant="outline" size="sm" onClick={handleExportPdf}>
            <FileText className="h-4 w-4 mr-2" />
            Save as PDF
          </Button>
        </div>

        {/* Secondary Actions */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/60">
          <Button variant="ghost" size="sm" onClick={handleExportHtml}>
            <Download className="h-4 w-4 mr-2" />
            HTML Only
          </Button>
          <Button variant="ghost" size="sm" onClick={handleCopyText}>
            {copied ? (
              <>
                <Check className="h-4 w-4 mr-2 text-pro" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-4 w-4 mr-2" />
                Copy Text
              </>
            )}
          </Button>
        </div>

        {/* Privacy Toggle */}
        <div className="flex items-center gap-2 pt-2 border-t border-border/60">
          <Switch
            id="include-debug"
            checked={includeDebugHistory}
            onCheckedChange={setIncludeDebugHistory}
            aria-describedby="debug-hint"
          />
          <Label htmlFor="include-debug" className="text-xs text-muted-foreground cursor-pointer">
            Include debug request history
          </Label>
          <span id="debug-hint" className="sr-only">
            When enabled, export will include API request history from debug panel
          </span>
        </div>
      </div>

      {/* Print Preview Modal */}
      {isPreviewOpen && (
        <div className="fixed inset-0 z-[100] bg-black/50 overflow-auto print:bg-transparent">
          <div className="min-h-screen flex items-start justify-center py-8 print:py-0">
            {/* Close button (hidden in print) */}
            <button
              onClick={() => setIsPreviewOpen(false)}
              className="fixed top-4 right-4 z-10 p-2 bg-white rounded-full shadow-lg print:hidden"
              aria-label="Close preview"
            >
              <X className="h-5 w-5" />
            </button>

            {/* Print Content */}
            <div className="bg-white shadow-2xl print:shadow-none">
              <PrintContent
                bundle={bundle}
                receipt={receipt}
                positions={positions}
                synthesis={synthesis}
                evidencePack={evidencePack}
                decisionSupport={decisionSupport}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
