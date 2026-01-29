import { useState, useCallback, useRef } from "react";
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
} from "@/lib/types";
import type { FullVerificationResult } from "@/lib/verifier-shim";

// ============================================
// Types
// ============================================

interface PrintExportViewProps {
  bundle: ResponseBundle;
  receipt: CommitReceipt;
  verificationResult?: FullVerificationResult | null;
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
}: {
  bundle: ResponseBundle;
  receipt: CommitReceipt;
  positions: Position[];
  synthesis: Synthesis | null;
  evidencePack: Record<string, EvidenceItem>;
}) {
  const citations = extractAllCitations(positions);
  const bundleHash = bundle.commitment?.bundle_hash || receipt.bundle_hash || receipt.leaf_hash;
  const merkleRoot = bundle.commitment?.merkle_root || receipt.merkle_root || receipt.sth?.root_hash;

  return (
    <div className="print-content bg-white text-black p-8 max-w-4xl mx-auto font-sans">
      {/* Header */}
      <header className="border-b-2 border-gray-900 pb-4 mb-6">
        <h1 className="text-2xl font-bold mb-1">Socratic Trident - Debate Summary</h1>
        <p className="text-sm text-gray-600">
          Session: {bundle.session_id} | Generated: {formatDate(bundle.created_at)}
        </p>
      </header>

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
                  const cruxText = typeof crux === "string" ? crux : crux?.text || "";
                  return <li key={i}>{cruxText}</li>;
                })}
              </ul>
            </div>
          )}

          {synthesis.next_questions && synthesis.next_questions.length > 0 && (
            <div className="mb-4">
              <h3 className="font-semibold text-sm uppercase tracking-wide text-gray-600 mb-2">
                Questions for Further Inquiry
              </h3>
              <ol className="list-decimal list-inside space-y-1">
                {synthesis.next_questions.map((q, i) => (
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
                    : `${receipt.inclusion_proof.hashes?.length || 0} hashes (leaf index: ${receipt.inclusion_proof.leaf_index ?? "N/A"})`}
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

export function PrintExportView({ bundle, receipt, verificationResult }: PrintExportViewProps) {
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [includeDebugHistory, setIncludeDebugHistory] = useState(false);
  const printContentRef = useRef<HTMLDivElement>(null);
  const toast = useToast();

  // Extract data
  const debateOutput = bundle.debate?.debate_output;
  const positions = debateOutput?.positions || bundle.positions || [];
  const synthesis = debateOutput?.synthesis || (bundle.synthesis as Synthesis) || null;
  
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
        // Note: actual debug history would be passed from parent if enabled
        debugHistory: includeDebugHistory ? [] : undefined,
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
  }, [bundle, receipt, includeDebugHistory, verificationResult, toast]);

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
      {/* Export Buttons */}
      <div className="space-y-3">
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
        <div className="flex flex-wrap items-center gap-2">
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
        <div className="flex items-center gap-2 pt-2 border-t border-border/50">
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
            <div ref={printContentRef} className="bg-white shadow-2xl print:shadow-none">
              <PrintContent
                bundle={bundle}
                receipt={receipt}
                positions={positions}
                synthesis={synthesis}
                evidencePack={evidencePack}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
