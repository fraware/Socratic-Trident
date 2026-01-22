# Socratic Trident UI - Migration Guide

This document describes how to export and integrate this Vite + React UI into an external monorepo.

## Quick Start (Standalone)

```bash
# Clone the repo
git clone <YOUR_GIT_URL> socratic-trident-ui
cd socratic-trident-ui

# Install dependencies
npm install

# Configure environment
cp .env.example .env.local
# Edit .env.local to point at your API server

# Run development server
npm run dev
```

---

## Backend Contract Artifacts

### Required API Headers

The backend API publishes OpenAPI 3.1.0 and version headers that the UI tracks:

| Header | Description | Example |
|--------|-------------|---------|
| `X-API-Version` | Backend API version (semver) | `1.2.0` |
| `X-Schemas-Version` | JSON Schema version for payloads | `rb.2.1` or `2024.06.15` |
| `X-Request-ID` | Unique request identifier for tracing | `req_abc123xyz` |

These headers are displayed in the Debug Panel and used for compatibility checking.

### Version Compatibility

The UI performs automatic version compatibility checks using `assessCompatibility()` from `src/lib/config.ts`.

#### Compatibility Rules

| Condition | Result | Behavior |
|-----------|--------|----------|
| API major version matches | `ok` | No banner |
| Schema prefix major matches (e.g., `rb.2.x`) | `ok` | No banner |
| API major version differs | `block` | Results hidden, error state |
| Schema major version differs | `block` | Results hidden, error state |
| Headers missing | `warn` | Warning banner (dismissible) |
| Minor/patch differences only | `ok` | No banner |

#### Bumping Expected Versions

To update the expected versions after a backend upgrade:

1. Edit `src/lib/config.ts`:

```typescript
export const UI_EXPECTED_VERSIONS = {
  /** Expected major API version (e.g., "1" for v1.x.x) */
  apiMajor: "2",  // Changed from "1" to "2"
  
  /** Expected schema major versions by prefix */
  schemas: {
    "rb": "3",     // Changed from "2" to "3"
    "receipt": "2", // Changed from "1" to "2"
  },
  
  /** Full expected strings for display */
  display: {
    api: "2.x.x",
    schemas: "rb.3.x / receipt.2.x",
  },
} as const;
```

2. Run E2E tests to verify compatibility:

```bash
# Test with mock mode (uses default compatible versions)
npm run test:e2e

# Test specific compatibility scenarios
npx playwright test e2e/compatibility.spec.ts
```

3. Update this document if there are breaking changes.

#### Schema Version Formats

The UI supports two schema version formats:

- **Prefixed**: `rb.2.1`, `receipt.1.5` (prefix + major.minor)
- **Date-based**: `2024.06.15` (year.month.day)

For prefixed versions, the prefix (e.g., `rb`, `receipt`) is matched against `UI_EXPECTED_VERSIONS.schemas`.

### Error Shapes

#### Standard API Error
```json
{
  "message": "Human-readable error message",
  "code": "ERROR_CODE",
  "details": { ... }
}
```

#### Evidence Strict Fail (HTTP 422)
When evidence validation fails, the API returns:
```json
{
  "code": "EVIDENCE_STRICT_FAIL",
  "violations": [
    {
      "type": "citation_needed",
      "claim_id": "claim_123",
      "message": "Claim lacks citation",
      "severity": "error"
    },
    {
      "type": "source_unreachable",
      "evidence_id": "ev_456",
      "message": "Source URL returned 404",
      "severity": "warning"
    }
  ]
}
```

The UI groups violations by `type` and renders remediation options:
- **Relax strictness**: Switch to `warn` mode and retry
- **Retry**: Re-run with current settings
- **Back to query**: Return to landing page

### OpenAPI Specification

