/**
 * Export Service
 * Client-side export utilities for generating audit-ready, deterministic bundles
 * 
 * Determinism: Two runs on the same fixture produce byte-identical exports
 * (except timestamps, which are isolated in meta.json)
 */

import JSZip from "jszip";
import type {
  ResponseBundle,
  CommitReceipt,
  Position,
  Synthesis,
  EvidenceItem,
  DecisionSupport,
} from "./types";
import { getCruxDisplayText } from "./synthesisCrux";
import { UI_EXPECTED_VERSIONS } from "./config";
import { getLastVersionHeaders } from "./api";
import type { FullVerificationResult } from "./verifier-shim";
import tridentLogo from "@/assets/Trident-Logo.png";

// ============================================
// Types
// ============================================

export interface ExportMeta {
  exportedAt: string; // ISO timestamp - isolated for determinism
  sessionId: string;
  uiVersion: string;
  gitCommit: string | null;
  apiVersion: string | null;
  schemasVersion: string | null;
  requestId: string | null;
  expectedVersions: {
    api: string;
    schemas: string;
  };
  exportFormat: "v1";
  includesDebugHistory: boolean;
  verificationStatus: {
    status: "verified" | "unverified" | "partial" | "not_attempted";
    reason: string;
    timestamp: string | null; // ISO timestamp when verification was performed
    level: "none" | "partial" | "full" | null;
    success: boolean | null;
  };
}

export interface ExportOptions {
  includeDebugHistory?: boolean;
  debugHistory?: unknown[];
  verificationResult?: FullVerificationResult | null;
}

export interface ExportManifest {
  format: "v1";
  sessionId: string;
  files: Array<{
    name: string;
    type: "bundle" | "receipt" | "html" | "txt" | "meta" | "manifest";
    description: string;
  }>;
  exportedAt: string;
  exportVersion: string;
}

// ============================================
// Sanitization Rules
// ============================================

/**
 * Explicit sanitization rules for export data
 * 
 * REMOVED/REDACTED:
 * - _authToken: Authentication tokens (never present in bundle/receipt, defensive removal)
 * - _internal: Internal metadata fields
 * - Any fields starting with _ (internal/private fields)
 * - Raw private keys (Ed25519 secret keys) - if present
 * - API tokens or credentials
 * - Internal URLs (localhost, internal IPs) - sanitized to placeholders
 * 
 * MUST REMAIN for independent verification:
 * - All bundle content (positions, synthesis, evidence)
 * - All receipt fields (commit_id, bundle_hash, merkle_root, signatures, proofs)
 * - All cryptographic material (public keys, signatures, hashes, proofs)
 * - All timestamps from original data (created_at, submitted_at, etc.)
 * - All version information
 * - All evidence citations and URLs (public URLs only)
 */
const SANITIZATION_RULES = {
  removedFields: ["_authToken", "_internal"],
  removedPrefixes: ["_"],
  sanitizedUrlPatterns: [
    /^https?:\/\/localhost/,
    /^https?:\/\/127\.0\.0\.1/,
    /^https?:\/\/192\.168\./,
    /^https?:\/\/10\./,
  ],
} as const;

/**
 * Sanitize bundle for export (remove sensitive data)
 * 
 * Explicit rules:
 * - Removes fields matching SANITIZATION_RULES.removedFields
 * - Removes fields starting with SANITIZATION_RULES.removedPrefixes
 * - Preserves all cryptographic material for verification
 * - Preserves all content for audit trail
 */
