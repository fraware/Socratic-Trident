# Socratic Trident UI - Project Status

**Date**: January 2025  
**Version**: 0.1.0 (v0 Export-Ready)  
**Status**: Ready for pilot deployment and monorepo extraction

---

## Executive Summary

The Socratic Trident UI is a production-ready React application implementing a "truth-seeking assistant" with three non-negotiable product contracts: Inquiry Gate, Default Dissent, and Verifiable Receipts. The UI enforces fail-closed behavior, meaning debate results only render when all validation checks pass.

The codebase is fully portable, documented, and prepared for extraction into a pnpm + Turborepo monorepo structure.

---

## What Was Implemented

### Core Product Contracts

| Contract | Implementation | Enforcement |
|----------|---------------|-------------|
| **Inquiry Gate** | Users must answer clarifying questions before seeing results | `assertInquiryComplete()` blocks navigation |
| **Default Dissent** | Every debate displays ≥2 opposing positions | `assertDefaultDissent()` validates before render |
| **Verifiable Receipts** | All results include cryptographic commitment | `assertVerifiableReceipt()` requires valid bundle+receipt |

### Pages & User Flow

```
Landing (/) → Inquiry (/s/:id/inquiry) → Debate (/s/:id/debate)
```

1. **NewSession Page** (`src/pages/NewSession.tsx`)
   - Query input with validation
   - "How it works" explainer (3 contract pillars)
   - Local settings panel for evidence strictness

2. **Inquiry Page** (`src/pages/InquiryPage.tsx`)
   - Dynamic form rendering based on `answer_type` (text, select, textarea)
   - Required question enforcement
   - Skip with reason functionality
   - Progress tracking

