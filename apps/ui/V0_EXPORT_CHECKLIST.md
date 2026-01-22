# Socratic Trident UI — Export-Ready v0 Definition

## Scope Definition

### ✅ In Scope for v0

| Feature | Description |
|---------|-------------|
| **Inquiry Gate** | Users must answer required clarifying questions before debate renders |
| **Default Dissent** | Always display ≥2 opposed positions; fail if fewer |
| **Verifiable Receipts** | Fail-closed rendering requiring valid `{bundle, receipt}` pair |
| **Client-Side Verification** | SHA-256 bundle hash match with honest scope disclosure |
| **CLI Verification Instructions** | Copy-paste ready commands for `st-verify` |
| **Evidence Strictness Modes** | Support `log_only`, `warn`, `hard_fail` with 422 remediation flow |
| **Contract Validation** | AJV-based JSON Schema validation for all API responses |
| **Contract Mismatch Panel** | Display validation errors with developer-friendly details |
| **Debug Panel** | Request/response tracking with version headers |
| **Mock API Mode** | MSW-based deterministic testing mode |
| **Print/Export** | Print view, HTML export, plain-text copy |
| **Accessibility Baseline** | Focus trapping, escape-to-close, ARIA live regions |

### ❌ Deferred Post-v0

| Feature | Reason |
|---------|--------|
| Full cryptographic verification (signatures, Merkle proofs) | Requires CLI; documented as out-of-scope |
| User authentication / persistent accounts | Backend dependency not in v0 contract |
| PDF export | Nice-to-have; HTML export covers core need |
| Keyboard shortcuts panel | Enhancement, not blocking |
| Revision history diff view | Data structure ready; UI polish deferred |
| Version compatibility auto-upgrade prompts | v0 shows warnings only |
| Offline mode / PWA | Post-v0 enhancement |

---

## Checklist

### 1. Core Product Contracts

- [ ] **Inquiry Gate Enforcement**
  - **Owner:** UI Lead
  - **Files:** `src/lib/contracts.ts`, `src/pages/InquiryPage.tsx`
  - **Acceptance:**
    - [ ] `assertInquiryComplete()` throws if required questions unanswered
    - [ ] Proceed button disabled until all required questions answered
    - [ ] Skip requires reason (stored as `SKIP: <reason>`)
    - [ ] E2E: `e2e/critical-flow.spec.ts` → "inquiry gate blocks navigation"

- [ ] **Default Dissent (≥2 Positions)**
  - **Owner:** UI Lead
  - **Files:** `src/lib/contracts.ts`, `src/pages/DebatePage.tsx`
  - **Acceptance:**
    - [ ] `assertDefaultDissent()` throws if `positions.length < 2`
    - [ ] Error state renders if contract violated
    - [ ] E2E: `e2e/critical-flow.spec.ts` → asserts ≥2 position cards

- [ ] **Verifiable Receipt Required**
  - **Owner:** UI Lead
  - **Files:** `src/lib/contracts.ts`, `src/pages/DebatePage.tsx`
  - **Acceptance:**
    - [ ] `assertVerifiableReceipt()` throws if bundle or receipt missing/invalid
    - [ ] Debate results never render without valid receipt
    - [ ] E2E: verification drawer shows commit_id

### 2. API Contract Validation

- [ ] **Bundle Schema Validation**
  - **Owner:** UI Lead
  - **Files:** `src/lib/validation.ts`, `src/contracts/bundle.contract.json`
  - **Acceptance:**
    - [ ] `validateBundleContract()` returns `{ valid: false }` for malformed bundles
    - [ ] ContractMismatchPanel renders on validation failure
    - [ ] Schema requires `session_id`, validates nested structures

- [ ] **Receipt Schema Validation**
  - **Owner:** UI Lead
  - **Files:** `src/lib/validation.ts`, `src/contracts/receipt.contract.json`
  - **Acceptance:**
    - [ ] `validateReceiptContract()` returns `{ valid: false }` for malformed receipts
    - [ ] Schema requires `commit_id`

- [ ] **422 Evidence Strict Fail Schema**
  - **Owner:** UI Lead
  - **Files:** `src/lib/validation.ts`, `src/contracts/evidence-strict-fail.contract.json`
  - **Acceptance:**
    - [ ] `validateEvidenceStrictFailContract()` validates violation structure
    - [ ] E2E: `e2e/strict-fail.spec.ts` → remediation panel renders

