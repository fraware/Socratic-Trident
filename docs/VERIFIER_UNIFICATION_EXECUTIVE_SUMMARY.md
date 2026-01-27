# Verifier Unification - Executive Summary

## Mission

**Eliminate split-brain verification by ensuring the UI uses the exact same verification algorithm as the CLI, producing identical results for all inputs.**

---

## Problem Statement

### Current State

**Two Separate Implementations**:
1. **CLI**: `@trident/verifier` (Node.js, synchronous, Buffer, node:crypto)
2. **UI**: `verifier-shim.ts` (Browser, async, Uint8Array, Web Crypto API)

**Risk**: Algorithmic divergence - two implementations can produce different results for the same input.

**Impact**: 
- No guarantee of verification parity
- Maintenance burden (two codebases)
- Potential security issues if implementations diverge

---

## Solution

**Single Algorithm, Two Runtimes**:
- **CLI**: `@trident/verifier` (Node.js entry point) - unchanged
- **UI**: `@trident/verifier/browser` (Browser entry point) - new

**Principle**: Same verification logic, different runtime APIs.

---

## Implementation Overview

### Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    Canonical Verifier                    │
│              (Same Algorithm, Two Runtimes)             │
├──────────────────────────┬──────────────────────────────┤
│   Node.js Entry Point    │   Browser Entry Point        │
│   @trident/verifier      │   @trident/verifier/browser  │
│                          │                              │
│   • Synchronous API      │   • Async API                │
│   • Buffer               │   • Uint8Array + polyfill   │
│   • node:crypto          │   • Web Crypto API           │
│   • File I/O (CLI)       │   • Direct data              │
└──────────────────────────┴──────────────────────────────┘
         │                              │
         └──────────┬───────────────────┘
                    │
         ┌──────────▼──────────┐
         │  Same Algorithm     │
         │  Same Test Vectors  │
         │  Same Results       │
         └─────────────────────┘