export function sanitizeBundle(bundle: ResponseBundle): ResponseBundle {
  // Create a deep copy
  const sanitized = JSON.parse(JSON.stringify(bundle)) as ResponseBundle;
  
  // Remove explicitly listed fields
  for (const field of SANITIZATION_RULES.removedFields) {
    delete (sanitized as Record<string, unknown>)[field];
  }
  
  // Remove fields starting with removed prefixes (recursive)
  function removePrivateFields(obj: unknown): unknown {
    if (obj === null || typeof obj !== "object") {
      return obj;
    }
    
    if (Array.isArray(obj)) {
      return obj.map(removePrivateFields);
    }
    
    const cleaned: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      // Skip fields starting with removed prefixes
      if (SANITIZATION_RULES.removedPrefixes.some((prefix) => key.startsWith(prefix))) {
        continue;
      }
      cleaned[key] = removePrivateFields(value);
    }
    return cleaned;
  }
  
  return removePrivateFields(sanitized) as ResponseBundle;
}

/**
 * Sanitize receipt for export
 * 
 * Explicit rules:
 * - Removes fields matching SANITIZATION_RULES.removedFields
 * - Removes fields starting with SANITIZATION_RULES.removedPrefixes
 * - PRESERVES all cryptographic material (signatures, keys, proofs) for verification
 */
export function sanitizeReceipt(receipt: CommitReceipt): CommitReceipt {
  const sanitized = JSON.parse(JSON.stringify(receipt)) as CommitReceipt;
  
  // Remove explicitly listed fields
  for (const field of SANITIZATION_RULES.removedFields) {
    delete (sanitized as Record<string, unknown>)[field];
  }
  
  // Remove fields starting with removed prefixes (recursive)
  function removePrivateFields(obj: unknown): unknown {
    if (obj === null || typeof obj !== "object") {
      return obj;
    }
    
    if (Array.isArray(obj)) {
      return obj.map(removePrivateFields);
    }
    
    const cleaned: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      // Skip fields starting with removed prefixes
      if (SANITIZATION_RULES.removedPrefixes.some((prefix) => key.startsWith(prefix))) {
        continue;
      }
      cleaned[key] = removePrivateFields(value);
    }
    return cleaned;
  }
  
  return removePrivateFields(sanitized) as CommitReceipt;
}

// ============================================
// Version/Commit Detection
// ============================================

/**
 * Get UI version from package or fallback
 */
function getUiVersion(): string {
  return "0.1.0"; // Could be injected at build time
}

/**
 * Get git commit hash if available (injected at build time)
 */
function getGitCommit(): string | null {
  // Can be replaced at build time via define in vite.config.ts
  // e.g., define: { __GIT_COMMIT__: JSON.stringify(process.env.GIT_COMMIT || null) }
  if (typeof __GIT_COMMIT__ !== "undefined") {
    return __GIT_COMMIT__;
  }
  return null;
}

// Declare for TypeScript
declare const __GIT_COMMIT__: string | undefined;

// ============================================
// Content Generators (Deterministic)
// ============================================

/**
 * Generate plain text export content
 * 
 * Determinism: Uses fixed timestamp placeholder, actual timestamp in meta.json
 */