### 3. Error Handling & Fail-Closed States

- [ ] **API Error States**
  - **Owner:** UI Lead
  - **Files:** `src/components/ErrorState.tsx`, `src/pages/DebatePage.tsx`
  - **Acceptance:**
    - [ ] Network errors show retry option
    - [ ] Timeout errors (408) show specific messaging
    - [ ] 5xx errors show "server error" variant

- [ ] **Evidence Violations Panel**
  - **Owner:** UI Lead
  - **Files:** `src/pages/DebatePage.tsx`
  - **Acceptance:**
    - [ ] 422 EVIDENCE_STRICT_FAIL renders violation list
    - [ ] "Relax to warning mode" updates local settings
    - [ ] "Retry" re-runs debate
    - [ ] E2E: `e2e/strict-fail.spec.ts`

- [ ] **Contract Mismatch Panel**
  - **Owner:** UI Lead
  - **Files:** `src/components/ContractMismatchPanel.tsx`
  - **Acceptance:**
    - [ ] Renders when schema validation fails
    - [ ] Shows schema ID and grouped errors
    - [ ] Copy error details works
    - [ ] Optional raw data display

### 4. Verification System

- [ ] **Client-Side Verification**
  - **Owner:** UI Lead
  - **Files:** `src/lib/verifier.ts`, `src/components/VerificationDrawer.tsx`
  - **Acceptance:**
    - [ ] `verifyClientSide()` computes SHA-256 hash
    - [ ] Hash mismatch shows failure state
    - [ ] Button labeled "Verify hash (client-side)"

- [ ] **Verification Scope Honesty**
  - **Owner:** UI Lead
  - **Files:** `src/components/VerificationDrawer.tsx`
  - **Acceptance:**
    - [ ] "What IS verified" section lists: bundle hash, structure
    - [ ] "What is NOT verified" section lists: signatures, STH, Merkle proof
    - [ ] Disclaimer text present after verification

- [ ] **CLI Instructions**
  - **Owner:** UI Lead
  - **Files:** `src/components/VerificationDrawer.tsx`
  - **Acceptance:**
    - [ ] Download buttons use correct filenames: `bundle-{sessionId}.json`, `receipt-{sessionId}.json`
    - [ ] Install command: `npm install -g @socratic-trident/st-verify`
    - [ ] Verify command uses matching filenames
    - [ ] Copy buttons functional

### 5. Compatibility & Versioning

- [ ] **Version Header Extraction**
  - **Owner:** UI Lead
  - **Files:** `src/lib/api.ts`, `src/hooks/useDebugInfo.ts`
  - **Acceptance:**
    - [ ] `extractVersionHeaders()` captures `X-API-Version`, `X-Schemas-Version`, `X-Request-ID`
    - [ ] Headers displayed in Debug Panel

- [ ] **Version Compatibility Assessment**
  - **Owner:** UI Lead
  - **Files:** `src/lib/config.ts`, `src/components/CompatibilityBanner.tsx`, `src/pages/DebatePage.tsx`
  - **Acceptance:**
    - [ ] `UI_EXPECTED_VERSIONS` defines expected API/schema majors in one place
    - [ ] `assessCompatibility()` returns `ok | warn | block` with reasons
    - [ ] API major mismatch → `block`
    - [ ] Schema prefix major mismatch (rb., receipt.) → `block`
    - [ ] Missing headers → `warn` (dismissible)
    - [ ] Minor/patch differences → `ok`
    - [ ] CompatibilityBanner renders on warn with dismiss button
    - [ ] CompatibilityBlock renders on block, hides debate results
    - [ ] E2E: `e2e/compatibility.spec.ts` covers warn + block scenarios

### 6. Mock API & Testing

- [ ] **MSW Mock Handlers**
  - **Owner:** UI Lead
  - **Files:** `src/mocks/handlers.ts`, `src/mocks/data.ts`
  - **Acceptance:**
    - [ ] All endpoints return schema-valid responses
    - [ ] `VITE_TRIDENT_MOCK_API=true` activates mock mode
    - [ ] Mock API banner visible when active