```

### Key Components

1. **Browser Crypto Layer** (`packages/canonical/src/*.browser.ts`)
   - SHA-256 using Web Crypto API
   - Buffer utilities (Uint8Array abstraction)
   - Ed25519 (already compatible)
   - JCS (ES module import)

2. **Browser Verifier** (`packages/verifier/src/*.browser.ts`)
   - Async versions of all verifier functions
   - Same algorithm as Node.js version
   - Produces identical results

3. **UI Integration** (`apps/ui/src/lib/verifier-canonical.ts`)
   - Type conversion (UI types → Verifier types)
   - Calls browser verifier
   - Maps results to UI format

---

## Clear Objectives by Phase

### Phase 1: Foundation ✅ (80% Complete)

**Objective**: Complete browser-compatible crypto primitives.

**Tasks**:
- [x] Create `sha256.browser.ts` - ✅ Done
- [x] Create `buffer-utils.ts` - ✅ Done
- [x] Update `ed25519.ts` - ✅ Done
- [ ] Fix `jcs.ts` - ES module import (30 min)
- [ ] Fix `verifier-canonical.ts` - Browser import (30 min)

**Success Criteria**:
- All crypto functions work in browser
- Outputs match Node.js versions exactly

---

### Phase 2: Merkle Operations ❌ (Not Started)

**Objective**: Create async browser versions of all Merkle tree operations.

**File**: `packages/canonical/src/merkle.browser.ts` (NEW)

**Functions** (7 total):
1. `leafHashBrowser()` - Hash leaf path/value pair
2. `bundleNodeBrowser()` - Hash internal node
3. `bundleMerkleRootBrowser()` - Compute Merkle root (duplicate-last rule)
4. `bundleHashBrowser()` - Hash bundle from merkle root
5. `logLeafHashBrowser()` - Hash ledger leaf
6. `logNodeBrowser()` - Hash ledger node
7. `verifyLogProofBrowser()` - Verify inclusion proof

**Success Criteria**:
- Each function produces identical output to Node.js version
- All unit tests pass (parity verified)

**Estimated Time**: 2-3 days

---

### Phase 3: Verifier Functions ❌ (Not Started)

**Objective**: Create browser-compatible versions of all verifier functions.

**Files** (3 new):
1. `packages/verifier/src/bundle.browser.ts` - Bundle recomputation
2. `packages/verifier/src/signatures.browser.ts` - Signature verification
3. `packages/verifier/src/ledger.browser.ts` - Ledger verification

**Complete**: `packages/verifier/src/browser.ts` - Main entry point

**Success Criteria**:
- `verifyReceiptBrowser()` produces identical results to `verifyReceipt()`
- All conformance vectors pass
- Error messages equivalent

**Estimated Time**: 2-3 days

---

### Phase 4: UI Integration ⚠️ (Started, Needs Fixes)

**Objective**: Replace verifier-shim with canonical verifier.

**Tasks**:
1. Fix `verifier-canonical.ts`:
   - [ ] Use browser import (not Node.js)
   - [ ] Make async
   - [ ] Implement type conversion (API response already matches verifier types)
2. Update `VerificationDrawer.tsx`:
   - [ ] Change import to `verifier-canonical`
3. Add production safety:
   - [ ] Build-time checks
   - [ ] Runtime validation

**Success Criteria**:
- UI uses canonical verifier
- Type conversions validated
- Production builds fail if verifier unavailable

**Estimated Time**: 1-2 days

---

### Phase 5: Parity Testing ❌ (Not Started)

**Objective**: Prove browser verifier produces identical results to CLI.

**Test Files**:
1. `apps/ui/test/verifier-parity.spec.ts` - Conformance vectors
2. `packages/canonical/test/parity.browser.spec.ts` - Algorithm tests

**Test Cases**:
- All conformance vectors (0001, 0002, 0003, 0004-0005)
- Negative tests (mutated bundles)
- Error message comparison

**Success Criteria**:
- All conformance vectors: Browser result = CLI result
- Same `ok` value (true/false)
- Same number of errors
- Equivalent error information

**Estimated Time**: 2-3 days

---

### Phase 6: Cleanup ❌ (Not Started)

**Objective**: Remove deprecated code, update documentation.

**Tasks**:
1. Mark `verifier-shim.ts` as deprecated
2. Remove `verifier-shim.ts` (after migration verified)
3. Update all documentation

**Success Criteria**:
- No references to verifier-shim
- Documentation complete
- Migration verified

**Estimated Time**: 1 day

---

## Critical Success Factors

### Must Have (Blocking)

1. ✅ **Parity**: All conformance vectors produce identical results
   - Same `ok` value
   - Same `errors` array (or equivalent)

2. ✅ **Production Safety**: Cannot silently downgrade verification
   - Build fails if verifier unavailable
   - Runtime fails fast if verification fails
   - No silent fallbacks

3. ✅ **Type Safety**: All conversions validated
   - Runtime validation
   - Clear error messages
   - Handles edge cases

### Should Have (Important)

4. ⚠️ **Performance**: < 5 seconds for typical bundle
5. ⚠️ **Bundle Size**: < 100KB gzipped increase
6. ⚠️ **Error Messages**: Equivalent information

---

## Key Findings

### ✅ Resolved

1. **API Response Structure**: ✅ API includes `commitment_record`
   - API returns full `Receipt` type (verifier-compatible)
   - UI types are loose but actual response matches verifier
   - Type conversion is straightforward

2. **Buffer Strategy**: ✅ Use polyfill
   - `buffer` npm package (already added)
   - Vite polyfills globally
   - Minimal code changes

3. **Ed25519**: ✅ Already browser-compatible
   - Uses `tweetnacl` (works in both environments)
   - Base64url conversion updated for browser

### ⚠️ Needs Attention

1. **JCS Import**: Still uses `require()`, needs ES module
2. **Type Conversion**: Currently just type casts, needs validation
3. **Browser Functions**: All missing (merkle, bundle, signatures, ledger)

---

## Implementation Timeline

### Week 1: Foundation + Merkle (Days 1-5)
- Day 1-2: Phase 1 fixes
- Day 3-5: Phase 2 (Merkle operations)

### Week 2: Verifier Core + Integration (Days 6-10)
- Day 6-8: Phase 3 (Verifier functions)
- Day 9-10: Phase 4 (UI integration)

### Week 3: Testing + Cleanup (Days 11-14)
- Day 11-13: Phase 5 (Parity testing)
- Day 14: Phase 6 (Cleanup)

**Total**: 14 days (2-3 weeks)

---

## Risk Matrix

| Risk                      | Probability | Impact | Mitigation                   | Status                    |
| ------------------------- | ----------- | ------ | ---------------------------- | ------------------------- |
| Algorithm divergence      | Medium      | High   | Comprehensive parity tests   | ⚠️ Mitigated by testing    |
| Type conversion errors    | Low         | High   | Runtime validation           | ⚠️ Mitigated by validation |
| Performance issues        | Low         | Medium | Benchmark early              | 🟢 Low risk                |
| Bundle size               | Low         | Low    | Measure, optimize            | 🟢 Low risk                |
| Missing commitment_record | Low         | High   | ✅ RESOLVED - API includes it | ✅ Resolved                |

---

## Decision Log

### Buffer Strategy
- **Decision**: Use `buffer` polyfill
- **Rationale**: Faster implementation, proven approach
- **Status**: ✅ Implemented

### Fallback Strategy
- **Decision**: Fail-fast (no dev fallback)
- **Rationale**: Production safety
- **Status**: ⚠️ To be implemented

### Error Messages
- **Decision**: Equivalent (not identical)
- **Rationale**: Same information acceptable
- **Status**: ⚠️ To be verified in testing

### API Response
- **Finding**: ✅ API includes `commitment_record`
- **Impact**: Type conversion straightforward
- **Status**: ✅ Resolved

---

## Next Steps

### Immediate (Today)

1. **Fix `jcs.ts`** - ES module import (30 min)
2. **Fix `verifier-canonical.ts`** - Browser import (30 min)
3. **Create `leafHashBrowser()`** - First Merkle function (2 hours)
4. **Test parity** - Verify approach works (1 hour)

**Total**: ~4 hours to validate approach

### This Week

5. Complete Phase 2 (Merkle operations)
6. Start Phase 3 (Verifier functions)

### Next Week

7. Complete Phase 3
8. Complete Phase 4 (UI integration)
9. Start Phase 5 (Testing)

---

## Acceptance Criteria Summary

### For a Conformance Vector

**Requirement**: UI verification result equals CLI result

**Test**:
```typescript
const cliResult = verifyReceipt(bundle, receipt);
const browserResult = await verifyReceiptBrowser(bundle, receipt);

// Must match:
expect(browserResult.ok).toBe(cliResult.ok);
expect(browserResult.errors.length).toBe(cliResult.errors.length);
// Error messages should be equivalent
```

### Production Build Safety

**Requirement**: Cannot silently downgrade verification

**Implementation**:
- Build-time check: Fail if verifier unavailable
- Runtime check: Fail fast if verification fails
- No silent fallbacks in production

**Test**:
- Production build fails if verifier import fails
- Runtime throws error if verification unavailable
- No fallback to verifier-shim

---

## Documentation Index

1. **`VERIFIER_AUDIT.md`** - Complete audit of current state
2. **`VERIFIER_UNIFICATION_PLAN.md`** - High-level plan
3. **`VERIFIER_UNIFICATION_REVIEW.md`** - Detailed technical review
4. **`VERIFIER_UNIFICATION_COMPLETE_REVIEW.md`** - Comprehensive analysis
5. **`VERIFIER_IMPLEMENTATION_ROADMAP.md`** - Actionable roadmap
6. **`VERIFIER_UNIFICATION_EXECUTIVE_SUMMARY.md`** - This document

---

## Conclusion

This plan provides a clear path to eliminating split-brain verification. The approach is sound, risks are identified, and the implementation is structured in manageable phases.

**Key Insight**: API response already matches verifier types, making type conversion straightforward. The main work is creating browser-compatible implementations of crypto and verifier functions.

**Recommendation**: Proceed with implementation, starting with Phase 1 fixes and Phase 2 (Merkle operations), as these are the foundation for everything else.