The backend publishes OpenAPI 3.1.0 at `/openapi.json`. Key endpoints:

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/v1/sessions` | POST | Create session with query |
| `/v1/sessions/:id/inquiry/questions` | POST | Get clarifying questions |
| `/v1/sessions/:id/inquiry/answers` | POST | Submit answers |
| `/v1/sessions/:id/debate/run` | POST | Run structured debate |

### Response Contracts (JSON Schema)

The UI validates responses against JSON schemas in `src/contracts/`:

| Schema | Purpose |
|--------|---------|
| `bundle.contract.json` | Debate bundle structure |
| `receipt.contract.json` | Verifiable receipt structure |
| `evidence-strict-fail.contract.json` | 422 error shape |

If validation fails, the UI displays a **Contract Mismatch Panel** with:
- Schema ID and error count
- Grouped errors by JSON path
- Raw response data (expandable)
- Copy button for bug reports

---

## Environment Configuration

### Required Variables

```bash
# API server URL (required for real mode)
VITE_TRIDENT_API_BASE_URL=http://localhost:4000

# Optional: Ledger server for receipt verification
VITE_TRIDENT_LEDGER_BASE_URL=http://localhost:4100

# Optional: Bearer token for authenticated requests
VITE_TRIDENT_AUTH_TOKEN=your-token-here
```

### Mock Mode

For offline development and E2E testing:

```bash
# Enable MSW mock mode (deterministic responses)
VITE_TRIDENT_MOCK_API=true
```

When mock mode is enabled:
- All API requests are intercepted by MSW
- Responses are schema-valid and deterministic
- The UI displays "Mock API Active" in the Debug Panel
- Perfect for demos, testing, and offline development

### Feature Flags

```bash
# Show debug panel (default: true in dev, false in prod)
VITE_ENABLE_DEBUG_PANEL=true

# Enable localStorage caching (default: true)
VITE_ENABLE_LOCAL_CACHE=true

# Cache TTL in milliseconds (default: 24 hours)
VITE_CACHE_TTL_MS=86400000

# Request timeout (default: 30 seconds)
VITE_REQUEST_TIMEOUT_MS=30000
```

### Full Receipt Verification

The UI supports two verification modes:

```bash
# Enable full cryptographic verification (default: true in production)
VITE_ENABLE_FULL_VERIFIER=true

# Public key for signature verification (required for full mode)
VITE_VERIFIER_PUBLIC_KEY=your-ed25519-public-key-base64
```

#### Verification Modes

| Mode | When Active | What's Verified |
|------|-------------|-----------------|
| **Full** | `VITE_ENABLE_FULL_VERIFIER=true` + public key set | Bundle hash, publisher signature, STH signature, Merkle inclusion proof |
| **Fallback** | Development or verifier disabled | Bundle hash recomputation, structural integrity only |

#### Using the Verifier

```typescript
import { verifyReceipt, isVerifierAvailable } from "@/lib/verifier-shim";

// Check if full verifier is available
if (isVerifierAvailable()) {
  console.log("Full verification mode active");
}

// Run verification
const result = await verifyReceipt(bundle, receipt);

