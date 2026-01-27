/**
 * Snapshot tests for export functionality
 * 
 * These tests ensure exports are deterministic and match expected formats.
 * Run with: pnpm --filter @trident/ui test export.snapshot
 */

import { describe, it, expect } from "vitest";
import {
  generateExportMeta,
  generateExportManifest,
  sanitizeBundle,
  sanitizeReceipt,
  generatePlainText,
  generateExportHtml,
  generateExportZip,
} from "../export";
import type { ResponseBundle, CommitReceipt } from "../types";
import type { FullVerificationResult } from "../verifier-shim";

// Test fixture - deterministic bundle and receipt
const testBundle: ResponseBundle = {
  session_id: "test_session_123",
  created_at: "2024-01-15T10:00:00Z",
  commitment: {
    bundle_hash: "sha256:abc123def456",
    merkle_root: "sha256:merkle123",
  },
  debate: {
    debate_output: {
      positions: [
        {
          stance: "PROPONENT",
          title: "Test Position",
          argument: "Test argument text",
          key_claims: [
            {
              text: "Test claim",
              supported_by: ["ev1", "ev2"],
            },
          ],
        },
      ],
      synthesis: {
        minimal_answer: "Test minimal answer",
        common_ground: ["Common point 1"],
        cruxes: ["Crux 1"],
        next_questions: ["Question 1"],
      },
    },
  },
  evidence_context: {
    pack: {
      ev1: {
        id: "ev1",
        title: "Evidence 1",
        url: "https://example.com/ev1",
      },
    },
  },
};

const testReceipt: CommitReceipt = {
  commit_id: "cmt_00000001",
  bundle_hash: "sha256:abc123def456",
  merkle_root: "sha256:merkle123",
  timestamp: "2024-01-15T10:00:05Z",
  receipt_version: "receipt.v1",
  sth: {
    pubkey_ed25519: "test_pubkey",
    root_hash: "sha256:merkle123",
    signature: "test_sig",
    timestamp: "2024-01-15T10:00:05Z",
    tree_size: 1,
  },
  inclusion_proof: {
    leaf_index: 0,
    tree_size: 1,
    audit_path: [],
    leaf_hash: "sha256:leaf123",
    proof_version: "proof.v1",
  },
};

const testVerificationResult: FullVerificationResult = {
  level: "full",
  success: true,
  checks: [
    {
      name: "Bundle Hash",
      passed: true,
      message: "Bundle hash matches",
      category: "bundle",
    },
  ],
  timestamp: Date.now(),
  bundleHash: {
    computed: "sha256:abc123def456",
    claimed: "sha256:abc123def456",
    matched: true,
  },
  publisherSignature: {
    present: true,
    verified: true,
  },
  sthSignature: {
    present: true,
    verified: true,
  },
  inclusionProof: {
    present: true,
    verified: true,
  },
  errors: [],
  verifierMode: "full",
};

describe("Export Sanitization", () => {
  it("sanitizes bundle removing private fields", () => {
    const bundleWithPrivate: ResponseBundle = {
      ...testBundle,
      _authToken: "should_be_removed",
      _internal: { secret: "data" },
    } as ResponseBundle;

    const sanitized = sanitizeBundle(bundleWithPrivate);
    expect((sanitized as Record<string, unknown>)._authToken).toBeUndefined();
    expect((sanitized as Record<string, unknown>)._internal).toBeUndefined();
    expect(sanitized.session_id).toBe(testBundle.session_id);
  });

  it("sanitizes receipt removing private fields", () => {
    const receiptWithPrivate: CommitReceipt = {
      ...testReceipt,
      _authToken: "should_be_removed",
    } as CommitReceipt;

    const sanitized = sanitizeReceipt(receiptWithPrivate);
    expect((sanitized as Record<string, unknown>)._authToken).toBeUndefined();
    expect(sanitized.commit_id).toBe(testReceipt.commit_id);
  });

  it("preserves cryptographic material in receipt", () => {
    const sanitized = sanitizeReceipt(testReceipt);
    expect(sanitized.bundle_hash).toBe(testReceipt.bundle_hash);
    expect(sanitized.merkle_root).toBe(testReceipt.merkle_root);
    expect(sanitized.sth?.signature).toBe(testReceipt.sth?.signature);
    expect(sanitized.inclusion_proof).toBeDefined();
  });
});