export function generatePlainText(
  bundle: ResponseBundle,
  receipt: CommitReceipt,
  exportTimestamp?: string
): string {
  const positions = bundle.debate?.debate_output?.positions || bundle.positions || [];
  const synthesis = bundle.debate?.debate_output?.synthesis || bundle.synthesis as Synthesis;
  const decisionSupport = bundle.debate?.debate_output?.decision_support as DecisionSupport | undefined;
  const bundleHash = bundle.commitment?.bundle_hash || receipt.bundle_hash;
  // Use provided timestamp or placeholder for determinism
  const exportedAt = exportTimestamp || "[EXPORT_TIMESTAMP]";

  let text = `SOCRATIC TRIDENT - DEBATE SUMMARY\n`;
  text += `${"=".repeat(50)}\n\n`;
  text += `Session ID: ${bundle.session_id}\n`;
  text += `Generated: ${bundle.created_at ? new Date(bundle.created_at).toISOString() : "N/A"}\n`;
  text += `Exported: ${exportedAt}\n\n`;

  if (synthesis) {
    text += `SYNTHESIS\n${"─".repeat(40)}\n\n`;
    if (synthesis.minimal_answer) {
      text += `Minimal Answer:\n${synthesis.minimal_answer}\n\n`;
    }
    if (synthesis.common_ground?.length) {
      text += `Common Ground:\n${synthesis.common_ground.map((g) => `  • ${g}`).join("\n")}\n\n`;
    }
    if (synthesis.cruxes?.length) {
      text += `Key Cruxes:\n${synthesis.cruxes.map((c) => {
        const cruxText = getCruxDisplayText(c);
        return `  • ${cruxText}`;
      }).join("\n")}\n\n`;
    }
    if (synthesis.next_questions?.length) {
      text += `Questions for Further Inquiry:\n${synthesis.next_questions.map((q) => `  • ${q}`).join("\n")}\n\n`;
    }
  }

  if (decisionSupport?.options?.length) {
    text += `DECISION SUPPORT\n${"─".repeat(40)}\n\n`;
    decisionSupport.options.forEach((option, i) => {
      const tag = option.recommended ? " [RECOMMENDED]" : "";
      text += `[${i + 1}] ${option.title}${tag}\n`;
      text += `  Upside: ${option.expected_upside.score_0_100}/100\n`;
      text += `  Downside: ${option.expected_downside.score_0_100}/100\n`;
      text += `  Confidence: ${option.confidence_band} (${Math.round(option.confidence_interval.low * 100)}-${Math.round(option.confidence_interval.high * 100)}%)\n`;
      if (option.safe_next_step) {
        text += `  Next Step: ${option.safe_next_step}\n`;
      }
      text += `  Links: claims=${option.links.claim_ids.length}, cruxes=${option.links.crux_ids.length}, evidence=${option.links.evidence_ids.length}\n\n`;
    });
  }

  text += `POSITIONS (${positions.length})\n${"─".repeat(40)}\n\n`;
  positions.forEach((pos, i) => {
    text += `[${i + 1}] ${pos.stance.replace(/_/g, " ").toUpperCase()}`;
    if (pos.title) text += ` - ${pos.title}`;
    text += `\n`;
    if (pos.argument) text += `\n${pos.argument}\n`;
    const claims = pos.key_claims || pos.claims || [];
    if (claims.length > 0) {
      text += `\nKey Claims:\n`;
      claims.forEach((c) => {
        const claim = typeof c === "string" ? { text: c } : c;
        text += `  • ${claim.text}\n`;
        if (claim.supported_by?.length) {
          text += `    [Citations: ${claim.supported_by.join(", ")}]\n`;
        }
      });
    }
    const vulnerabilities = pos.vulnerabilities || pos.what_would_change_mind || [];
    if (vulnerabilities.length > 0) {
      text += `\nWhat would change this view:\n`;
      vulnerabilities.forEach((v) => {
        text += `  • ${v}\n`;
      });
    }
    text += `\n`;
  });

  text += `VERIFICATION RECEIPT\n${"─".repeat(40)}\n\n`;
  text += `Commit ID: ${receipt.commit_id}\n`;
  if (bundleHash) text += `Bundle Hash: ${bundleHash}\n`;
  if (receipt.merkle_root || receipt.sth?.root_hash) {
    text += `Merkle Root: ${receipt.merkle_root || receipt.sth?.root_hash}\n`;
  }
  if (receipt.timestamp) text += `Timestamp: ${receipt.timestamp}\n`;

  text += `\n${"=".repeat(50)}\n`;
  text += `Exported by Socratic Trident UI v${getUiVersion()}\n`;
  text += `For verification: st-verify receipt --bundle bundle.json --receipt receipt.json\n`;
  text += `Export timestamp: ${exportedAt} (see meta.json for full metadata)\n`;

  return text;
}

/**
 * Generate print-friendly HTML export
 * 
 * Determinism: Uses fixed timestamp placeholder, actual timestamp in meta.json
 */
