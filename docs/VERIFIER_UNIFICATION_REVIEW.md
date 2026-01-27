# Verifier Unification Plan - Detailed Review

## Executive Summary

**Goal**: Eliminate split-brain verification by making `@trident/verifier` work identically in both Node.js (CLI) and browser (UI) environments.

**Current Problem**: 
- CLI uses `@trident/verifier` (Node.js APIs: Buffer, node:crypto)
- UI uses `verifier-shim.ts` (browser APIs: Web Crypto, Uint8Array)
- Two implementations risk algorithmic divergence
- No guarantee of identical results

**Solution**: Create browser-compatible version of canonical verifier that produces byte-for-byte identical results.

---

## Phase 1: Technical Audit and Dependency Analysis

### Objective
**Completely map all Node.js dependencies and create browser-compatible alternatives.**

### Current State Analysis

#### 1.1 Node.js Dependencies Inventory

**Critical Dependencies** (must be replaced for browser):

| Dependency | Location | Usage Count | Browser Alternative |
|------------|----------|-------------|---------------------|
| `Buffer` | 76+ usages | Extensive | `Uint8Array` + polyfill or `buffer` npm |
| `node:crypto` | `canonical/src/sha256.ts` | 1 function | Web Crypto API `crypto.subtle.digest()` |
| `require("canonicalize")` | `canonical/src/jcs.ts` | 1 import | ES module `import canonicalize` |
| `readFileSync` | `verifier/src/index.ts` | 3 functions | Not needed (data passed directly) |

**Detailed Usage Analysis**:

1. **Buffer Usage** (76+ instances):
   - `packages/canonical/src/merkle.ts`: 20+ instances
     - `leafHash()`: `Buffer.concat()`, `Buffer.from()`
     - `bundleNode()`: `Buffer.from()`, `Buffer.concat()`
     - `merkleRoot()`: Array of `Buffer[]`
     - `bundleHash()`: `Buffer.from()`, `Buffer.concat()`
     - `logLeafHash()`: `Buffer.from()`, `Buffer.concat()`
     - `logNode()`: `Buffer.from()`, `Buffer.concat()`
   - `packages/verifier/src/bundle.ts`: 5+ instances
     - Return types: `Buffer[]`, `Buffer`
     - `formatHashString()`: `hash.toString("hex")`
   - `packages/verifier/src/signatures.ts`: 2 instances
     - `Buffer.from(canonical, "utf8")`
   - `packages/verifier/src/ledger.ts`: 3 instances
     - `Buffer.from(expectedRootHash, "hex")`
     - `Buffer.from(hex, "hex")` in map
   - `packages/verifier/src/disclosure.ts`: 2 instances
     - `Buffer.from(expectedRootHex, "hex")`
     - `Buffer.from(hex, "hex")` in map

2. **node:crypto Usage**:
   - `packages/canonical/src/sha256.ts`:
     - `createHash("sha256")` - synchronous
     - Returns `Buffer`
     - Used by: `leafHash()`, `bundleNode()`, `bundleHash()`, `logLeafHash()`, `logNode()`

3. **CommonJS require()**:
   - `packages/canonical/src/jcs.ts`:
     - `require("canonicalize")` - must convert to ES module

### 1.2 Algorithm Parity Requirements

**Critical**: The browser version must produce **identical** results to Node.js version:

1. **Bundle Hash Computation**:
   - Same committed leaf paths (from `COMMITTED_LEAF_PATHS_ORDERED`)
   - Same leaf hash algorithm: `SHA256("leaf:" + path + "\0" + JCS(value))`
   - Same Merkle root computation (duplicate-last rule)
   - Same bundle hash: `SHA256("bundle:rb.v1\0" + merkleRoot)`

2. **Signature Verification**:
   - Same JCS canonicalization
   - Same Ed25519 verification (tweetnacl - already compatible)
   - Same message construction (signature field set to null)

