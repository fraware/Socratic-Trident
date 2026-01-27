# Verifier Unification - Executive Summary

## Mission Statement

**Eliminate split-brain verification by ensuring the UI uses the exact same verification logic as the CLI tool (`st-verify`), producing identical results for all inputs.**

---

## Current Problem

### Split-Brain Verification Risk

**CLI Path**:
```
Bundle + Receipt → @trident/verifier → verifyReceipt() → Result
```
- Uses Node.js APIs (Buffer, node:crypto)
- Synchronous operations
- Canonical implementation

**UI Path** (Current):
```
Bundle + Receipt → verifier-shim.ts → verifyReceipt() → Result
```
- Uses browser APIs (Web Crypto, Uint8Array)
- Separate implementation
- **Risk**: Algorithmic divergence

**Problem**: Two implementations can drift, producing different results for the same input.

---

## Solution Architecture

### Unified Verification Path

**CLI Path** (unchanged):
```
Bundle + Receipt → @trident/verifier → verifyReceipt() → Result
```

**UI Path** (new):
```
Bundle + Receipt → @trident/verifier/browser → verifyReceiptBrowser() → Result
```

**Key Principle**: Same algorithm, different runtime APIs.

---

## Implementation Phases

### Phase 1: Foundation ✅ (Partially Complete)

**Objective**: Create browser-compatible crypto primitives.

**Status**:
- ✅ `sha256.browser.ts` - Created (async Web Crypto API)
- ✅ `buffer-utils.ts` - Created (Uint8Array utilities)
- ✅ `ed25519.ts` - Updated (browser-compatible)
- ⚠️ `jcs.ts` - Still uses `require()`, needs ES module import
- ❌ Parity tests - Not created

**Deliverables**:
- [x] Browser SHA-256 implementation
- [x] Buffer utility functions
- [ ] JCS ES module conversion
- [ ] Crypto parity unit tests

---

### Phase 2: Browser Merkle Operations ❌ (Not Started)

**Objective**: Create async browser versions of all Merkle tree operations.

**Required Functions** (in `packages/canonical/src/merkle.browser.ts`):

1. `leafHashBrowser(path, value): Promise<Uint8Array>`
   - Algorithm: `SHA256("leaf:" + path + "\0" + JCS(value))`
   - Must match Node.js `leafHash()` output exactly

2. `bundleNodeBrowser(left, right): Promise<Uint8Array>`
   - Algorithm: `SHA256("node:" + left + right)`
   - Must match Node.js `bundleNode()` output exactly

3. `bundleMerkleRootBrowser(leaves): Promise<Uint8Array>`
   - Algorithm: Same duplicate-last rule as Node.js
   - Must match Node.js `bundleMerkleRoot()` output exactly

4. `bundleHashBrowser(merkleRoot): Promise<Uint8Array>`
   - Algorithm: `SHA256("bundle:rb.v1\0" + merkleRoot)`
   - Must match Node.js `bundleHash()` output exactly

5. `logLeafHashBrowser(commitmentRecord): Promise<Uint8Array>`
   - Algorithm: `SHA256("logleaf:" + JCS(commitmentRecord))`
   - Must match Node.js `logLeafHash()` output exactly

6. `logNodeBrowser(left, right): Promise<Uint8Array>`
   - Algorithm: `SHA256("lognode:" + left + right)`
   - Must match Node.js `logNode()` output exactly

7. `verifyLogProofBrowser(...): Promise<boolean>`
   - Algorithm: Same proof verification as Node.js
   - Must match Node.js `verifyLogProof()` output exactly

**Testing Requirement**: Each function must produce identical output to Node.js version for same inputs.

**Deliverables**:
- [ ] `packages/canonical/src/merkle.browser.ts` - All functions implemented
- [ ] Unit tests comparing Node.js vs browser outputs
- [ ] Algorithm documentation (exact steps)

---

### Phase 3: Browser Verifier Core ❌ (Not Started)

**Objective**: Create browser-compatible versions of all verifier functions.

#### 3.1 Bundle Recomputation

