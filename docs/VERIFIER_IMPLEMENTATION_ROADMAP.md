# Verifier Unification - Implementation Roadmap

## Overview

This document provides a clear, actionable roadmap for eliminating split-brain verification by making the canonical verifier work in the browser.

---

## Current Status Summary

### ✅ Completed
- Infrastructure: Buffer polyfill, Vite config
- Browser crypto utilities: `sha256.browser.ts`, `buffer-utils.ts`
- Ed25519: Browser-compatible
- Documentation: Complete audit and review

### ⚠️ In Progress
- `verifier-canonical.ts`: Created but has wrong imports
- `browser.ts`: Skeleton exists, references missing functions

### ❌ Not Started
- Browser Merkle operations (`merkle.browser.ts`)
- Browser verifier functions (`bundle.browser.ts`, `signatures.browser.ts`, `ledger.browser.ts`)
- Parity tests
- Type conversion implementation

---

## Implementation Phases

### Phase 1: Fix Foundation (1-2 days)

**Objective**: Complete browser crypto layer and fix critical issues.

#### Tasks

1. **Fix JCS ES Module** (30 min)
   - File: `packages/canonical/src/jcs.ts`
   - Change: `require("canonicalize")` → `import canonicalize from "canonicalize"`
   - Test: Verify output unchanged

2. **Complete Buffer Utilities** (1 hour)
   - File: `packages/canonical/src/buffer-utils.ts`
   - Verify all functions work correctly
   - Add unit tests

3. **Fix verifier-canonical.ts Imports** (30 min)
   - File: `apps/ui/src/lib/verifier-canonical.ts`
   - Change: Import from `@trident/verifier/browser` (not Node.js version)
   - Change: Make async (use `await`)
   - Test: Verify imports work

**Deliverables**:
- [ ] `jcs.ts` uses ES module import
- [ ] `verifier-canonical.ts` uses browser import
- [ ] All imports resolve correctly

---

### Phase 2: Browser Merkle Operations (2-3 days)

**Objective**: Create async browser versions of all Merkle tree operations.

**File**: `packages/canonical/src/merkle.browser.ts` (NEW)

#### Implementation Order

1. **`leafHashBrowser()`** (2 hours)
   - Simplest function
   - Algorithm: `SHA256("leaf:" + path + "\0" + JCS(value))`
   - Test: Compare with Node.js `leafHash()` output

2. **`bundleNodeBrowser()`** (1 hour)
   - Algorithm: `SHA256("node:" + left + right)`
   - Test: Compare with Node.js `bundleNode()` output

3. **`bundleMerkleRootBrowser()`** (4 hours)
   - Most complex - must match duplicate-last rule exactly
   - Test: Compare with Node.js for various tree sizes

4. **`bundleHashBrowser()`** (1 hour)
   - Algorithm: `SHA256("bundle:rb.v1\0" + merkleRoot)`
   - Test: Compare with Node.js

5. **`logLeafHashBrowser()`** (1 hour)
   - Algorithm: `SHA256("logleaf:" + JCS(commitmentRecord))`
   - Test: Compare with Node.js

6. **`logNodeBrowser()`** (1 hour)
   - Algorithm: `SHA256("lognode:" + left + right)`
   - Test: Compare with Node.js

7. **`verifyLogProofBrowser()`** (3 hours)
   - Complex proof verification
   - Must match Node.js algorithm exactly
   - Test: Compare with Node.js for various proofs

**Testing Strategy**:
- For each function: Same input → Same output (hex representation)
- Use conformance vectors as test data
- Fail if outputs don't match exactly

**Deliverables**:
- [ ] `merkle.browser.ts` with all 7 functions
- [ ] Unit tests comparing Node.js vs browser outputs
- [ ] All tests pass (identical outputs)

---

### Phase 3: Browser Verifier Functions (2-3 days)

**Objective**: Create browser-compatible versions of all verifier functions.

#### 3.1 Bundle Recomputation (1 day)

**File**: `packages/verifier/src/bundle.browser.ts` (NEW)

**Functions**:
- `recomputeBundleCommitmentBrowser()` - Main function
- `formatHashStringBrowser()` - Helper

**Algorithm**: Must match Node.js `recomputeBundleCommitment()` exactly:
1. Extract committed leaves in order
2. Hash each leaf
3. Compute Merkle root
4. Compute bundle hash

**Test**: Compare output with Node.js version for conformance vectors

#### 3.2 Signature Verification (4 hours)

**File**: `packages/verifier/src/signatures.browser.ts` (NEW)

**Functions**:
- `verifyPublisherSignatureBrowser()`
- `verifySTHSignatureBrowser()`