3. **Merkle Proof Verification**:
   - Same log leaf hash: `SHA256("logleaf:" + JCS(commitment_record))`
   - Same log node hash: `SHA256("lognode:" + left + right)`
   - Same proof verification algorithm

### 1.3 Type Compatibility Analysis

**UI Types vs Verifier Types**:

| UI Type | Verifier Type | Compatibility | Action Required |
|---------|---------------|---------------|----------------|
| `ResponseBundle` | `Bundle` | Partial | Type conversion needed |
| `CommitReceipt` | `Receipt` | Partial | Type conversion needed |
| `BundleCommitment` | `commitment` | Different structure | Mapping required |
| `InclusionProof` | `InclusionProof` | Different field names | Mapping required |

**Key Differences**:
- UI `ResponseBundle` has `session_id`, `created_at` (not in verifier `Bundle`)
- UI `CommitReceipt` structure differs from verifier `Receipt`
- Verifier expects `commitment_record`, `inclusion_proof` with specific structure

### 1.4 Deliverables for Phase 1

- [ ] Complete dependency inventory (✅ done)
- [ ] Buffer usage map (all 76+ instances documented)
- [ ] Type compatibility matrix (UI ↔ Verifier)
- [ ] Algorithm specification document (exact steps for each operation)

---

## Phase 2: Browser-Compatible Crypto Layer

### Objective
**Create browser-compatible implementations of all crypto primitives that produce identical results to Node.js versions.**

### 2.1 SHA-256 Implementation

**Current**: `packages/canonical/src/sha256.ts`
- Synchronous: `createHash("sha256").update().digest()`
- Returns: `Buffer`

**Browser Version**: `packages/canonical/src/sha256.browser.ts` (✅ started)
- Async: `crypto.subtle.digest("SHA-256", input)`
- Returns: `Uint8Array`
- **Challenge**: All callers must become async

**Implementation Requirements**:
```typescript
// Must produce identical hash bytes
async function sha256Browser(bytes: Uint8Array | string): Promise<Uint8Array> {
  // 1. Convert input to Uint8Array
  // 2. Call crypto.subtle.digest("SHA-256", input)
  // 3. Return Uint8Array (must match Buffer bytes exactly)
}
```

**Testing Requirement**:
- Test vectors: Same input → Same output as Node.js version
- Hex representation must match exactly

### 2.2 Buffer Abstraction Layer

**Current**: Direct `Buffer` usage throughout

**Browser Solution**: Create abstraction that works in both environments

**Option A: Buffer Polyfill** (Recommended for v0)
- Use `buffer` npm package (already added to UI)
- Vite polyfills Buffer globally
- **Pros**: Minimal code changes
- **Cons**: Larger bundle size (~50KB)

**Option B: Uint8Array Abstraction** (Future optimization)
- Create `BufferLike` type: `Buffer | Uint8Array`
- Create utility functions: `toHex()`, `fromHex()`, `concat()`, `fromString()`
- **Pros**: Smaller bundle, more explicit
- **Cons**: Requires refactoring all Buffer usage

**Recommended**: Start with Option A (polyfill), document Option B for future.

### 2.3 JCS Canonicalization

**Current**: `packages/canonical/src/jcs.ts`
```typescript
const serialize = require("canonicalize") as (input: unknown) => string | undefined;
```

**Browser Solution**: Convert to ES module
```typescript
import canonicalize from "canonicalize";
```

**Action**: Update `jcs.ts` to use ES module import (works in both Node and browser with bundler)

### 2.4 Ed25519 Verification

**Current**: `packages/canonical/src/ed25519.ts`
- Uses `tweetnacl` (already browser-compatible)
- Uses `Buffer` for base64url conversion

**Browser Solution**: 
- Keep `tweetnacl` (works in both)
- Update base64url functions to work with Uint8Array
- ✅ Already started in `ed25519.ts`

### 2.5 Deliverables for Phase 2