**File**: `packages/verifier/src/bundle.browser.ts` (NEW)

**Function**: `recomputeBundleCommitmentBrowser(bundle): Promise<{...}>`

**Algorithm** (must match Node.js exactly):
1. Extract committed leaves in order (`COMMITTED_LEAF_PATHS_ORDERED`)
2. For each path:
   - Get value: `getValueByPath(bundle, path)`
   - Compute hash: `await leafHashBrowser(path, value)`
3. Compute Merkle root: `await bundleMerkleRootBrowser(leafHashes)`
4. Compute bundle hash: `await bundleHashBrowser(merkleRoot)`

**Return Type**: Same as Node.js, but with `Uint8Array` instead of `Buffer`:
```typescript
{
  leafHashes: Uint8Array[];
  merkleRoot: Uint8Array;
  bundleHash: Uint8Array;
  leafHashesByPath: Record<string, Uint8Array>;
}
```

**Helper Function**: `formatHashStringBrowser(hash: Uint8Array): string`
- Convert Uint8Array to hex, format as "sha256:hex"
- Must match Node.js `formatHashString()` output

#### 3.2 Signature Verification

**File**: `packages/verifier/src/signatures.browser.ts` (NEW)

**Function**: `verifyPublisherSignatureBrowser(commitmentRecord): Promise<boolean>`

**Algorithm** (must match Node.js exactly):
1. Extract pubkey and signature from `commitmentRecord.publisher`
2. Construct signing record (signature field = null)
3. JCS canonicalize: `jcs(signingRecord)`
4. Convert to bytes: `stringToUint8Array(canonical)`
5. Verify: `ed25519Verify(message, signature, pubkey)`

**Function**: `verifySTHSignatureBrowser(sth): Promise<boolean>`

**Algorithm** (must match Node.js exactly):
1. Extract pubkey and signature from `sth`
2. Construct STH for signing (signature field = null)
3. JCS canonicalize: `jcs(sthForSigning)`
4. Convert to bytes: `stringToUint8Array(canonical)`
5. Verify: `ed25519Verify(message, signature, pubkey)`

#### 3.3 Ledger Verification

**File**: `packages/verifier/src/ledger.browser.ts` (NEW)

**Function**: `verifyLedgerInclusionProofBrowser(commitmentRecord, inclusionProof, sth): Promise<boolean>`

**Algorithm** (must match Node.js exactly):
1. Compute log leaf hash: `await logLeafHashBrowser(commitmentRecord)`
2. Convert to hex: `uint8ArrayToHex(logLeaf)`
3. Compare with `inclusionProof.leaf_hash` (remove "sha256:" prefix)
4. Extract root hash from STH: `hexToUint8Array(sth.root_hash)`
5. Convert audit path: `inclusionProof.audit_path.map(hexToUint8Array)`
6. Verify proof: `await verifyLogProofBrowser(logLeaf, rootHash, auditPath, ...)`

**Function**: `verifySTHRootConsistencyBrowser(inclusionProof, sth): Promise<boolean>`

**Algorithm**: Same as Node.js (currently returns `true`, covered by inclusion proof)

#### 3.4 Main Browser Entry Point

**File**: `packages/verifier/src/browser.ts` (✅ Started, needs completion)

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

**Return Type**: Same as Node.js
```typescript
{
  ok: boolean;
  errors: string[];
}
```

#### 3.5 Package Exports

**File**: `packages/verifier/package.json`

**Add**:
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

**Deliverables**:
- [ ] `packages/verifier/src/bundle.browser.ts`
- [ ] `packages/verifier/src/signatures.browser.ts`
- [ ] `packages/verifier/src/ledger.browser.ts`
- [ ] Complete `packages/verifier/src/browser.ts`
- [ ] Update `packages/verifier/package.json` exports
- [ ] Unit tests for each function

---

### Phase 4: UI Integration ⚠️ (Started, Needs Fixes)

**Objective**: Replace verifier-shim with canonical verifier.

#### 4.1 Fix Type Conversion

**File**: `apps/ui/src/lib/verifier-canonical.ts` (✅ Created, ⚠️ Needs fixes)