**Algorithm**: Must match Node.js exactly:
1. Construct signing record (signature = null)
2. JCS canonicalize
3. Convert to bytes
4. Ed25519 verify

**Test**: Compare results with Node.js version

#### 3.3 Ledger Verification (4 hours)

**File**: `packages/verifier/src/ledger.browser.ts` (NEW)

**Functions**:
- `verifyLedgerInclusionProofBrowser()`
- `verifySTHRootConsistencyBrowser()`

**Algorithm**: Must match Node.js exactly:
1. Compute log leaf hash
2. Convert hex strings to Uint8Array
3. Verify proof using `verifyLogProofBrowser()`

**Test**: Compare results with Node.js version

#### 3.4 Complete Browser Entry Point (2 hours)

**File**: `packages/verifier/src/browser.ts`

**Function**: `verifyReceiptBrowser()`

**Implementation**: Copy exact steps from Node.js `verifyReceipt()`, but async

**Test**: Compare results with Node.js for all conformance vectors

#### 3.5 Package Configuration (30 min)

**File**: `packages/verifier/package.json`

**Add**:
```json
{
  "exports": {
    "./browser": {
      "types": "./dist/browser.d.ts",
      "default": "./dist/browser.js"
    }
  }
}
```

**Deliverables**:
- [ ] `bundle.browser.ts`
- [ ] `signatures.browser.ts`
- [ ] `ledger.browser.ts`
- [ ] Complete `browser.ts`
- [ ] Package exports configured
- [ ] All functions tested

---

### Phase 4: UI Integration (1-2 days)

**Objective**: Replace verifier-shim with canonical verifier.

#### 4.1 Complete Type Conversion (4 hours)

**File**: `apps/ui/src/lib/verifier-canonical.ts`

**Functions to Complete**:

1. **`convertBundle()`**:
   ```typescript
   function convertBundle(uiBundle: ResponseBundle): Bundle {
     // Strip UI-specific fields (session_id, created_at)
     // Ensure bundle_version present
     // Return as Bundle (API response should already match)
     return {
       ...uiBundle,
       bundle_version: uiBundle.bundle_version || "rb.v1",
       // Remove session_id, created_at if present
     } as Bundle;
   }
   ```

2. **`convertReceipt()`**:
   ```typescript
   function convertReceipt(uiReceipt: CommitReceipt): Receipt {
     // Validate required fields
     if (!uiReceipt.commitment_record) {
       throw new Error("Receipt missing commitment_record");
     }
     if (!uiReceipt.inclusion_proof || Array.isArray(uiReceipt.inclusion_proof)) {
       throw new Error("Receipt inclusion_proof must be InclusionProof object");
     }
     if (!uiReceipt.sth) {
       throw new Error("Receipt missing sth");
     }
     
     // API response should already match verifier types
     return {
       receipt_version: uiReceipt.receipt_version || "receipt.v1",
       bundle_hash: uiReceipt.bundle_hash || uiReceipt.commitment_record.bundle_hash,
       commit_id: uiReceipt.commit_id,
       commitment_record: uiReceipt.commitment_record as CommitmentRecord,
       inclusion_proof: uiReceipt.inclusion_proof as InclusionProof,
       merkle_root: uiReceipt.merkle_root || uiReceipt.commitment_record.merkle_root,
       sth: uiReceipt.sth as SignedTreeHead
     };
   }
   ```

3. **`convertResult()`**:
   ```typescript
   function convertResult(
     verifierResult: VerificationResult,
     bundle: ResponseBundle,
     receipt: CommitReceipt
   ): FullVerificationResult {
     // Map verifier result to UI format
     // Extract detailed check information
     // Format for UI display
   }
   ```

4. **Fix `verifyReceipt()`**:
   ```typescript
   export async function verifyReceipt(
     bundle: ResponseBundle,
     receipt: CommitReceipt
   ): Promise<FullVerificationResult> {
     // Convert types
     const verifierBundle = convertBundle(bundle);
     const verifierReceipt = convertReceipt(receipt);
     
     // Call browser verifier
     const verifierResult = await verifyReceiptBrowser(verifierBundle, verifierReceipt);
     
     // Convert result
     return convertResult(verifierResult, bundle, receipt);
   }
   ```

#### 4.2 Update UI Components (1 hour)

**File**: `apps/ui/src/components/VerificationDrawer.tsx`

**Change**: Update import (line 28-32)

#### 4.3 Production Safety (1 hour)

**Add**: Build-time and runtime checks

**Deliverables**:
- [ ] Complete type conversion functions
- [ ] Update UI component imports
- [ ] Add production safety checks
- [ ] Test in browser

---

### Phase 5: Parity Testing (2-3 days)