- [ ] `packages/canonical/src/sha256.browser.ts` - Complete async implementation
- [ ] `packages/canonical/src/buffer-utils.ts` - Complete utility functions (✅ started)
- [ ] Update `packages/canonical/src/jcs.ts` - ES module import
- [ ] Update `packages/canonical/src/ed25519.ts` - Browser compatibility (✅ started)
- [ ] Unit tests: Compare Node.js vs browser SHA-256 outputs (must match exactly)
- [ ] Unit tests: Compare Node.js vs browser JCS outputs (must match exactly)

---

## Phase 3: Browser-Compatible Verifier Core

### Objective
**Create browser entry point that uses same verification logic as Node.js version, but with async browser APIs.**

### 3.1 Async Refactoring Strategy

**Challenge**: Node.js version is synchronous, browser crypto is async.

**Solution**: Create parallel async versions of all functions:

| Node.js Function | Browser Function | Changes Required |
|-----------------|------------------|------------------|
| `recomputeBundleCommitment()` | `recomputeBundleCommitmentBrowser()` | All `sha256()` → `await sha256Browser()` |
| `verifyPublisherSignature()` | `verifyPublisherSignatureBrowser()` | `Buffer.from()` → `stringToUint8Array()` |
| `verifySTHSignature()` | `verifySTHSignatureBrowser()` | `Buffer.from()` → `stringToUint8Array()` |
| `verifyLedgerInclusionProof()` | `verifyLedgerInclusionProofBrowser()` | All Buffer operations → Uint8Array |
| `verifyReceipt()` | `verifyReceiptBrowser()` | Make async, call async versions |

### 3.2 Bundle Recomputation (Browser)

**File**: `packages/verifier/src/bundle.browser.ts` (NEW)

**Function**: `recomputeBundleCommitmentBrowser()`

**Algorithm** (must match Node.js exactly):
1. Extract committed leaves in order (COMMITTED_LEAF_PATHS_ORDERED)
2. For each leaf:
   - Get value via `getValueByPath()`
   - Compute leaf hash: `await leafHashBrowser(path, value)`
3. Compute Merkle root: `await bundleMerkleRootBrowser(leafHashes)`
4. Compute bundle hash: `await bundleHashBrowser(merkleRoot)`

**Dependencies**:
- `leafHashBrowser()` - async version using `sha256Browser()`
- `bundleMerkleRootBrowser()` - async version using `bundleNodeBrowser()`
- `bundleHashBrowser()` - async version using `sha256Browser()`

### 3.3 Merkle Operations (Browser)

**File**: `packages/canonical/src/merkle.browser.ts` (NEW)

**Functions to create**:
- `leafHashBrowser(path, value): Promise<Uint8Array>`
- `bundleNodeBrowser(left, right): Promise<Uint8Array>`
- `bundleMerkleRootBrowser(leaves): Promise<Uint8Array>`
- `bundleHashBrowser(merkleRoot): Promise<Uint8Array>`
- `logLeafHashBrowser(commitmentRecord): Promise<Uint8Array>`
- `logNodeBrowser(left, right): Promise<Uint8Array>`
- `verifyLogProofBrowser(...): Promise<boolean>`

**Critical**: Must use same algorithm as Node.js version:
- Same duplicate-last rule
- Same node hashing: `SHA256("node:" + left + right)`
- Same leaf hashing: `SHA256("leaf:" + path + "\0" + JCS(value))`

### 3.4 Signature Verification (Browser)

**File**: `packages/verifier/src/signatures.browser.ts` (NEW)

**Functions**:
- `verifyPublisherSignatureBrowser(commitmentRecord): Promise<boolean>`
- `verifySTHSignatureBrowser(sth): Promise<boolean>`

**Algorithm** (must match Node.js):
1. Construct signing record (signature field = null)
2. JCS canonicalize: `jcs(signingRecord)`
3. Convert to bytes: `stringToUint8Array(canonical)`
4. Verify Ed25519: `ed25519Verify(message, signature, pubkey)`