**Current Issues**:
1. ❌ Imports Node.js version: `import { verifyReceipt as verifyReceiptNode } from "@trident/verifier"`
   - **Fix**: Change to `import { verifyReceiptBrowser } from "@trident/verifier/browser"`
2. ❌ Type conversions are just casts: `as unknown as Bundle`
   - **Fix**: Implement actual field mapping
3. ❌ Not async: Calls sync function
   - **Fix**: Use `await verifyReceiptBrowser()`

**Required Functions**:

1. **`convertBundle(uiBundle: ResponseBundle): Bundle`**
   - Map UI structure to verifier structure
   - Handle `session_id`, `created_at` (UI-specific, may need to strip or map)
   - Ensure all verifier-required fields present
   - Validate structure

2. **`convertReceipt(uiReceipt: CommitReceipt): Receipt`**
   - Map UI receipt to verifier Receipt
   - Key mappings:
     - `receipt.commitment_record` → Must match verifier `CommitmentRecord` structure
     - `receipt.inclusion_proof` → Must match verifier `InclusionProof` structure
     - `receipt.sth` → Must match verifier `SignedTreeHead` structure
   - Handle field name differences

3. **`convertResult(verifierResult, bundle, receipt): FullVerificationResult`**
   - Map verifier result to UI display format
   - Extract detailed check information
   - Format errors for UI

#### 4.2 Update UI Components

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
3. Verify result format compatibility

#### 4.3 Production Safety

**Requirement**: Production builds must fail if verifier unavailable.

**Implementation**:
```typescript
// In verifier-canonical.ts
if (import.meta.env.PROD) {
  // Verify browser verifier is available at build time
  try {
    await import("@trident/verifier/browser");
  } catch (error) {
    throw new Error("Canonical verifier unavailable in production build");
  }
}
```

**Deliverables**:
- [ ] Fix `verifier-canonical.ts`:
  - [ ] Use browser import
  - [ ] Implement proper type conversion
  - [ ] Make async
- [ ] Update `VerificationDrawer.tsx` import
- [ ] Add production build safety checks
- [ ] Test in browser environment

---

### Phase 5: Parity Testing ❌ (Not Started)

**Objective**: Prove browser verifier produces identical results to CLI.

#### 5.1 Conformance Vector Tests

**File**: `apps/ui/test/verifier-parity.spec.ts` (NEW)

**Test Structure**:
```typescript
import { verifyReceiptBrowser } from "@trident/verifier/browser";
import { verifyReceipt } from "@trident/verifier";
import { loadBundle, loadReceipt } from "@trident/verifier";

describe("Verifier Parity", () => {
  const vectors = [
    {
      id: "0001",
      bundle: loadBundle("conformance_bundle_rb_v1_minimal_0001.json"),
      receipt: loadReceipt("conformance_receipt_v1_minimal_0001.json")
    },
    // ... all vectors
  ];

  for (const vector of vectors) {
    it(`Vector ${vector.id}: Browser matches CLI`, async () => {
      const cliResult = verifyReceipt(vector.bundle, vector.receipt);
      const browserResult = await verifyReceiptBrowser(vector.bundle, vector.receipt);
      
      expect(browserResult.ok).toBe(cliResult.ok);
      expect(browserResult.errors).toEqual(cliResult.errors);
    });
  }
});
```

#### 5.2 Algorithm-Level Tests

**Test Each Crypto Operation**:

1. **SHA-256 Parity**:
   - Same input → Same output (hex representation)
   - Test with strings, Uint8Array, various lengths

2. **JCS Parity**:
   - Same object → Same canonical string
   - Test with nested objects, arrays, edge cases

3. **Merkle Operations Parity**:
   - Same leaves → Same Merkle root
   - Test with various tree sizes, odd/even counts

4. **Bundle Hash Parity**:
   - Same bundle → Same bundle hash
   - Test with all conformance vectors

#### 5.3 Error Message Parity

**Test**: Error messages should be equivalent (same information, may differ in wording).

