# Verifier Audit and Unification Plan

## Current State Audit

### UI Verification Flow

**Location**: `apps/ui/src/lib/verifier-shim.ts`

**Current Implementation**:
- Uses Web Crypto API for SHA-256
- Uses `tweetnacl` for Ed25519 (browser-compatible)
- Implements bundle hash recomputation
- Implements Merkle proof verification
- Implements signature verification (when enabled)
- **Mode**: Full verification when `ENABLE_FULL_VERIFIER=true`, fallback otherwise

**Usage Points**:
- `apps/ui/src/components/VerificationDrawer.tsx` - Main verification UI
- `apps/ui/src/lib/verifier.ts` - Re-exports (deprecated)

**What is "Full Verification"**:
1. Bundle hash recomputation and matching
2. Publisher signature verification (Ed25519)
3. STH signature verification (Ed25519)
4. Merkle inclusion proof verification
5. Structural integrity checks

**Keys/Proofs Required**:
- Bundle hash: Computed from bundle content
- Publisher public key: From `VITE_VERIFIER_PUBLIC_KEY` or receipt
- STH public key: From receipt.sth.pubkey_ed25519
- Merkle proof: From receipt.inclusion_proof

### CLI Verification Flow

**Location**: `packages/verifier/src/index.ts`

**Current Implementation**:
- Uses Node.js `crypto` module for SHA-256
- Uses `tweetnacl` for Ed25519
- Uses `Buffer` for binary operations
- Synchronous API
- File I/O for loading bundles/receipts

**Verification Steps** (from `verifyReceipt`):
1. Recompute bundle commitment (leaves, merkle root, bundle hash)
2. Verify bundle hash matches receipt
3. Verify merkle root matches receipt
4. Verify commitment record bundle_hash matches
5. Verify commitment record merkle_root matches
6. Verify publisher signature
7. Verify STH signature
8. Verify ledger inclusion proof
9. Verify STH root consistency

## Node.js Dependencies in Verifier

### Critical Dependencies

1. **`node:crypto`** - `createHash("sha256")`
   - Used in: `packages/canonical/src/sha256.ts`
   - Replacement: Web Crypto API `crypto.subtle.digest("SHA-256", ...)`

2. **`Buffer`** - Binary data operations
   - Used extensively throughout
   - Replacement: `Uint8Array` + polyfill or `buffer` npm package

3. **`require("canonicalize")`** - CommonJS require
   - Used in: `packages/canonical/src/jcs.ts`
   - Replacement: ES module import

4. **`readFileSync`** - File I/O (CLI only)
   - Used in: `packages/verifier/src/index.ts` (load functions)
   - Not needed for browser (data passed directly)

## Implementation Strategy

### Phase 1: Browser-Compatible Crypto Functions

Create browser versions of:
- `sha256` → Web Crypto API (async)
- `ed25519Verify` → Already browser-compatible (tweetnacl)
- `jcs` → ES module import of canonicalize
- Buffer operations → Uint8Array + utilities

### Phase 2: Browser Verifier Entry Point

Create `packages/verifier/src/browser.ts`:
- Async API (Web Crypto is async)
- Same verification logic as Node version
- Uses browser-compatible crypto functions
- Produces identical results

### Phase 3: UI Integration

Update UI to:
- Import from `@trident/verifier/browser`
- Use async verification API
- Remove verifier-shim.ts
- Add visual indicator for dev-only fallback mode

### Phase 4: Testing

Add tests:
- Run conformance vectors in browser
- Compare results with CLI
- Ensure pass/fail parity

## Acceptance Criteria

✅ **For a conformance vector, UI verification result equals st-verify result**
- Same pass/fail outcome
- Same error messages (if any)

✅ **Production build cannot silently downgrade verification**
- Must use canonical verifier
- Dev-only fallback must be visually disclosed
- No silent fallbacks in production

## Files to Create/Modify

### New Files
- `packages/canonical/src/sha256.browser.ts` - Browser SHA-256
- `packages/verifier/src/browser.ts` - Browser verifier entry point
- `apps/ui/src/lib/verifier-canonical.ts` - UI integration (already created)

### Modified Files
- `packages/verifier/package.json` - Add browser export
- `apps/ui/vite.config.ts` - Add polyfills (already done)
- `apps/ui/src/components/VerificationDrawer.tsx` - Update imports
- `apps/ui/src/lib/verifier-shim.ts` - Mark as deprecated

### Removed Files (after migration)
- `apps/ui/src/lib/verifier-shim.ts` - Replaced by canonical verifier