- [ ] **E2E Test Coverage**
  - **Owner:** UI Lead
  - **Files:** `e2e/*.spec.ts`, `playwright.config.ts`
  - **Acceptance:**
    - [ ] `e2e/critical-flow.spec.ts` passes (mock mode)
    - [ ] `e2e/strict-fail.spec.ts` passes
    - [ ] `e2e/accessibility.spec.ts` passes
    - [ ] `e2e/compatibility.spec.ts` passes
    - [ ] Real API profile available (`E2E_REAL_API=true`)

### 7. Export & Accessibility

- [ ] **Print/Export View**
  - **Owner:** UI Lead
  - **Files:** `src/components/PrintExportView.tsx`
  - **Acceptance:**
    - [ ] Print button triggers browser print dialog
    - [ ] "Export HTML" downloads valid HTML file
    - [ ] "Copy as text" copies plain-text summary
    - [ ] All export formats include receipt metadata

- [ ] **Accessibility Baseline**
  - **Owner:** UI Lead
  - **Files:** `src/hooks/useFocusTrap.ts`, `src/components/ScreenReaderAnnouncer.tsx`
  - **Acceptance:**
    - [ ] All drawers trap focus
    - [ ] Escape closes modals/drawers
    - [ ] Status changes announced to screen readers
    - [ ] E2E: `e2e/accessibility.spec.ts`

- [ ] **Skip Navigation Link**
  - **Owner:** UI Lead
  - **Files:** `src/components/SkipLink.tsx`, `src/components/Layout.tsx`, `src/index.css`
  - **Acceptance:**
    - [ ] Skip link is first focusable element
    - [ ] Skip link is hidden until focused
    - [ ] Skip link jumps to `#main` and focuses it
    - [ ] Skip link is not reachable inside focus-trapped modals
    - [ ] E2E: `e2e/keyboard-a11y.spec.ts`

- [ ] **Keyboard Shortcut (Run Debate)**
  - **Owner:** UI Lead
  - **Files:** `src/hooks/useKeyboardShortcut.ts`, `src/pages/DebatePage.tsx`
  - **Acceptance:**
    - [ ] Ctrl+Enter / Cmd+Enter triggers run debate
    - [ ] Shortcut disabled when debate already run or loading
    - [ ] Shortcut does not trigger inside textareas
    - [ ] Shortcut hint visible near run button
    - [ ] E2E: `e2e/keyboard-a11y.spec.ts`

---

## Fail-Closed Acceptance Matrix

The following conditions **MUST block rendering debate results**:

| Condition | Detection Point | Blocking Behavior | File(s) |
|-----------|-----------------|-------------------|---------|
| Inquiry incomplete | `assertInquiryComplete()` | Cannot navigate to `/debate/:id` | `contracts.ts`, `InquiryPage.tsx` |
| < 2 positions | `assertDefaultDissent()` | Error state, no positions rendered | `contracts.ts`, `DebatePage.tsx` |
| Missing bundle | `validateBundleContract()` | ContractMismatchPanel | `validation.ts`, `DebatePage.tsx` |
| Invalid bundle schema | `validateBundleContract()` | ContractMismatchPanel with errors | `validation.ts`, `DebatePage.tsx` |
| Missing receipt | `assertVerifiableReceipt()` | Error state | `contracts.ts`, `DebatePage.tsx` |
| Invalid receipt schema | `validateReceiptContract()` | ContractMismatchPanel | `validation.ts`, `DebatePage.tsx` |
| Missing `commit_id` | Receipt schema validation | ContractMismatchPanel | `receipt.contract.json` |
| 422 EVIDENCE_STRICT_FAIL | `isEvidenceStrictFail()` | EvidenceViolationsPanel | `types.ts`, `DebatePage.tsx` |
| API error (4xx/5xx) | `apiFetch()` throws | ErrorState with retry | `api.ts`, `DebatePage.tsx` |
| Network timeout | AbortController | ErrorState (timeout variant) | `api.ts` |
| Bundle hash mismatch | `verifyClientSide()` | Verification failed state | `verifier.ts`, `VerificationDrawer.tsx` |
| **API major version mismatch** | `assessCompatibility()` → `block` | CompatibilityBlock, results hidden | `config.ts`, `CompatibilityBanner.tsx` |
| **Schema major version mismatch** | `assessCompatibility()` → `block` | CompatibilityBlock, results hidden | `config.ts`, `CompatibilityBanner.tsx` |

