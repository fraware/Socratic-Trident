# Export Format Specification

This document describes the export format for Socratic Trident debate bundles. Exports are designed to be **audit-grade** and **deterministic**, ensuring that two runs on the same fixture produce byte-identical exports (except timestamps, which are isolated).

## Export Structure

Each export is a ZIP archive containing the following files:

```
socratic-trident-{sessionId}.zip
├── bundle-{sessionId}.json      # Complete debate bundle
├── receipt-{sessionId}.json    # Cryptographic receipt
├── export-{sessionId}.html       # Human-readable HTML summary
├── export-{sessionId}.txt        # Plain text summary
├── meta-{sessionId}.json         # Export metadata
└── manifest-{sessionId}.json     # Export manifest
```

## File Descriptions

### bundle-{sessionId}.json

**Type**: JSON  
**Purpose**: Complete debate bundle with all positions, synthesis, and evidence

**Contents**:
- Session metadata (session_id, created_at)
- Debate output (positions, synthesis)
- Evidence context (evidence pack with citations)
- Bundle commitment (bundle_hash, merkle_root)
- Display metadata

**Sanitization**: Private fields (`_authToken`, `_internal`, fields starting with `_`) are removed. All cryptographic material and content are preserved.

**Verification**: This file is used with `st-verify receipt` for independent verification.

### receipt-{sessionId}.json

**Type**: JSON  
**Purpose**: Cryptographic receipt proving commitment to the transparency log

**Contents**:
- `commit_id`: Unique commit identifier
- `bundle_hash`: SHA-256 hash of the bundle
- `merkle_root`: Merkle tree root hash
- `timestamp`: Commitment timestamp
- `sth`: Signed Tree Head (ledger signature)
- `inclusion_proof`: Merkle inclusion proof

**Sanitization**: Private fields are removed. **All cryptographic material is preserved** (signatures, keys, proofs) for verification.

**Verification**: This file contains all material needed for independent cryptographic verification.

### export-{sessionId}.html

**Type**: HTML  
**Purpose**: Human-readable, print-friendly summary

**Contents**:
- Debate summary with positions and synthesis
- Evidence citations
- Verification receipt information
- Export metadata footer

**Determinism**: Uses timestamp from `meta-{sessionId}.json` for consistency. Content is deterministic except for the export timestamp.

### export-{sessionId}.txt

**Type**: Plain Text  
**Purpose**: Plain text summary for archival or text-based workflows

**Contents**:
- Debate summary in plain text format
- Positions with claims and citations
- Verification receipt information
- Export metadata

**Determinism**: Uses timestamp from `meta-{sessionId}.json` for consistency. Content is deterministic except for the export timestamp.

### meta-{sessionId}.json

**Type**: JSON  
**Purpose**: Export metadata including verification status

**Schema**:
```typescript
{
  exportedAt: string;              // ISO timestamp - isolated for determinism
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
    timestamp: string | null;      // ISO timestamp when verification was performed
    level: "none" | "partial" | "full" | null;
    success: boolean | null;
  };
}
```

**Verification Status Values**:
- `verified`: All verification checks passed (full verification)
- `partial`: Partial verification passed (hash/structure verified, signatures may be missing)
- `unverified`: Verification was attempted but failed
- `not_attempted`: Verification was not performed before export

**Determinism**: The `exportedAt` timestamp is the only non-deterministic field. All other fields are deterministic based on the bundle and receipt content.

### manifest-{sessionId}.json

**Type**: JSON  
**Purpose**: Export manifest describing all files in the export

**Schema**:
```typescript
{
  format: "v1";
  sessionId: string;
  files: Array<{
    name: string;
    type: "bundle" | "receipt" | "html" | "txt" | "meta" | "manifest";
    description: string;
  }>;
  exportedAt: string;              // ISO timestamp - isolated for determinism
  exportVersion: string;
}
```

**Determinism**: The `exportedAt` timestamp is the only non-deterministic field.

## Sanitization Rules