**Deliverables**:
- [ ] `apps/ui/test/verifier-parity.spec.ts` - Conformance vector tests
- [ ] `packages/canonical/test/parity.spec.ts` - Crypto operation tests
- [ ] All tests pass (browser matches CLI)
- [ ] CI integration

---

### Phase 6: Cleanup ❌ (Not Started)

**Objective**: Remove deprecated code, update documentation.

**Deliverables**:
- [ ] Mark `verifier-shim.ts` as deprecated
- [ ] Remove `verifier-shim.ts` (after migration verified)
- [ ] Update all documentation
- [ ] Migration complete

---

## Critical Success Factors

### Must Have (Blocking)

1. ✅ **Parity**: All conformance vectors produce identical results
   - Same `ok` value
   - Same `errors` array (or equivalent)

2. ✅ **Production Safety**: Cannot silently downgrade verification
   - Build-time check: Fail if verifier unavailable
   - Runtime check: Fail fast if verification fails
   - No silent fallbacks

3. ✅ **Type Safety**: All type conversions validated
   - Runtime validation of converted types
   - Clear error messages for mismatches

### Should Have (Important)

1. ⚠️ **Performance**: Browser verification completes in reasonable time
   - Target: < 5 seconds for typical bundle
   - Benchmark vs verifier-shim

2. ⚠️ **Bundle Size**: Acceptable increase
   - Target: < 100KB gzipped
   - Measure before/after

3. ⚠️ **Error Messages**: Equivalent information
   - Same error categories
   - Same actionable information

---

## Risk Mitigation

### Risk 1: Algorithm Divergence

**Mitigation**:
- Comprehensive parity tests (Phase 5)
- Code review: Compare algorithms line-by-line
- Use same test vectors
- CI blocks if parity fails

### Risk 2: Type Conversion Errors

**Mitigation**:
- Runtime validation of converted types
- Clear error messages
- Test with real UI data structures

### Risk 3: Performance Issues

**Mitigation**:
- Benchmark early
- Optimize hot paths if needed
- Consider Web Workers for heavy computation

### Risk 4: Production Build Failures

**Mitigation**:
- Build-time availability checks
- Clear error messages
- Fail fast (no silent fallbacks)

---

## Implementation Checklist

### Immediate (Critical Path)

- [ ] **Fix `verifier-canonical.ts`**: Use browser import, implement type conversion
- [ ] **Complete `merkle.browser.ts`**: All Merkle operations (async)
- [ ] **Create `bundle.browser.ts`**: Bundle recomputation (async)
- [ ] **Create `signatures.browser.ts`**: Signature verification (async)
- [ ] **Create `ledger.browser.ts`**: Ledger verification (async)
- [ ] **Complete `browser.ts`**: Main entry point
- [ ] **Update package.json**: Add browser export

### Next (Integration)

- [ ] **Update UI components**: Use canonical verifier
- [ ] **Add production safety**: Build-time checks
- [ ] **Create parity tests**: Conformance vectors
- [ ] **Run tests**: Verify parity

### Final (Cleanup)

- [ ] **Remove verifier-shim**: After migration verified
- [ ] **Update documentation**: Complete guides
- [ ] **Final review**: PR ready

---

## Key Decisions Needed

1. **Buffer Strategy**: 
   - Option A: Use `buffer` polyfill (easier, larger bundle)
   - Option B: Uint8Array abstraction (smaller, more work)
   - **Recommendation**: Start with Option A, optimize later

2. **Fallback Strategy**:
   - Option A: Fail fast (no fallback)
   - Option B: Dev-only fallback with visual disclosure
   - **Recommendation**: Option A (fail fast) for production safety

3. **Error Message Strategy**:
   - Option A: Identical messages (more work)
   - Option B: Equivalent messages (acceptable)
   - **Recommendation**: Option B (equivalent is acceptable)

---

## Next Steps

1. **Review this summary** - Confirm approach
2. **Answer key decisions** - Buffer strategy, fallback, etc.
3. **Begin Phase 2** - Create browser Merkle operations
4. **Continue with Phases 3-6** - Complete implementation