**Invariant:** If any condition in this matrix is true, the UI MUST NOT render `PositionCard` components.

---

## Compatibility & Versioning Acceptance

### Header Handling

| Header | Required | UI Behavior |
|--------|----------|-------------|
| `X-API-Version` | No | Display in Debug Panel; store for diagnostics |
| `X-Schemas-Version` | No | Display in Debug Panel; compare to expected |
| `X-Request-ID` | No | Display in Debug Panel; include in error reports |

### Version Compatibility Behavior

| Scenario | Level | UI Behavior |
|----------|-------|-------------|
| API major version mismatch | `block` | CompatibilityBlock, results hidden |
| Schema prefix major mismatch | `block` | CompatibilityBlock, results hidden |
| Missing version headers | `warn` | CompatibilityBanner (dismissible), results render |
| Minor/patch differences only | `ok` | No banner, normal flow |

### Version Configuration

Expected versions are configured in `src/lib/config.ts`:

```typescript
export const UI_EXPECTED_VERSIONS = {
  apiMajor: "1",
  schemas: { "rb": "2", "receipt": "1" },
  display: { api: "1.x.x", schemas: "rb.2.x / receipt.1.x" },
};
```

### Schema Validation

| Schema | Location | Required Fields |
|--------|----------|-----------------|
| Bundle | `bundle.contract.json` | `session_id` |
| Receipt | `receipt.contract.json` | `commit_id` |
| 422 Error | `evidence-strict-fail.contract.json` | `code`, `violations[]` |

---

## Release Candidate Gate

**All items must be ✅ before v0 export approval:**

- [ ] **RC-1:** All E2E tests pass in mock mode (`npm run test:e2e`)
- [ ] **RC-2:** `assertInquiryComplete()` blocks debate access when incomplete
- [ ] **RC-3:** `assertDefaultDissent()` fails if < 2 positions in response
- [ ] **RC-4:** `assertVerifiableReceipt()` fails if bundle or receipt missing
- [ ] **RC-5:** ContractMismatchPanel renders for any schema validation failure
- [ ] **RC-6:** EvidenceViolationsPanel renders for 422 EVIDENCE_STRICT_FAIL
- [ ] **RC-7:** Verification Drawer clearly states client-side limitations
- [ ] **RC-8:** CLI instructions use correct artifact filenames
- [ ] **RC-9:** All drawers have working focus trap and escape-to-close
- [ ] **RC-10:** Debug Panel displays version headers when present
- [ ] **RC-11:** Print and HTML export include receipt metadata
- [ ] **RC-12:** No hardcoded colors; all use semantic tokens from design system

---

## File Manifest

Core files that must be reviewed before v0 sign-off:

```
src/lib/
├── api.ts              # API client, version header extraction
├── config.ts           # Environment configuration
├── contracts.ts        # Product contract assertions
├── types.ts            # TypeScript definitions
├── validation.ts       # AJV schema validation
└── verifier.ts         # Client-side hash verification

src/contracts/
├── bundle.contract.json
├── receipt.contract.json
└── evidence-strict-fail.contract.json

src/components/
├── CompatibilityBanner.tsx  # Version compatibility warn/block UI
├── ContractMismatchPanel.tsx
├── DebugPanel.tsx
├── ErrorState.tsx
├── PrintExportView.tsx
├── ScreenReaderAnnouncer.tsx
├── SkipLink.tsx             # Skip navigation link
└── VerificationDrawer.tsx

src/hooks/
├── useDebateCache.ts
├── useDebugInfo.ts
├── useFocusTrap.ts
├── useKeyboardShortcut.ts   # Ctrl+Enter keyboard shortcut
└── useLocalSettings.ts

src/pages/
├── DebatePage.tsx      # Main debate rendering + fail-closed logic
├── InquiryPage.tsx     # Inquiry gate enforcement
└── NewSession.tsx      # Session creation

e2e/
├── critical-flow.spec.ts
├── strict-fail.spec.ts
├── compatibility.spec.ts   # Version warn/block E2E tests
├── keyboard-a11y.spec.ts   # Skip link + keyboard shortcut tests
├── accessibility.spec.ts
└── test-utils.ts
```

---

**Document Version:** v0.1.0  
**Last Updated:** 2026-01-21  
**Owner:** UI Lead