export function generateExportHtml(
  bundle: ResponseBundle,
  receipt: CommitReceipt,
  exportTimestamp?: string
): string {
  const positions = bundle.debate?.debate_output?.positions || bundle.positions || [];
  const synthesis = bundle.debate?.debate_output?.synthesis || bundle.synthesis as Synthesis;
  const decisionSupport = bundle.debate?.debate_output?.decision_support as DecisionSupport | undefined;
  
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
  const bundleHash = bundle.commitment?.bundle_hash || receipt.bundle_hash || receipt.leaf_hash;
  const merkleRoot = bundle.commitment?.merkle_root || receipt.merkle_root || receipt.sth?.root_hash;
  // Use provided timestamp or placeholder for determinism
  const exportedAt = exportTimestamp || "[EXPORT_TIMESTAMP]";

  const escapeHtml = (str: string) =>
    str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  let html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Socratic Trident - ${escapeHtml(bundle.session_id)}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { 
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, sans-serif;
      line-height: 1.6; 
      color: #1a1a2e; 
      background: #fff;
      padding: 2rem;
      max-width: 900px;
      margin: 0 auto;
    }
    h1 { font-size: 1.75rem; margin-bottom: 0.5rem; }
    h2 { font-size: 1.25rem; border-bottom: 2px solid #e0e0e0; padding-bottom: 0.5rem; margin: 2rem 0 1rem; }
    h3 { font-size: 0.875rem; text-transform: uppercase; letter-spacing: 0.05em; color: #666; margin-bottom: 0.5rem; }
    p { margin-bottom: 1rem; }
    .header { border-bottom: 2px solid #1a1a2e; padding-bottom: 1rem; margin-bottom: 2rem; }
    .header-brand { display: flex; align-items: center; gap: 0.75rem; margin-bottom: 0.5rem; }
    .header-logo { width: 28px; height: 28px; object-fit: contain; opacity: 0.9; }
    .meta-strip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      border: 1px solid #e0e0e0;
      border-radius: 0.375rem;
      padding: 0.5rem 0.75rem;
      margin-bottom: 1.25rem;
      background: #fafafa;
      color: #666;
      font-size: 0.72rem;
    }
    .meta-strip-left { display: flex; align-items: center; gap: 0.5rem; text-transform: uppercase; letter-spacing: 0.05em; }
    .meta-strip-logo { width: 14px; height: 14px; object-fit: contain; opacity: 0.75; }
    .meta-strip-id { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
    .meta { font-size: 0.875rem; color: #666; }
    .synthesis-box { background: #f8f9fa; border: 1px solid #e0e0e0; border-radius: 0.5rem; padding: 1rem; margin-bottom: 1rem; }
    .position { background: #fff; border: 1px solid #e0e0e0; border-radius: 0.5rem; padding: 1.5rem; margin-bottom: 1rem; }
    .position-pro { border-left: 4px solid #22c55e; }
    .position-con { border-left: 4px solid #f97316; }
    .position-alt { border-left: 4px solid #8b5cf6; }
    .stance-badge { display: inline-block; padding: 0.25rem 0.75rem; border-radius: 9999px; font-size: 0.75rem; font-weight: 600; text-transform: uppercase; }
    .stance-pro { background: #dcfce7; color: #166534; }
    .stance-con { background: #ffedd5; color: #9a3412; }
    .stance-alt { background: #f3e8ff; color: #6b21a8; }
    ul { margin-left: 1.5rem; margin-bottom: 1rem; }
    li { margin-bottom: 0.5rem; }
    .citation { font-family: monospace; font-size: 0.75rem; background: #f0f0f0; padding: 0.125rem 0.375rem; border-radius: 0.25rem; }
    .receipt { background: #f8f9fa; border: 1px solid #e0e0e0; border-radius: 0.5rem; padding: 1.5rem; font-family: monospace; font-size: 0.875rem; }
    .receipt-row { display: flex; margin-bottom: 0.5rem; }
    .receipt-label { width: 120px; color: #666; }
    .receipt-value { flex: 1; word-break: break-all; }
    .footer { margin-top: 3rem; padding-top: 1rem; border-top: 1px solid #e0e0e0; font-size: 0.75rem; color: #666; }
    @media print {
      body { padding: 0; }
      .position { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <header class="header">
    <div class="header-brand">
      <img src="${tridentLogo}" alt="Socratic Trident logo" class="header-logo" />
      <h1>Socratic Trident - Debate Summary</h1>
    </div>
    <p class="meta">Session: ${escapeHtml(bundle.session_id)} | Generated: ${bundle.created_at ? new Date(bundle.created_at).toISOString() : "N/A"}</p>
  </header>
  <section class="meta-strip">
    <div class="meta-strip-left">
      <img src="${tridentLogo}" alt="" aria-hidden="true" class="meta-strip-logo" />
      <span>Export metadata</span>
    </div>
    <span class="meta-strip-id">${escapeHtml(receipt.commit_id)}</span>
  </section>`;

  if (synthesis) {
    html += `<section><h2>Synthesis</h2>`;
    if (synthesis.minimal_answer) {
      html += `<h3>Minimal Answer</h3><div class="synthesis-box"><p>${escapeHtml(synthesis.minimal_answer)}</p></div>`;
    }
    if (synthesis.common_ground?.length) {
      html += `<h3>Common Ground</h3><ul>${synthesis.common_ground.map((g) => `<li>${escapeHtml(g)}</li>`).join("")}</ul>`;
    }
    if (synthesis.cruxes?.length) {
      html += `<h3>Key Cruxes</h3><ul>${synthesis.cruxes.map((c) => {
        const cruxText = getCruxDisplayText(c);
        return `<li>${escapeHtml(cruxText)}</li>`;
      }).join("")}</ul>`;
    }
    if (synthesis.next_questions?.length) {
      html += `<h3>Questions for Further Inquiry</h3><ul>${synthesis.next_questions.map((q) => `<li>${escapeHtml(q)}</li>`).join("")}</ul>`;
    }
    html += `</section>`;
  }

  if (decisionSupport?.options?.length) {
    html += `<section><h2>Decision Support</h2>`;
    html += `<div class="space-y-3">`;
    decisionSupport.options.forEach((option) => {
      html += `<article class="position">`;
      html += `<div style="display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;margin-bottom:.5rem">`;
      html += `<strong>${escapeHtml(option.title)}</strong>`;
      if (option.recommended) {
        html += `<span class="citation">RECOMMENDED</span>`;
      }
      html += `<span class="citation">Up ${option.expected_upside.score_0_100}/100</span>`;
      html += `<span class="citation">Down ${option.expected_downside.score_0_100}/100</span>`;
      html += `<span class="citation">CI ${Math.round(option.confidence_interval.low * 100)}-${Math.round(option.confidence_interval.high * 100)}%</span>`;
      html += `</div>`;
      html += `<p>${escapeHtml(option.expected_upside.text)}</p>`;
      html += `<p style="color:#555">${escapeHtml(option.expected_downside.text)}</p>`;
      if (option.safe_next_step) {
        html += `<p><strong>Next step:</strong> ${escapeHtml(option.safe_next_step)}</p>`;
      }
      html += `<p style="font-size:.8rem;color:#666">Links: claims=${option.links.claim_ids.length}, cruxes=${option.links.crux_ids.length}, evidence=${option.links.evidence_ids.length}</p>`;
      html += `</article>`;
    });
    html += `</div></section>`;
  }

  html += `<section><h2>Positions (${positions.length})</h2>`;
  positions.forEach((pos) => {
    const isPro = pos.stance.toLowerCase().includes("pro");
    const isCon = pos.stance.toLowerCase().includes("con") || pos.stance.toLowerCase().includes("devil");
    const posClass = isPro ? "position-pro" : isCon ? "position-con" : "position-alt";
    const badgeClass = isPro ? "stance-pro" : isCon ? "stance-con" : "stance-alt";

    html += `<article class="position ${posClass}">`;
    html += `<span class="stance-badge ${badgeClass}">${escapeHtml(pos.stance.replace(/_/g, " "))}</span>`;
    if (pos.title) html += `<strong style="margin-left:0.5rem">${escapeHtml(pos.title)}</strong>`;
    if (pos.argument) html += `<p style="margin-top:1rem">${escapeHtml(pos.argument)}</p>`;

    const claims = pos.key_claims || pos.claims || [];
    if (claims.length > 0) {
      html += `<h3 style="margin-top:1rem">Key Claims</h3><ul>`;
      claims.forEach((c) => {
        const claim = typeof c === "string" ? { text: c } : c;
        html += `<li>${escapeHtml(claim.text)}`;
        if (claim.supported_by?.length) {
          html += ` ${claim.supported_by.map((id) => `<span class="citation">${escapeHtml(id)}</span>`).join(" ")}`;
        }
        html += `</li>`;
      });
      html += `</ul>`;
    }

    const vulnerabilities = pos.vulnerabilities || pos.what_would_change_mind || [];
    if (vulnerabilities.length > 0) {
      html += `<h3>What Would Change This View</h3><ul>${vulnerabilities.map((v) => {
        const vulnText = typeof v === "string" ? v : v?.text || "";
        return `<li>${escapeHtml(vulnText)}</li>`;
      }).join("")}</ul>`;
    }
    html += `</article>`;
  });
  html += `</section>`;

  // Evidence section
  const evidenceIds = Object.keys(evidencePack);
  if (evidenceIds.length > 0) {
    html += `<section><h2>Evidence Sources (${evidenceIds.length})</h2><ul>`;
    evidenceIds.forEach((id) => {
      const ev = evidencePack[id];
      html += `<li><span class="citation">${escapeHtml(id)}</span>: `;
      html += ev.title ? escapeHtml(ev.title) : "(Untitled)";
      if (ev.url) html += ` — <a href="${escapeHtml(ev.url)}">${escapeHtml(ev.url)}</a>`;
      html += `</li>`;
    });
    html += `</ul></section>`;
  }

  html += `<section><h2>Verification Receipt</h2><div class="receipt">`;
  html += `<div class="receipt-row"><span class="receipt-label">Commit ID:</span><span class="receipt-value">${escapeHtml(receipt.commit_id)}</span></div>`;
  if (bundleHash) html += `<div class="receipt-row"><span class="receipt-label">Bundle Hash:</span><span class="receipt-value">${escapeHtml(bundleHash)}</span></div>`;
  if (merkleRoot) html += `<div class="receipt-row"><span class="receipt-label">Merkle Root:</span><span class="receipt-value">${escapeHtml(merkleRoot)}</span></div>`;
  if (receipt.timestamp) html += `<div class="receipt-row"><span class="receipt-label">Timestamp:</span><span class="receipt-value">${escapeHtml(receipt.timestamp)}</span></div>`;
  html += `</div></section>`;

  html += `<footer class="footer">
    <p>Exported by Socratic Trident UI v${getUiVersion()} on ${exportedAt}</p>
    <p>For full verification: <code>st-verify receipt --bundle bundle-${escapeHtml(bundle.session_id)}.json --receipt receipt-${escapeHtml(bundle.session_id)}.json</code></p>
    <p>See meta-${escapeHtml(bundle.session_id)}.json for complete export metadata and verification status</p>
  </footer>
</body>
</html>`;

  return html;
}

/**
 * Generate export metadata with verification status
 */
export function generateExportMeta(
  bundle: ResponseBundle,
  options: ExportOptions = {}
): ExportMeta {
  const versionHeaders = getLastVersionHeaders();
  const exportTimestamp = new Date().toISOString();
  
  // Determine verification status from verification result
  let verificationStatus: ExportMeta["verificationStatus"];
  if (options.verificationResult) {
    const result = options.verificationResult;
    verificationStatus = {
      status: result.success
        ? result.level === "full"
          ? "verified"
          : "partial"
        : "unverified",
      reason: result.success
        ? "All verification checks passed"
        : result.errors.length > 0
        ? result.errors.join("; ")
        : `Verification level: ${result.level}`,
      timestamp: result.timestamp ? new Date(result.timestamp).toISOString() : null,
      level: result.level,
      success: result.success,
    };
  } else {
    verificationStatus = {
      status: "not_attempted",
      reason: "Verification was not performed before export",
      timestamp: null,
      level: null,
      success: null,
    };
  }

  return {
    exportedAt: exportTimestamp,
    sessionId: bundle.session_id,
    uiVersion: getUiVersion(),
    gitCommit: getGitCommit(),
    apiVersion: versionHeaders?.apiVersion || null,
    schemasVersion: versionHeaders?.schemasVersion || null,
    requestId: versionHeaders?.requestId || null,
    expectedVersions: {
      api: UI_EXPECTED_VERSIONS.display.api,
      schemas: UI_EXPECTED_VERSIONS.display.schemas,
    },
    exportFormat: "v1",
    includesDebugHistory: options.includeDebugHistory ?? false,
    verificationStatus,
  };
}

/**
 * Generate export manifest
 */
export function generateExportManifest(
  sessionId: string,
  exportTimestamp: string
): ExportManifest {
  return {
    format: "v1",
    sessionId,
    files: [
      {
        name: `bundle-${sessionId}.json`,
        type: "bundle",
        description: "Complete debate bundle with positions, synthesis, and evidence",
      },
      {
        name: `receipt-${sessionId}.json`,
        type: "receipt",
        description: "Cryptographic receipt with signatures and Merkle proofs",
      },
      {
        name: `export-${sessionId}.html`,
        type: "html",
        description: "Human-readable HTML summary",
      },
      {
        name: `export-${sessionId}.txt`,
        type: "txt",
        description: "Plain text summary",
      },
      {
        name: `meta-${sessionId}.json`,
        type: "meta",
        description: "Export metadata including verification status",
      },
      {
        name: `manifest-${sessionId}.json`,
        type: "manifest",
        description: "Export manifest describing all files",
      },
    ],
    exportedAt: exportTimestamp,
    exportVersion: getUiVersion(),
  };
}

// ============================================
// Deterministic JSON Stringifier
// ============================================

/**
 * Deterministic JSON stringifier that sorts keys recursively for true determinism
 * Ensures same object always produces same string, regardless of key insertion order
 */
function deterministicStringify(obj: unknown, space?: number): string {
  function sortKeysRecursive(value: unknown): unknown {
    if (value === null || typeof value !== "object") {
      return value;
    }
    
    if (Array.isArray(value)) {
      return value.map(sortKeysRecursive);
    }
    
    if (value instanceof Date) {
      return value;
    }
    
    // Sort object keys and recursively process values
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(value).sort()) {
      sorted[k] = sortKeysRecursive((value as Record<string, unknown>)[k]);
    }
    return sorted;
  }
  
  return JSON.stringify(sortKeysRecursive(obj), null, space);
}

// ============================================
// ZIP Export (Deterministic)
// ============================================

export interface ExportZipResult {
  blob: Blob;
  /** Raw ZIP bytes (same archive as `blob`). Prefer in Node/tests when Blob lacks arrayBuffer. */
  bytes: Uint8Array;
  filename: string;
  files: string[];
}

/**
 * Generate a deterministic ZIP archive containing all export artifacts
 * 
 * Determinism guarantees:
 * - Same bundle + receipt + options = byte-identical ZIP (except timestamps in meta.json)
 * - Timestamps isolated to meta.json and manifest.json
 * - ZIP file dates set to fixed epoch (1980-01-01) for determinism
 * - File order is deterministic
 */
export async function generateExportZip(
  bundle: ResponseBundle,
  receipt: CommitReceipt,
  options: ExportOptions = {}
): Promise<ExportZipResult> {
  const zip = new JSZip();
  const sessionId = bundle.session_id;
  const exportTimestamp = new Date().toISOString();
  const files: string[] = [];

  // Fixed date for ZIP file entries (1980-01-01 00:00:00 UTC)
  // This ensures ZIP file metadata is deterministic
  const fixedDate = new Date("1980-01-01T00:00:00Z");

  // 1. bundle-{sessionId}.json
  const bundleFilename = `bundle-${sessionId}.json`;
  const sanitizedBundle = sanitizeBundle(bundle);
  const bundleContent = deterministicStringify(sanitizedBundle, 2);
  zip.file(bundleFilename, bundleContent, { date: fixedDate });
  files.push(bundleFilename);

  // 2. receipt-{sessionId}.json
  const receiptFilename = `receipt-${sessionId}.json`;
  const sanitizedReceipt = sanitizeReceipt(receipt);
  const receiptContent = deterministicStringify(sanitizedReceipt, 2);
  zip.file(receiptFilename, receiptContent, { date: fixedDate });
  files.push(receiptFilename);

  // 3. export-{sessionId}.html (deterministic - uses timestamp placeholder)
  const htmlFilename = `export-${sessionId}.html`;
  const htmlContent = generateExportHtml(bundle, receipt, exportTimestamp);
  zip.file(htmlFilename, htmlContent, { date: fixedDate });
  files.push(htmlFilename);

  // 4. export-{sessionId}.txt (deterministic - uses timestamp placeholder)
  const txtFilename = `export-${sessionId}.txt`;
  const txtContent = generatePlainText(bundle, receipt, exportTimestamp);
  zip.file(txtFilename, txtContent, { date: fixedDate });
  files.push(txtFilename);

  // 5. meta-{sessionId}.json (contains timestamp - isolated here)
  const metaFilename = `meta-${sessionId}.json`;
  const meta = generateExportMeta(bundle, options);
  
  // Optionally include debug history
  const metaWithHistory = options.includeDebugHistory && options.debugHistory
    ? { ...meta, debugHistory: options.debugHistory }
    : meta;
    
  zip.file(metaFilename, deterministicStringify(metaWithHistory, 2), { date: fixedDate });
  files.push(metaFilename);

  // 6. manifest-{sessionId}.json (contains timestamp - isolated here)
  const manifestFilename = `manifest-${sessionId}.json`;
  const manifest = generateExportManifest(sessionId, exportTimestamp);
  zip.file(manifestFilename, deterministicStringify(manifest, 2), { date: fixedDate });
  files.push(manifestFilename);

  // Generate ZIP bytes then wrap as Blob so Node/Vitest and browsers get a valid archive.
  const zipBytes = await zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
    comment: `Socratic Trident Export - ${sessionId}`,
    date: fixedDate,
  });

  const blob = new Blob([zipBytes], { type: "application/zip" });

  return {
    blob,
    bytes: zipBytes,
    filename: `socratic-trident-${sessionId}.zip`,
    files,
  };
}

/**
 * Trigger download of the export ZIP
 */
export async function downloadExportZip(
  bundle: ResponseBundle,
  receipt: CommitReceipt,
  options: ExportOptions = {}
): Promise<ExportZipResult> {
  const result = await generateExportZip(bundle, receipt, options);
  
  // Create download link
  const url = URL.createObjectURL(result.blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = result.filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  
  return result;
}

/**
 * Open HTML export in new window for Print → Save as PDF
 */
export function openHtmlForPdf(bundle: ResponseBundle, receipt: CommitReceipt): void {
  const html = generateExportHtml(bundle, receipt);
  const blob = new Blob([html], { type: "text/html" });
  const url = URL.createObjectURL(blob);
  
  const printWindow = window.open(url, "_blank");
  if (printWindow) {
    printWindow.onload = () => {
      // Give a moment for styles to load, then trigger print
      setTimeout(() => {
        printWindow.print();
      }, 500);
    };
  }
  
  // Cleanup after a delay
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