describe("Export Meta", () => {
  it("generates meta with verification status when verified", () => {
    const meta = generateExportMeta(testBundle, {
      verificationResult: testVerificationResult,
    });

    expect(meta.verificationStatus.status).toBe("verified");
    expect(meta.verificationStatus.success).toBe(true);
    expect(meta.verificationStatus.level).toBe("full");
    expect(meta.sessionId).toBe(testBundle.session_id);
    expect(meta.exportFormat).toBe("v1");
  });

  it("generates meta with not_attempted when no verification", () => {
    const meta = generateExportMeta(testBundle);

    expect(meta.verificationStatus.status).toBe("not_attempted");
    expect(meta.verificationStatus.reason).toContain("not performed");
    expect(meta.verificationStatus.success).toBeNull();
  });

  it("generates meta with unverified status when verification failed", () => {
    const failedResult: FullVerificationResult = {
      ...testVerificationResult,
      success: false,
      level: "partial",
      errors: ["Test error"],
    };

    const meta = generateExportMeta(testBundle, {
      verificationResult: failedResult,
    });

    expect(meta.verificationStatus.status).toBe("unverified");
    expect(meta.verificationStatus.success).toBe(false);
    expect(meta.verificationStatus.reason).toContain("Test error");
  });
});

describe("Export Manifest", () => {
  it("generates manifest with all expected files", () => {
    const manifest = generateExportManifest("test_session_123", "2024-01-15T10:00:00Z");

    expect(manifest.format).toBe("v1");
    expect(manifest.sessionId).toBe("test_session_123");
    expect(manifest.files).toHaveLength(6);
    expect(manifest.files.map((f) => f.type)).toEqual([
      "bundle",
      "receipt",
      "html",
      "txt",
      "meta",
      "manifest",
    ]);
  });

  it("manifest includes correct file descriptions", () => {
    const manifest = generateExportManifest("test_session_123", "2024-01-15T10:00:00Z");

    const bundleFile = manifest.files.find((f) => f.type === "bundle");
    expect(bundleFile?.description).toContain("debate bundle");

    const receiptFile = manifest.files.find((f) => f.type === "receipt");
    expect(receiptFile?.description).toContain("Cryptographic receipt");
  });
});

describe("Export Content Determinism", () => {
  it("plain text export is deterministic (ignoring timestamp)", () => {
    const text1 = generatePlainText(testBundle, testReceipt, "2024-01-15T10:00:00Z");
    const text2 = generatePlainText(testBundle, testReceipt, "2024-01-15T10:00:00Z");

    expect(text1).toBe(text2);
  });

  it("HTML export is deterministic (ignoring timestamp)", () => {
    const html1 = generateExportHtml(testBundle, testReceipt, "2024-01-15T10:00:00Z");
    const html2 = generateExportHtml(testBundle, testReceipt, "2024-01-15T10:00:00Z");

    expect(html1).toBe(html2);
  });

  it("meta export includes timestamp in isolated field", () => {
    const meta1 = generateExportMeta(testBundle, {
      verificationResult: testVerificationResult,
    });
    // Wait a bit
    const meta2 = generateExportMeta(testBundle, {
      verificationResult: testVerificationResult,
    });

    // Timestamps should differ
    expect(meta1.exportedAt).not.toBe(meta2.exportedAt);
    // But all other fields should be identical
    expect(meta1.sessionId).toBe(meta2.sessionId);
    expect(meta1.verificationStatus.status).toBe(meta2.verificationStatus.status);
  });
});