### 3.5 Ledger Verification (Browser)

**File**: `packages/verifier/src/ledger.browser.ts` (NEW)

**Functions**:
- `verifyLedgerInclusionProofBrowser(...): Promise<boolean>`
- `verifySTHRootConsistencyBrowser(...): Promise<boolean>`

**Algorithm** (must match Node.js):
1. Compute log leaf hash: `await logLeafHashBrowser(commitmentRecord)`
2. Convert hex strings to Uint8Array
3. Verify proof: `await verifyLogProofBrowser(...)`

### 3.6 Main Browser Entry Point

**File**: `packages/verifier/src/browser.ts` (✅ started, needs completion)

**Function**: `verifyReceiptBrowser(bundle, receipt): Promise<VerificationResult>`

**Steps** (must match Node.js `verifyReceipt()` exactly):
1. `await recomputeBundleCommitmentBrowser(bundle)`
2. Verify bundle hash matches receipt
3. Verify merkle root matches receipt
4. Verify commitment record bundle_hash matches
5. Verify commitment record merkle_root matches
6. `await verifyPublisherSignatureBrowser(commitment_record)`
7. `await verifySTHSignatureBrowser(sth)`
8. `await verifyLedgerInclusionProofBrowser(...)`
9. `await verifySTHRootConsistencyBrowser(...)`

**Return Type**: Same `VerificationResult` as Node.js version
```typescript
{
  ok: boolean;
  errors: string[];
}
```

### 3.7 Package Exports

**File**: `packages/verifier/package.json`

**Add browser export**:
```json
{
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    },
    "./browser": {
      "types": "./dist/browser.d.ts",
      "default": "./dist/browser.js"
    }
  }
}
```

### 3.8 Deliverables for Phase 3

- [ ] `packages/canonical/src/merkle.browser.ts` - All Merkle operations (async)
- [ ] `packages/verifier/src/bundle.browser.ts` - Bundle recomputation (async)
- [ ] `packages/verifier/src/signatures.browser.ts` - Signature verification (async)
- [ ] `packages/verifier/src/ledger.browser.ts` - Ledger verification (async)
- [ ] `packages/verifier/src/browser.ts` - Main entry point (complete)
- [ ] `packages/verifier/package.json` - Add browser export
- [ ] Unit tests: Each function produces same output as Node.js version

---

## Phase 4: UI Integration

### Objective
**Replace verifier-shim with canonical verifier, ensuring type compatibility and async API usage.**

### 4.1 Type Conversion Layer

**File**: `apps/ui/src/lib/verifier-canonical.ts` (✅ created, needs completion)

**Functions Required**:

1. **`convertBundle(uiBundle: ResponseBundle): Bundle`**
   - Map UI bundle structure to verifier Bundle
   - Handle `session_id`, `created_at` (UI-specific, not in verifier)
   - Ensure all verifier-required fields present

2. **`convertReceipt(uiReceipt: CommitReceipt): Receipt`**
   - Map UI receipt to verifier Receipt
   - Ensure `commitment_record`, `inclusion_proof`, `sth` match verifier types
   - Handle field name differences

3. **`convertResult(verifierResult: VerificationResult): UIResult`**
   - Map verifier result to UI display format
   - Extract detailed check results
   - Format errors for UI display

### 4.2 Main Verification Function

**File**: `apps/ui/src/lib/verifier-canonical.ts`

**Function**: `verifyReceipt(bundle, receipt): Promise<UIResult>`

**Implementation**:
```typescript
export async function verifyReceipt(
  bundle: ResponseBundle,
  receipt: CommitReceipt
): Promise<FullVerificationResult> {
  // 1. Convert UI types to verifier types
  const verifierBundle = convertBundle(bundle);
  const verifierReceipt = convertReceipt(receipt);
  
  // 2. Call canonical verifier (browser version)
  const verifierResult = await verifyReceiptBrowser(verifierBundle, verifierReceipt);
  
  // 3. Convert result to UI format
  return convertResult(verifierResult, bundle, receipt);
}
```