3. **Debate Page** (`src/pages/DebatePage.tsx`)
   - Position cards with stance badges (Proponent, Devil's Advocate)
   - Claims with citation chips linking to evidence
   - Synthesis section (common ground, cruxes, next questions)
   - Warnings banner for evidence issues
   - Evidence drawer with full context
   - Revision history (RFC6902 JSON patch lineage)
   - Share controls and export functionality
   - Verification drawer with cryptographic details

### Verification System

**Full Verification Mode** (production):
- Bundle hash recomputation
- Publisher signature verification (Ed25519)
- STH (Signed Tree Head) signature verification
- Merkle inclusion proof verification
- Consistency proof verification (if present)

**Fallback Mode** (development):
- Bundle hash recomputation only
- Structural integrity checks
- CLI verification instructions provided

**Implementation Files**:
- `src/lib/verifier-shim.ts` - Compatibility layer with feature flag
- `src/components/VerificationDrawer.tsx` - Structured verification report UI

### Error Handling

**Stable Error Taxonomy** (`src/lib/errors.ts`):

| Code | HTTP | UI State |
|------|------|----------|
| `NETWORK_OFFLINE` | 0 | "You're offline" with retry |
| `NETWORK_TIMEOUT` | 0 | "Request timed out" with retry |
| `AUTH_REQUIRED` | 401 | "Authentication required" |
| `AUTH_FORBIDDEN` | 403 | "Access denied" |
| `NOT_FOUND` | 404 | "Not found" |
| `CONFLICT` | 409 | "Conflict detected" with retry |
| `EVIDENCE_STRICT_FAIL` | 422 | Dedicated violations panel |
| `RATE_LIMITED` | 429 | Countdown timer with retry |
| `SERVER_ERROR` | 5xx | "Server error" with retry |

**Components**:
- `ErrorBoundary` - React error boundary wrapping the app
- `ErrorPresenter` - Unified error display with requestId surfacing
- `EvidenceDisciplineFailure` - Dedicated 422 view with grouped violations
- `RateLimitError` - 429 view with countdown timer

### Schema Validation

**AJV-based runtime validation** (`src/lib/validation.ts`):
- `validateBundleContract()` - ResponseBundle schema
- `validateReceiptContract()` - CommitReceipt schema
- `validateEvidenceStrictFailContract()` - 422 error schema

**Contract Files** (`src/contracts/`):
- `bundle.contract.json`
- `receipt.contract.json`
- `evidence-strict-fail.contract.json`

### API Version Compatibility

**Version Tracking** (`src/lib/config.ts`):
```typescript
UI_EXPECTED_VERSIONS = {
  apiMajor: "1",
  schemas: { rb: "2", receipt: "1" }
}
```

**Compatibility Assessment** (`assessCompatibility()`):
- `ok` - Versions match
- `warn` - Minor differences or missing headers
- `block` - Major version mismatch (prevents rendering)

### Export System

**Formats** (`src/lib/export.ts`):
- ZIP bundle with all artifacts
- Print-friendly HTML
- Plain text summary
- JSON (bundle + receipt + meta)

**Contents**:
- `bundle-{sessionId}.json` - Full response bundle (sanitized)
- `receipt-{sessionId}.json` - Cryptographic receipt
- `export-{sessionId}.html` - Human-readable summary
- `export-{sessionId}.txt` - Plain text summary
- `meta-{sessionId}.json` - Version info, requestId, export timestamp

### Observability

**Event Tracking** (`src/lib/observability.ts`):
```typescript
trackEvent(name, payload) // No-op by default, wirable to analytics
```

**Tracked Events**:
- `run_debate_clicked`
- `inquiry_completed`
- `verification_failed`
- `export_bundle_created`
- `rate_limited`
- `error_displayed`

### Mock API Mode

**MSW (Mock Service Worker)** implementation:
- Deterministic, schema-valid responses
- Enabled via `VITE_TRIDENT_MOCK_API=true`
- Supports offline development and E2E testing

**Files**:
- `src/mocks/handlers.ts` - Request handlers
- `src/mocks/data.ts` - Mock data fixtures
- `public/mockServiceWorker.js` - Service worker

### Accessibility

- Skip link for keyboard navigation
- Focus trapping in drawers/modals
- Screen reader announcements via live region
- Keyboard shortcuts (Ctrl+Enter to submit)
- Semantic HTML structure
- ARIA labels and roles

### UI Components

**shadcn/ui primitives** (`src/components/ui/`):
- 40+ reusable components
- Tailwind CSS with design tokens
- Dark mode support via CSS variables
- Radix UI primitives for accessibility

**Custom Components**:
- `Layout` - Page layout with header/footer
- `LoadingState` - Skeleton loading states
- `DebugPanel` - Developer debugging info
- `LocalSettingsPanel` - Evidence strictness toggle
- `RevisionHistory` - Bundle revision lineage
- `ShareControls` - Copy link, export options
- `PrintExportView` - Print-optimized layout
- `ContractMismatchPanel` - Schema validation errors

---

## Configuration

### Environment Variables

| Variable | Purpose | Default |
|----------|---------|---------|
| `VITE_TRIDENT_API_BASE_URL` | Backend API | `localhost:4000` |
| `VITE_TRIDENT_LEDGER_BASE_URL` | Transparency log | `localhost:4100` |
| `VITE_TRIDENT_AUTH_TOKEN` | Bearer token | None |
| `VITE_TRIDENT_MOCK_API` | Enable mocks | `false` |
| `VITE_ENABLE_FULL_VERIFIER` | Full verification | `true` in prod |
| `VITE_VERIFIER_PUBLIC_KEY` | Ed25519 key | None |
| `VITE_ENABLE_DEBUG_PANEL` | Debug panel | `true` in dev |
| `VITE_ENABLE_LOCAL_CACHE` | Result caching | `true` |
| `VITE_CACHE_TTL_MS` | Cache TTL | 24 hours |
| `VITE_REQUEST_TIMEOUT_MS` | Request timeout | 30 seconds |

### Feature Flags

- Full verifier mode (production default)
- Debug panel visibility
- Local caching
- Mock API mode

---

## Testing

### Unit Tests (Vitest)

- `src/test/example.test.ts` - Example test structure
- `src/test/setup.ts` - Test environment setup

### E2E Tests (Playwright)

| Test File | Coverage |
|-----------|----------|
| `critical-flow.spec.ts` | Full user journey |
| `verification.spec.ts` | Receipt verification UI |
| `accessibility.spec.ts` | WCAG compliance |
| `keyboard-a11y.spec.ts` | Keyboard navigation |
| `export.spec.ts` | Export functionality |
| `strict-fail.spec.ts` | 422 evidence failures |
| `error-handling.spec.ts` | Error states (422, 429, 5xx) |
| `compatibility.spec.ts` | API version checks |

---

## Documentation

| Document | Purpose |
|----------|---------|
| `MIGRATION.md` | Porting guide to Next.js or external integration |
| `RELEASE.md` | Build, test, and deployment instructions |
| `SECURITY_NOTES.md` | Token handling, storage, data export |
| `V0_EXPORT_CHECKLIST.md` | v0 scope and acceptance criteria |
| `EXTRACTION_PLAN.md` | Monorepo integration guide |
| `SCRIPTS.md` | Package.json scripts to add |

---

## File Structure

```
src/
├── components/
│   ├── ui/                    # 40+ shadcn/ui primitives
│   ├── ErrorBoundary.tsx      # React error boundary
│   ├── ErrorPresenter.tsx     # Unified error display
│   ├── ErrorState.tsx         # Legacy error component
│   ├── VerificationDrawer.tsx # Cryptographic verification
│   ├── ContractMismatchPanel.tsx
│   ├── DebugPanel.tsx
│   ├── Layout.tsx
│   ├── LoadingState.tsx
│   ├── LocalSettingsPanel.tsx
│   ├── PrintExportView.tsx
│   ├── RevisionHistory.tsx
│   ├── ShareControls.tsx
│   └── ...
├── contracts/                 # JSON Schema contracts
├── hooks/                     # React hooks
├── lib/
│   ├── api.ts                 # API client
│   ├── config.ts              # Environment config
│   ├── contracts.ts           # Product contracts
│   ├── errors.ts              # Error taxonomy
│   ├── export.ts              # Export utilities
│   ├── observability.ts       # Event tracking
│   ├── types.ts               # TypeScript types
│   ├── validation.ts          # Schema validation
│   ├── verifier.ts            # Verifier exports
│   └── verifier-shim.ts       # Verifier compatibility
├── mocks/                     # MSW handlers
├── pages/
│   ├── NewSession.tsx
│   ├── InquiryPage.tsx
│   ├── DebatePage.tsx
│   └── NotFound.tsx
├── App.tsx
└── main.tsx
```

---

## Tech Stack

| Layer | Technology |
|-------|------------|
| Framework | React 18 + Vite |
| Language | TypeScript 5.6 |
| Styling | Tailwind CSS + shadcn/ui |
| State | React Query + Zustand |
| Routing | React Router v6 |
| Forms | React Hook Form + Zod |
| Validation | AJV (JSON Schema) |
| Testing | Vitest + Playwright |
| Mocking | MSW v2 |
| Export | JSZip |

---

## What's NOT Implemented (Deferred)

- User authentication (relies on backend token)
- Persistent user accounts
- Multi-session management
- Real-time updates (WebSocket)
- Offline-first with IndexedDB
- Full @trident/verifier integration (uses shim)
- Analytics backend wiring (observability is no-op)

---

## Next Steps for Pilot

1. **Wire observability** - Connect `trackEvent()` to analytics service
2. **Configure production env** - Set `VITE_VERIFIER_PUBLIC_KEY` and API URLs
3. **Run E2E against staging** - Validate with real backend
4. **Deploy to production** - `npm run build` → deploy `dist/`

---

## Next Steps for Monorepo

1. Follow `EXTRACTION_PLAN.md` to copy files
2. Create `apps/ui/package.json` with workspace refs
3. Extract types/validation to `@trident/schemas`
4. Integrate `@trident/verifier` package
5. Verify all checks pass in Turborepo CI