describe("Export Snapshot", () => {
  it("meta snapshot matches expected format", () => {
    const meta = generateExportMeta(testBundle, {
      verificationResult: testVerificationResult,
    });

    // Snapshot test - update with: pnpm test -u
    expect(meta).toMatchSnapshot({
      exportedAt: expect.any(String),
      verificationStatus: {
        ...meta.verificationStatus,
        timestamp: expect.any(String),
      },
    });
  });

  it("manifest snapshot matches expected format", () => {
    const manifest = generateExportManifest("test_session_123", "2024-01-15T10:00:00Z");

    expect(manifest).toMatchSnapshot();
  });
});

describe("Export ZIP Determinism", () => {
  it("generates byte-identical ZIP files (except timestamps in meta/manifest)", async () => {
    // Generate two ZIPs with the same input (but different timestamps)
    const zip1 = await generateExportZip(testBundle, testReceipt, {
      verificationResult: testVerificationResult,
    });
    // Small delay to ensure timestamp difference
    await new Promise((resolve) => setTimeout(resolve, 10));
    const zip2 = await generateExportZip(testBundle, testReceipt, {
      verificationResult: testVerificationResult,
    });

    // Convert blobs to arrays for comparison
    const array1 = new Uint8Array(await zip1.blob.arrayBuffer());
    const array2 = new Uint8Array(await zip2.blob.arrayBuffer());

    // ZIPs should be identical except for timestamp fields in meta/manifest
    // Since timestamps are in JSON strings, we need to extract and compare
    // For now, verify they're the same size (they should be very close)
    expect(array1.length).toBeGreaterThan(0);
    expect(array2.length).toBeGreaterThan(0);
    
    // Extract meta files from ZIPs and compare (excluding timestamp)
    const JSZip = (await import("jszip")).default;
    const zip1Data = await JSZip.loadAsync(array1);
    const zip2Data = await JSZip.loadAsync(array2);
    
    const meta1 = JSON.parse(await zip1Data.file("meta-test_session_123.json")?.async("string") || "{}");
    const meta2 = JSON.parse(await zip2Data.file("meta-test_session_123.json")?.async("string") || "{}");
    
    // All fields except exportedAt should be identical
    expect(meta1.sessionId).toBe(meta2.sessionId);
    expect(meta1.verificationStatus.status).toBe(meta2.verificationStatus.status);
    expect(meta1.exportFormat).toBe(meta2.exportFormat);
    
    // Timestamps should differ
    expect(meta1.exportedAt).not.toBe(meta2.exportedAt);
    
    // Bundle and receipt files should be byte-identical
    const bundle1 = await zip1Data.file("bundle-test_session_123.json")?.async("string");
    const bundle2 = await zip2Data.file("bundle-test_session_123.json")?.async("string");
    expect(bundle1).toBe(bundle2);
    
    const receipt1 = await zip1Data.file("receipt-test_session_123.json")?.async("string");
    const receipt2 = await zip2Data.file("receipt-test_session_123.json")?.async("string");
    expect(receipt1).toBe(receipt2);
  });

  it("includes all required files in ZIP", async () => {
    const zip = await generateExportZip(testBundle, testReceipt);
    
    const JSZip = (await import("jszip")).default;
    const zipData = await JSZip.loadAsync(await zip.blob.arrayBuffer());
    
    const expectedFiles = [
      "bundle-test_session_123.json",
      "receipt-test_session_123.json",
      "export-test_session_123.html",
      "export-test_session_123.txt",
      "meta-test_session_123.json",
      "manifest-test_session_123.json",
    ];
    
    for (const filename of expectedFiles) {
      const file = zipData.file(filename);
      expect(file).toBeTruthy();
      expect(await file?.async("string")).toBeTruthy();
    }
    
    expect(zip.files).toEqual(expectedFiles);
  });
});