### 4.3 Update UI Components

**File**: `apps/ui/src/components/VerificationDrawer.tsx`

**Changes**:
1. Replace import:
   ```typescript
   // OLD:
   import { verifyReceipt } from "@/lib/verifier-shim";
   
   // NEW:
   import { verifyReceipt } from "@/lib/verifier-canonical";
   ```
2. Function is already async (✅ compatible)
3. Result format should match (verify compatibility)

### 4.4 Deprecate Verifier-Shim

**File**: `apps/ui/src/lib/verifier-shim.ts`

**Action**:
1. Add deprecation notice at top:
   ```typescript
   /**
    * @deprecated Use @trident/verifier/browser via verifier-canonical.ts instead
    * This file will be removed in a future version.
    */
   ```
2. Keep for now (during migration)
3. Remove after Phase 5 (testing complete)

### 4.5 Production Build Safety

**Requirement**: Production builds must use canonical verifier, no silent fallbacks.

**Implementation**:
1. Remove `ENABLE_FULL_VERIFIER` flag (always use canonical)
2. Add build-time check: Fail if verifier unavailable
3. Add runtime check: Show error if verification fails to load

**File**: `apps/ui/src/lib/verifier-canonical.ts`
```typescript
export function isVerifierAvailable(): boolean {
  try {
    // Check if browser verifier can be imported
    return typeof verifyReceiptBrowser === "function";
  } catch {
    return false;
  }
}

// In production build, fail fast if verifier unavailable
if (import.meta.env.PROD && !isVerifierAvailable()) {
  throw new Error("Canonical verifier unavailable in production build");
}
```

### 4.6 Dev-Only Fallback (Optional)

**If needed for development**, create explicit fallback:
```typescript
if (import.meta.env.DEV && !isVerifierAvailable()) {
  console.warn("Using dev-only fallback verifier. Production builds require canonical verifier.");
  // Use simplified fallback (must be visually disclosed in UI)
}
```

**UI Display**: If using fallback, show warning banner:
```typescript
{isDevFallback && (
  <Alert variant="warning">
    Development mode: Using fallback verifier. Production builds use canonical verifier.
  </Alert>
)}
```

### 4.7 Deliverables for Phase 4

- [ ] Complete `apps/ui/src/lib/verifier-canonical.ts`:
  - [ ] `convertBundle()` - Type conversion
  - [ ] `convertReceipt()` - Type conversion
  - [ ] `convertResult()` - Result mapping
  - [ ] `verifyReceipt()` - Main function
  - [ ] `isVerifierAvailable()` - Availability check
- [ ] Update `apps/ui/src/components/VerificationDrawer.tsx` - Use canonical verifier
- [ ] Deprecate `apps/ui/src/lib/verifier-shim.ts`
- [ ] Add production build safety checks
- [ ] Add dev-only fallback (if needed) with visual disclosure

---

## Phase 5: Testing and Parity Verification

### Objective
**Prove that browser verifier produces identical results to CLI verifier for all conformance vectors.**

### 5.1 Conformance Vector Testing

**Current**: `packages/verifier/test/verifier.conformance.spec.ts`

**Test Vectors**:
1. `0001`: Minimal bundle + receipt
2. `0002`: Redacted bundle + receipt + disclosed leaves
3. `0003`: Odd ledger7 duplicate-last-leaf
4. `0004-0005`: Revision chain (parent + child)

**Browser Test Strategy**:

**Option A: Browser E2E Tests** (Recommended)
- Load conformance vectors in browser
- Run `verifyReceiptBrowser()` on each
- Compare results with CLI results (stored as fixtures)

**Option B: Unit Tests with jsdom**
- Use jsdom to simulate browser environment
- Run browser verifier in test environment
- Compare with Node.js verifier results

**File**: `apps/ui/test/verifier-parity.spec.ts` (NEW)