### Removed/Redacted

The following fields are **removed** from exports:

- `_authToken`: Authentication tokens (never present in bundle/receipt, defensive removal)
- `_internal`: Internal metadata fields
- Any fields starting with `_` (internal/private fields)
- Raw private keys (Ed25519 secret keys) - if present
- API tokens or credentials
- Internal URLs (localhost, internal IPs) - sanitized to placeholders

### Must Remain for Verification

The following fields **must remain** for independent verification:

- **All bundle content**: Positions, synthesis, evidence
- **All receipt fields**: commit_id, bundle_hash, merkle_root, signatures, proofs
- **All cryptographic material**: Public keys, signatures, hashes, Merkle proofs
- **All timestamps from original data**: created_at, submitted_at, receipt.timestamp
- **All version information**: API version, schema versions
- **All evidence citations and URLs**: Public URLs only (internal URLs are sanitized)

## Determinism Guarantees

### Byte-Identical Exports

Two runs on the same fixture produce **byte-identical exports** except for:

1. **Timestamps in meta.json**: The `exportedAt` field contains the actual export timestamp
2. **Timestamps in manifest.json**: The `exportedAt` field contains the actual export timestamp
3. **Timestamps in HTML/TXT**: These reference the timestamp from meta.json

### ZIP File Determinism

- ZIP file entry dates are set to a fixed date (1980-01-01 00:00:00 UTC) for determinism
- File order is deterministic (bundle, receipt, html, txt, meta, manifest)
- Compression level is fixed (DEFLATE level 6)
- ZIP comment is deterministic (session ID only)

### Content Determinism

- Bundle and receipt JSON are deterministically formatted (2-space indentation, sorted keys)
- HTML and TXT content is deterministic (except timestamp references)
- Meta and manifest JSON are deterministic (except `exportedAt` fields)

## Verification

### Independent Verification

Exports can be independently verified using the `st-verify` CLI tool:

```bash
st-verify receipt \
  --bundle bundle-{sessionId}.json \
  --receipt receipt-{sessionId}.json
```

### Verification Status in Export

The `meta-{sessionId}.json` file includes verification status:

- **Status**: Whether verification was performed and the result
- **Reason**: Explanation of the verification result
- **Timestamp**: When verification was performed (if applicable)
- **Level**: Verification level achieved (none/partial/full)
- **Success**: Whether all checks passed

If verification was not performed before export, the status will be `not_attempted`.

## Export Format Version

Current format version: **v1**

Format version is specified in:
- `meta-{sessionId}.json`: `exportFormat: "v1"`
- `manifest-{sessionId}.json`: `format: "v1"`

## Example Export

```bash
# Extract export
unzip socratic-trident-session_123.zip

# Verify receipt
st-verify receipt \
  --bundle bundle-session_123.json \
  --receipt receipt-session_123.json

# View metadata
cat meta-session_123.json | jq '.verificationStatus'

# View manifest
cat manifest-session_123.json | jq '.files'
```

## Testing

Snapshot tests ensure exports match expected formats:

```bash
# Run snapshot tests
pnpm --filter @trident/ui test export.snapshot

# Update snapshots
pnpm --filter @trident/ui test export.snapshot -u
```

Tests verify:
- Sanitization removes private fields
- Cryptographic material is preserved
- Verification status is correctly included
- Exports are deterministic (except timestamps)
- Manifest includes all expected files

## Security Considerations

1. **No Sensitive Data**: Exports never include authentication tokens, private keys, or credentials
2. **Public URLs Only**: Internal URLs (localhost, private IPs) are sanitized
3. **Cryptographic Material Preserved**: All signatures, proofs, and hashes are preserved for verification
4. **Audit Trail**: All content and metadata are preserved for audit purposes

## Future Enhancements

Potential future format versions may include:
- Additional verification metadata
- Extended evidence content
- Revision history
- Additional export formats (PDF, Markdown, etc.)

Format versioning ensures backward compatibility and clear migration paths.