// result.level: "full" | "partial" | "none"
// result.success: boolean
// result.checks: VerificationCheckResult[] (categorized by type)
// result.bundleHash: { computed, claimed, matched }
// result.publisherSignature: { present, verified, error? }
// result.sthSignature: { present, verified, treeSize?, timestamp? }
// result.inclusionProof: { present, verified, leafIndex?, nodeCount? }
// result.errors: string[]
// result.verifierMode: "full" | "fallback"
```

#### Verification Categories

The structured report groups checks into categories:

| Category | Checks | Full Mode | Fallback Mode |
|----------|--------|-----------|---------------|
| `bundle` | Hash recomputation | ✅ Verified | ✅ Verified |
| `signature` | Publisher signature | ✅ Verified | ⚠️ Needs CLI |
| `sth` | STH signature | ✅ Verified | ⚠️ Needs CLI |
| `inclusion` | Merkle inclusion proof | ✅ Verified | ⚠️ Needs CLI |
| `consistency` | Consistency proof (if present) | ✅ Verified | ⚠️ Needs CLI |
| `structural` | Session ID, commit ID, default dissent | ✅ Verified | ✅ Verified |

#### Fail-Closed Behavior

In production builds:
- Verification is required before rendering debate results
- If verification fails, results are hidden with an error state
- Users can download artifacts and verify via CLI as fallback

---

## Project Structure

### File Mapping Table

| Path | Purpose | Integration Notes |
|------|---------|-------------------|
| `src/pages/NewSession.tsx` | Landing page (`/`) | Convert to `app/page.tsx` or `pages/index.tsx` |
| `src/pages/InquiryPage.tsx` | Inquiry gate (`/s/:sessionId/inquiry`) | Convert to `app/s/[sessionId]/inquiry/page.tsx` |
| `src/pages/DebatePage.tsx` | Debate display (`/s/:sessionId/debate`) | Convert to `app/s/[sessionId]/debate/page.tsx` |
| `src/pages/NotFound.tsx` | 404 page | Convert to `app/not-found.tsx` |
| `src/lib/api.ts` | Typed API client | Move to `packages/api` or keep local |
| `src/lib/types.ts` | Domain types | **Move to `packages/schemas`** for sharing |
| `src/lib/config.ts` | Environment config | Update for Next.js env vars |
| `src/lib/contracts.ts` | Product contract assertions | **Move to `packages/contracts`** |
| `src/lib/validation.ts` | JSON Schema validation (AJV) | Keep with contracts |
| `src/hooks/useDebateCache.ts` | localStorage caching | Keep local, works as-is |
| `src/hooks/useDebugInfo.ts` | Debug state + version headers | Keep local |
| `src/hooks/useLocalSettings.ts` | User preferences | Keep local |
| `src/components/Layout.tsx` | Page wrapper | Adapt for Next.js layouts |
| `src/components/ContractMismatchPanel.tsx` | Schema validation errors | Portable |
| `src/components/VerificationDrawer.tsx` | Receipt viewer | Portable, no changes needed |
| `src/components/RevisionHistory.tsx` | Patch history viewer | Portable |
| `src/components/DebugPanel.tsx` | Debug info + version headers | Portable |
| `src/components/ShareControls.tsx` | URL/hash copy | Portable |
| `src/components/ui/*` | shadcn/ui components | Already portable |
| `src/contracts/*.contract.json` | JSON Schema contracts | **Move to `packages/schemas`** |

### Key Dependencies

```json
{
  "react": "^18.3.1",
  "react-router-dom": "^6.30.1",
  "zustand": "^5.0.10",
  "lucide-react": "^0.462.0",
  "ajv": "^8.17.1",
  "@radix-ui/*": "various",
  "tailwindcss": "via vite config",
  "msw": "^2.12.7"
}
```

---

## Integration Option A: Vite App in Monorepo

Keep this as a Vite app at `apps/ui` in a pnpm/turborepo monorepo.

### Steps

1. **Copy source files**
   ```bash
   cp -r src apps/ui/src
   cp -r public apps/ui/public
   cp vite.config.ts apps/ui/
   cp tailwind.config.ts apps/ui/
   cp index.html apps/ui/
   cp .env.example apps/ui/
   ```

2. **Create package.json at `apps/ui/package.json`**
   ```json
   {
     "name": "@trident/ui",
     "private": true,
     "scripts": {
       "dev": "vite",
       "build": "vite build",
       "preview": "vite preview"
     },
     "dependencies": {
       "@trident/schemas": "workspace:*",
       "@trident/contracts": "workspace:*"
     }
   }
   ```

3. **Extract shared types to `packages/schemas`**
   - Move `src/lib/types.ts` → `packages/schemas/src/index.ts`
   - Move `src/contracts/*.json` → `packages/schemas/contracts/`
   - Update imports: `import type { Position } from "@trident/schemas"`

4. **Extract contracts to `packages/contracts`**
   - Move `src/lib/contracts.ts` → `packages/contracts/src/index.ts`
   - Move `src/lib/validation.ts` → `packages/contracts/src/validation.ts`
   - Update imports: `import { assertDefaultDissent } from "@trident/contracts"`

5. **Update API config for monorepo**
   ```typescript
   // apps/ui/src/lib/config.ts
   export const TRIDENT_API_BASE_URL =
     import.meta.env.VITE_TRIDENT_API_BASE_URL ||
     process.env.NEXT_PUBLIC_TRIDENT_API_BASE_URL || // if shared with Next.js
     "http://localhost:4000";
   ```

6. **Run from monorepo root**
   ```bash
   pnpm --filter @trident/ui dev
   ```

---

## Integration Option B: Port to Next.js

Convert this React SPA to Next.js App Router at `apps/web`.

### Route Mapping

| Vite Route | Next.js App Router |
|------------|-------------------|
| `/` | `app/page.tsx` |
| `/s/:sessionId/inquiry` | `app/s/[sessionId]/inquiry/page.tsx` |
| `/s/:sessionId/debate` | `app/s/[sessionId]/debate/page.tsx` |
| 404 | `app/not-found.tsx` |

### Step-by-Step

1. **Create Next.js app structure**
   ```
   apps/web/
   ├── app/
   │   ├── layout.tsx          # From Layout.tsx
   │   ├── page.tsx            # From NewSession.tsx
   │   ├── not-found.tsx       # From NotFound.tsx
   │   └── s/
   │       └── [sessionId]/
   │           ├── inquiry/
   │           │   └── page.tsx  # From InquiryPage.tsx
   │           └── debate/
   │               └── page.tsx  # From DebatePage.tsx
   ├── components/              # Copy from src/components
   ├── hooks/                   # Copy from src/hooks
   ├── lib/                     # Copy from src/lib
   └── styles/
       └── globals.css          # From src/index.css
   ```

2. **Update routing imports**
   ```typescript
   // Before (react-router-dom)
   import { useParams, useNavigate, Link } from "react-router-dom";
   const { sessionId } = useParams<{ sessionId: string }>();
   const navigate = useNavigate();
   navigate(`/s/${sessionId}/debate`);

   // After (Next.js)
   import { useParams, useRouter } from "next/navigation";
   import Link from "next/link";
   const params = useParams();
   const sessionId = params.sessionId as string;
   const router = useRouter();
   router.push(`/s/${sessionId}/debate`);
   ```

3. **Update environment variables**
   ```typescript
   // Before (Vite)
   import.meta.env.VITE_TRIDENT_API_BASE_URL

   // After (Next.js)
   process.env.NEXT_PUBLIC_TRIDENT_API_BASE_URL
   ```

4. **Add "use client" directives**
   All pages use hooks (useState, useEffect) so add at top of each page:
   ```typescript
   "use client";
   ```

5. **Update Layout component**
   ```typescript
   // app/layout.tsx
   import "./globals.css";
   
   export default function RootLayout({
     children,
   }: {
     children: React.ReactNode;
   }) {
     return (
       <html lang="en">
         <body>{children}</body>
       </html>
     );
   }
   ```

6. **Update tailwind.config.ts**
   ```typescript
   content: [
     "./app/**/*.{js,ts,jsx,tsx}",
     "./components/**/*.{js,ts,jsx,tsx}",
   ],
   ```

---

## Product Contracts

This UI enforces three non-negotiable contracts. Any integration MUST preserve these:

### 1. Ask-Before-Answer (Inquiry Gate)
- Users cannot view debate results without answering required inquiry questions
- Enforced in `InquiryPage.tsx` via `assertInquiryComplete()`
- Navigation to `/debate` is blocked until inquiry is complete

### 2. Default Dissent (≥2 Positions)
- Every debate must display at least 2 opposing positions
- Enforced in `DebatePage.tsx` via `assertDefaultDissent()`
- UI shows error state if fewer than 2 positions returned

### 3. Verifiable Receipts
- Every debate response must include `{ bundle, receipt }` artifacts
- Enforced via `assertVerifiableReceipt()`
- Verification drawer allows export and CLI verification

### Using Contract Assertions

```typescript
import {
  assertInquiryComplete,
  assertDefaultDissent,
  assertVerifiableReceipt,
  validateDebateContracts,
} from "@/lib/contracts";