**Test Structure**:
```typescript
describe("Verifier Parity Tests", () => {
  const vectors = [
    { id: "0001", bundle: "...", receipt: "..." },
    // ... all vectors
  ];

  for (const vector of vectors) {
    it(`Vector ${vector.id}: Browser result matches CLI`, async () => {
      // 1. Run browser verifier
      const browserResult = await verifyReceiptBrowser(vector.bundle, vector.receipt);
      
      // 2. Run CLI verifier (or load expected result)
      const cliResult = verifyReceipt(vector.bundle, vector.receipt);
      
      // 3. Compare
      expect(browserResult.ok).toBe(cliResult.ok);
      expect(browserResult.errors).toEqual(cliResult.errors);
    });
  }
});
```

### 5.2 Algorithm Parity Tests

**Test Each Crypto Operation**:

1. **SHA-256 Parity**:
   ```typescript
   it("SHA-256 produces identical hashes", async () => {
     const input = "test string";
     const nodeHash = sha256(input).toString("hex");
     const browserHash = await sha256Browser(input);
     const browserHex = uint8ArrayToHex(browserHash);
     expect(browserHex).toBe(nodeHash);
   });
   ```

2. **JCS Parity**:
   ```typescript
   it("JCS produces identical canonicalization", () => {
     const obj = { b: 2, a: 1 };
     const nodeJcs = jcs(obj);
     const browserJcs = jcs(obj); // Same function, should work
     expect(browserJcs).toBe(nodeJcs);
   });
   ```

3. **Merkle Root Parity**:
   ```typescript
   it("Merkle root computation matches", async () => {
     const leaves = [/* test data */];
     const nodeRoot = bundleMerkleRoot(leaves).toString("hex");
     const browserRoot = await bundleMerkleRootBrowser(leaves);
     const browserHex = uint8ArrayToHex(browserRoot);
     expect(browserHex).toBe(nodeRoot);
   });
   ```

### 5.3 Error Message Parity

**Requirement**: Error messages should be identical (or at least equivalent).

**Test**:
```typescript
it("Error messages match for invalid inputs", async () => {
  const invalidBundle = { /* mutated bundle */ };
  const receipt = { /* valid receipt */ };
  
  const nodeResult = verifyReceipt(invalidBundle, receipt);
  const browserResult = await verifyReceiptBrowser(invalidBundle, receipt);
  
  // Error messages should be equivalent
  expect(browserResult.errors.length).toBe(nodeResult.errors.length);
  // Check that error categories match
});
```

### 5.4 Performance Testing

**Measure browser verifier performance**:
- Bundle hash computation time
- Full verification time
- Compare with Node.js (browser will be slower, but should be acceptable)

**Acceptance Criteria**:
- Browser verification completes in < 5 seconds for typical bundle
- No significant performance regression vs verifier-shim

### 5.5 Deliverables for Phase 5

- [ ] `apps/ui/test/verifier-parity.spec.ts` - Conformance vector tests
- [ ] `packages/canonical/test/parity.spec.ts` - Crypto operation parity tests
- [ ] All conformance vectors pass in browser
- [ ] Error message parity verified
- [ ] Performance benchmarks documented
- [ ] CI integration: Run parity tests in browser environment

---

## Phase 6: Migration and Cleanup

### Objective
**Complete migration, remove deprecated code, update documentation.**

### 6.1 Migration Checklist

- [ ] All UI components use canonical verifier
- [ ] All tests pass (parity verified)
- [ ] Production build verified (no fallbacks)
- [ ] Performance acceptable
- [ ] Documentation updated

### 6.2 Remove Deprecated Code

**Files to Remove**:
- `apps/ui/src/lib/verifier-shim.ts` (after migration complete)
- `apps/ui/src/lib/verifier.ts` (if only re-exports verifier-shim)

**Action**: 
1. Verify no imports remain
2. Remove files
3. Update any remaining references

### 6.3 Documentation Updates