**Objective**: Prove browser verifier produces identical results.

#### 5.1 Conformance Vector Tests (1 day)

**File**: `apps/ui/test/verifier-parity.spec.ts` (NEW)

**Test All Vectors**:
- 0001: Minimal bundle + receipt
- 0002: Redacted bundle + receipt
- 0003: Odd ledger7
- 0004-0005: Revision chain

**Test Pattern**:
```typescript
it(`Vector ${id}: Browser matches CLI`, async () => {
  const cliResult = verifyReceipt(bundle, receipt);
  const browserResult = await verifyReceiptBrowser(bundle, receipt);
  
  expect(browserResult.ok).toBe(cliResult.ok);
  expect(browserResult.errors.length).toBe(cliResult.errors.length);
});
```

#### 5.2 Algorithm-Level Tests (1 day)

**File**: `packages/canonical/test/parity.browser.spec.ts` (NEW)

**Test Each Function**:
- SHA-256 parity
- JCS parity
- Merkle operations parity

#### 5.3 CI Integration (2 hours)

**File**: `.github/workflows/ci.yml`

**Add**: Run parity tests in browser environment

**Deliverables**:
- [ ] Conformance vector tests
- [ ] Algorithm parity tests
- [ ] CI integration
- [ ] All tests pass

---

### Phase 6: Cleanup (1 day)

**Objective**: Remove deprecated code, update documentation.

#### Tasks

1. **Deprecate verifier-shim** (30 min)
   - Add deprecation notice
   - Verify no imports remain

2. **Remove verifier-shim** (after testing) (15 min)
   - Delete file
   - Update any references

3. **Update Documentation** (2 hours)
   - Update `apps/ui/README.md`
   - Update `packages/verifier/README.md`
   - Update `docs/DEV.md`

**Deliverables**:
- [ ] verifier-shim deprecated/removed
- [ ] Documentation updated
- [ ] Migration complete

---

## Critical Path

```
Day 1-2: Phase 1 (Foundation Fixes)
  ↓
Day 3-5: Phase 2 (Merkle Operations)
  ↓
Day 6-8: Phase 3 (Verifier Functions)
  ↓
Day 9-10: Phase 4 (UI Integration)
  ↓
Day 11-13: Phase 5 (Testing)
  ↓
Day 14: Phase 6 (Cleanup)
```

**Total Estimated Time**: 14 days (2-3 weeks)

---

## Success Metrics

### Must Pass

1. ✅ All conformance vectors: Browser result = CLI result
2. ✅ Production builds: Cannot silently downgrade
3. ✅ Type safety: All conversions validated

### Should Meet

4. ⚠️ Performance: < 5 seconds verification
5. ⚠️ Bundle size: < 100KB increase

---

## Risk Mitigation

| Risk                   | Probability | Impact | Mitigation                          |
| ---------------------- | ----------- | ------ | ----------------------------------- |
| Algorithm divergence   | Medium      | High   | Comprehensive parity tests          |
| Type conversion errors | Low         | High   | Runtime validation, clear errors    |
| Performance issues     | Low         | Medium | Benchmark early, optimize if needed |
| Bundle size            | Low         | Low    | Measure, optimize if needed         |

---

## Next Immediate Actions

1. **Fix `jcs.ts`** - ES module import (30 min)
2. **Fix `verifier-canonical.ts`** - Browser import (30 min)
3. **Create `leafHashBrowser()`** - First Merkle function (2 hours)
4. **Test parity** - Verify output matches Node.js (1 hour)

**Total**: ~4 hours to get first working function and verify approach.

---

## Decision Log

### Buffer Strategy
- **Decision**: Use `buffer` polyfill (Option A)
- **Rationale**: Faster implementation, proven approach
- **Future**: Can optimize to Uint8Array abstraction later

### Fallback Strategy
- **Decision**: Fail-fast (no dev fallback)
- **Rationale**: Production safety, simpler implementation

### Error Messages
- **Decision**: Equivalent (not identical)
- **Rationale**: Same information acceptable, less strict testing

### API Response Structure
- **Finding**: ✅ API includes `commitment_record`
- **Impact**: Type conversion is straightforward

---

## Open Questions

1. **Performance Target**: What's acceptable verification time?
2. **Bundle Size Target**: What's acceptable increase?
3. **Web Workers**: Implement now or defer?

---

## Conclusion

This roadmap provides a clear, phased approach to eliminating split-brain verification. The critical path is well-defined, and each phase has specific deliverables and success criteria.

**Recommendation**: Begin with Phase 1 fixes, then proceed sequentially through phases. The foundation (Phase 1-2) is critical and must be solid before proceeding.