// In InquiryPage, before allowing navigation:
assertInquiryComplete(questions, answers);

// In DebatePage, after receiving response:
const positions = bundle.debate?.debate_output?.positions;
assertDefaultDissent(positions);
assertVerifiableReceipt(bundle, receipt);

// Or validate all at once:
const { valid, violations } = validateDebateContracts(bundle, receipt);
if (!valid) {
  console.error("Contract violations:", violations);
}
```

---

## Verification & Testing

### E2E Tests (Playwright)

The project includes Playwright tests that run against mock mode:

```bash
# Install Playwright browsers
npx playwright install

# Run all E2E tests
npx playwright test

# Run with UI mode
npx playwright test --ui
```

Test suites:
- `e2e/critical-flow.spec.ts` - Full user journey
- `e2e/strict-fail.spec.ts` - 422 error handling
- `e2e/accessibility.spec.ts` - Focus trap, keyboard nav

### Manual Verification

After integration, verify:

1. **Routes work**
   - `pnpm --filter @trident/web dev` starts without errors
   - `/` shows landing page
   - `/s/test-session/inquiry` loads inquiry gate
   - `/s/test-session/debate` loads debate page

2. **Contracts are enforced**
   - Cannot proceed from inquiry without answering required questions
   - Debate page shows error if <2 positions returned
   - Verification drawer displays bundle/receipt data

3. **Version headers visible**
   - Open Debug Panel during real API mode
   - Confirm X-API-Version, X-Schemas-Version, X-Request-ID display

4. **Contract mismatch handling**
   - Modify a response schema to break validation
   - Confirm Contract Mismatch Panel appears with error details

5. **Environment config works**
   - Set `VITE_TRIDENT_API_BASE_URL` (or `NEXT_PUBLIC_...`) and verify API calls go there
   - Debug panel shows correct API host

6. **Caching works**
   - Load a debate, refresh page → should restore from cache
   - "Restored from cache" indicator should appear

---

## Export Workflow for Pilots

The UI provides a complete export system for audit and pilot deployments.

### Export Bundle (ZIP)

Click **Export Bundle** to download a deterministic ZIP archive containing:

| File | Description |
|------|-------------|
| `bundle-{sessionId}.json` | Full debate bundle (positions, synthesis, evidence) |
| `receipt-{sessionId}.json` | Cryptographic receipt for verification |
| `export-{sessionId}.html` | Print-friendly HTML summary |
| `export-{sessionId}.txt` | Plain text summary |
| `meta-{sessionId}.json` | Export metadata (see below) |

### Export Metadata

The `meta-{sessionId}.json` file includes:

```json
{
  "exportedAt": "2026-01-21T12:00:00.000Z",
  "sessionId": "abc123...",
  "uiVersion": "0.1.0",
  "gitCommit": "a1b2c3d4...",
  "apiVersion": "1.2.0",
  "schemasVersion": "rb.2.1",
  "requestId": "req_xyz...",
  "expectedVersions": {
    "api": "1.x.x",
    "schemas": "rb.2.x / receipt.1.x"
  },
  "exportFormat": "v1",
  "includesDebugHistory": false
}
```

### PDF Export

Click **Save as PDF** to open the print dialog with a pre-formatted HTML view:
1. Select "Save as PDF" as the destination
2. Adjust margins if needed
3. Save the file

This uses the browser's native print functionality for maximum compatibility.

### Privacy Controls

By default, exports **do not include**:
- Authentication tokens
- Debug panel request history
- Internal API fields

To include debug history (for debugging purposes only):
1. Toggle "Include debug request history" before exporting
2. The export will include request/response timestamps and endpoints

### Verification After Export

After receiving an export bundle, pilots can verify authenticity:

```bash
# Extract the ZIP
unzip socratic-trident-{sessionId}.zip

# Verify with CLI
st-verify receipt \
  --bundle bundle-{sessionId}.json \
  --receipt receipt-{sessionId}.json

# Check export metadata
cat meta-{sessionId}.json | jq '.apiVersion, .schemasVersion'
```

### Programmatic Export

For automation, use the export utilities directly:

```typescript
import { 
  generateExportZip, 
  generateExportMeta,
  generatePlainText 
} from "@/lib/export";

// Generate ZIP
const { blob, filename, files } = await generateExportZip(bundle, receipt, {
  includeDebugHistory: false,
});

// Generate metadata only
const meta = generateExportMeta(bundle);

// Generate plain text
const text = generatePlainText(bundle, receipt);
```