**Files to Update**:
- `apps/ui/README.md` - Update verification section
- `packages/verifier/README.md` - Document browser usage
- `docs/VERIFIER_BROWSER.md` - Complete browser guide
- `docs/DEV.md` - Update development workflow

### 6.4 Deliverables for Phase 6

- [ ] Remove `verifier-shim.ts`
- [ ] Update all documentation
- [ ] Migration complete
- [ ] PR ready for review

---

## Risk Assessment and Mitigation

### Risk 1: Algorithm Divergence

**Risk**: Browser implementation produces different results than Node.js.

**Mitigation**:
- Comprehensive parity tests (Phase 5)
- Code review: Compare algorithms line-by-line
- Use same test vectors for both
- Fail CI if parity tests fail

### Risk 2: Performance Degradation

**Risk**: Browser verifier significantly slower than verifier-shim.

**Mitigation**:
- Performance benchmarks (Phase 5)
- Optimize hot paths if needed
- Consider Web Workers for heavy computation
- Acceptable threshold: < 2x slower than Node.js

### Risk 3: Type Conversion Errors

**Risk**: UI types don't map correctly to verifier types.

**Mitigation**:
- Comprehensive type conversion tests
- Runtime validation of converted types
- Clear error messages for type mismatches

### Risk 4: Bundle Size Increase

**Risk**: Browser verifier adds significant bundle size.

**Mitigation**:
- Measure bundle size before/after
- Use tree-shaking (Vite handles this)
- Consider code splitting if needed
- Acceptable threshold: < 100KB gzipped

### Risk 5: Production Build Failures

**Risk**: Verifier unavailable in production build.

**Mitigation**:
- Build-time checks (Phase 4)
- Runtime availability checks
- Clear error messages
- Fail fast (no silent fallbacks)

---

## Success Criteria

### Must Have (Blocking)

1. ✅ **Parity**: All conformance vectors produce identical results (pass/fail, errors)
2. ✅ **Production Safety**: Production builds cannot silently downgrade verification
3. ✅ **Type Safety**: All type conversions validated
4. ✅ **Documentation**: Complete migration guide

### Should Have (Important)

1. ⚠️ **Performance**: Browser verification < 5 seconds for typical bundle
2. ⚠️ **Bundle Size**: < 100KB gzipped increase
3. ⚠️ **Error Messages**: Equivalent error messages (same information)

### Nice to Have (Future)

1. 🔮 **Web Workers**: Offload verification to worker thread
2. 🔮 **Incremental Verification**: Verify parts incrementally
3. 🔮 **Caching**: Cache verification results

---

## Implementation Timeline

### Week 1: Foundation (Phases 1-2)
- Complete dependency audit
- Create browser crypto functions
- Create buffer utilities
- Unit tests for crypto parity

### Week 2: Core Implementation (Phase 3)
- Create browser verifier functions
- Implement async versions
- Package exports
- Unit tests for each function

### Week 3: Integration (Phase 4)
- Type conversion layer
- UI integration
- Production safety checks
- Component updates

### Week 4: Testing (Phase 5)
- Parity tests
- Conformance vector tests
- Performance benchmarks
- CI integration

### Week 5: Cleanup (Phase 6)
- Remove deprecated code
- Documentation
- Final review
- PR submission

---

## Current Implementation Status

### ✅ Completed

1. **Infrastructure Setup**:
   - `buffer` polyfill added to UI package
   - Vite config updated with polyfills
   - Browser entry point skeleton created (`packages/verifier/src/browser.ts`)
   - UI integration wrapper created (`apps/ui/src/lib/verifier-canonical.ts`)

2. **Partial Browser Compatibility**:
   - `packages/canonical/src/sha256.browser.ts` - Started
   - `packages/canonical/src/buffer-utils.ts` - Created
   - `packages/canonical/src/ed25519.ts` - Updated for browser

3. **Documentation**:
   - Audit document created
   - Unification plan created
   - This review document

### ⚠️ Incomplete / Issues

1. **Browser Verifier Functions Missing**:
   - `packages/verifier/src/bundle.browser.ts` - **NOT CREATED**
   - `packages/verifier/src/signatures.browser.ts` - **NOT CREATED**
   - `packages/verifier/src/ledger.browser.ts` - **NOT CREATED**
   - `packages/canonical/src/merkle.browser.ts` - **NOT CREATED**

2. **Current `verifier-canonical.ts` Issue**:
   - Tries to import Node.js version: `import { verifyReceipt as verifyReceiptNode } from "@trident/verifier"`
   - This will **FAIL in browser** (Node.js APIs not available)
   - Should import from `@trident/verifier/browser` instead

3. **Current `browser.ts` Issue**:
   - References functions that don't exist:
     - `recomputeBundleCommitmentBrowser()` - **DOESN'T EXIST**
     - `formatHashStringBrowser()` - **DOESN'T EXIST**
     - `verifyPublisherSignatureBrowser()` - **DOESN'T EXIST**
     - `verifySTHSignatureBrowser()` - **DOESN'T EXIST**
     - `verifyLedgerInclusionProofBrowser()` - **DOESN'T EXIST**
     - `verifySTHRootConsistencyBrowser()` - **DOESN'T EXIST**

4. **Type Conversion Not Implemented**:
   - `convertBundle()` - Currently just type cast (may fail at runtime)
   - `convertReceipt()` - Currently just type cast (may fail at runtime)
   - Need actual field mapping

### 🔴 Critical Blockers

1. **Cannot use Node.js verifier in browser**:
   - Current `verifier-canonical.ts` imports Node.js version
   - Will fail with "Buffer is not defined" or "crypto.createHash is not a function"
   - **Must use browser version instead**

2. **Missing browser implementations**:
   - All browser-specific functions need to be created
   - Cannot proceed with UI integration until these exist

3. **Async refactoring required**:
   - All crypto operations must become async
   - All Merkle operations must become async
   - All verifier functions must become async

---

## Open Questions

1. **Bundle Size**: Is 100KB acceptable? Should we optimize further?
2. **Performance**: What's acceptable verification time in browser?
3. **Fallback Strategy**: Do we need dev-only fallback, or fail-fast?
4. **Error Messages**: Must they be identical, or just equivalent?
5. **Web Workers**: Should we implement now, or defer?
6. **Buffer Strategy**: Use polyfill (easier) or Uint8Array abstraction (smaller bundle)?

---

## Revised Implementation Order

### Immediate Priority: Fix Current Issues

**Before proceeding, must fix**:

1. **Update `verifier-canonical.ts`**:
   - Change import from `@trident/verifier` to `@trident/verifier/browser`
   - Use async API
   - Implement proper type conversion

2. **Complete browser crypto functions**:
   - Finish `sha256.browser.ts`
   - Complete `buffer-utils.ts`
   - Test crypto parity

3. **Create browser Merkle functions**:
   - `merkle.browser.ts` with all async functions
   - Test Merkle parity

4. **Create browser verifier functions**:
   - `bundle.browser.ts`
   - `signatures.browser.ts`
   - `ledger.browser.ts`
   - Complete `browser.ts`

### Then Proceed with Phases 4-6

---

## Next Steps

1. **Review this plan** with team
2. **Answer open questions**
3. **Fix current implementation issues** (critical)
4. **Complete browser implementations** (blocking)
5. **Proceed with integration and testing**

---

## Critical Path

```
1. Complete browser crypto layer (sha256, buffer utils)
   ↓
2. Create browser Merkle operations (merkle.browser.ts)
   ↓
3. Create browser verifier functions (bundle, signatures, ledger)
   ↓
4. Complete browser entry point (browser.ts)
   ↓
5. Fix verifier-canonical.ts (use browser version)
   ↓
6. Test parity with conformance vectors
   ↓
7. Update UI components
   ↓
8. Remove verifier-shim
```
