# Verifier Unification - Complete Detailed Review

## Executive Summary

**Mission**: Eliminate split-brain verification by making the UI use the exact same verification algorithm as the CLI, ensuring identical results for all inputs.

**Current State**: Two separate implementations (CLI: Node.js, UI: browser shim) risk algorithmic divergence.

**Solution**: Create browser-compatible version of canonical verifier that uses same algorithm but browser APIs.

**Status**: Foundation started, core implementation needed.

---

## Part 1: Current State Analysis

### 1.1 CLI Verification (Canonical)

**Location**: `packages/verifier/src/index.ts`

**Implementation**:
- **Language**: TypeScript
- **Runtime**: Node.js
- **Crypto**: `node:crypto` (synchronous)
- **Binary Data**: `Buffer`
- **API**: Synchronous functions
- **File I/O**: `readFileSync` (for CLI only)

**Verification Function**: `verifyReceipt(bundle, receipt): VerificationResult`

**Steps** (9 total):
1. Recompute bundle commitment (leaves → merkle root → bundle hash)
2. Verify bundle hash matches receipt
3. Verify merkle root matches receipt
4. Verify commitment record bundle_hash matches
5. Verify commitment record merkle_root matches
6. Verify publisher signature (Ed25519)
7. Verify STH signature (Ed25519)
8. Verify ledger inclusion proof
9. Verify STH root consistency

**Dependencies**:
- `@trident/canonical` - Crypto primitives (uses Buffer, node:crypto)
- `@trident/spec` - Schema definitions

**Test Coverage**: ✅ Comprehensive conformance vector tests

---

### 1.2 UI Verification (Current - verifier-shim)

**Location**: `apps/ui/src/lib/verifier-shim.ts`

**Implementation**:
- **Language**: TypeScript
- **Runtime**: Browser
- **Crypto**: Web Crypto API (async)
- **Binary Data**: `Uint8Array`
- **API**: Async functions
- **File I/O**: None (data passed directly)

**Verification Function**: `verifyReceipt(bundle, receipt): Promise<FullVerificationResult>`

**Steps** (similar but separate implementation):
1. Recompute bundle hash (different algorithm?)
2. Verify bundle hash matches
3. Verify publisher signature (when enabled)
4. Verify STH signature (when enabled)
5. Verify Merkle inclusion proof (when enabled)
6. Structural integrity checks

**Issues**:
- ⚠️ Separate implementation (risk of divergence)
- ⚠️ Different result format (`FullVerificationResult` vs `VerificationResult`)
- ⚠️ Conditional verification (`ENABLE_FULL_VERIFIER` flag)
- ⚠️ Mock/simulated verification in some cases

**Usage**: `apps/ui/src/components/VerificationDrawer.tsx`

---

### 1.3 Type System Analysis

#### UI Types (`apps/ui/src/lib/types.ts`)

**ResponseBundle**:
```typescript
{
  session_id: string;           // UI-specific
  created_at?: string;          // UI-specific
  commitment?: BundleCommitment;
  debate?: { debate_output?: DebateOutput; ... };
  evidence_context?: EvidenceContext;
  display?: BundleDisplay;
  positions?: Position[];       // Legacy
  synthesis?: Synthesis;         // Legacy
  [key: string]: unknown;
}
```

**CommitReceipt**:
```typescript
{
  commit_id: string;
  leaf_hash?: string;
  bundle_hash?: string;
  merkle_root?: string;
  sth?: SignedTreeHead;         // Optional, different structure
  inclusion_proof?: InclusionProof | string[];  // Optional, can be array
  signature?: string;
  timestamp?: string;
  [key: string]: unknown;
}
```

#### Verifier Types (`packages/verifier/src/types.ts`)

**Bundle**:
```typescript
{
  bundle_id?: string;
  bundle_version: string;       // Required
  commitment?: { bundle_hash, merkle_root, ... };
  query?: unknown;
  inquiry?: { questions?, answers? };
  debate?: { debate_config?, debate_output? };
  evidence_context?: { pack? };
  display?: { what_user_saw? };
  revision?: unknown;
  privacy?: { redaction_manifest? };
  [key: string]: unknown;
}
```

**Receipt**:
```typescript
{
  receipt_version: string;      // Required
  bundle_hash: string;          // Required
  commit_id: string;            // Required
  commitment_record: CommitmentRecord;  // Required, specific structure
  inclusion_proof: InclusionProof;       // Required, specific structure
  merkle_root: string;          // Required
  sth: SignedTreeHead;          // Required, specific structure
  verifier_hints?: { ... };
}
```

#### Type Compatibility Matrix

| Field | UI Type | Verifier Type | Compatibility | Conversion Needed |
|-------|---------|---------------|---------------|-------------------|
| **Bundle** |
| `session_id` | `string` | ❌ Not present | UI-specific | Strip or ignore |
| `created_at` | `string?` | ❌ Not present | UI-specific | Strip or ignore |
| `bundle_version` | ❌ Not present | `string` (required) | Missing in UI | Must add |
| `bundle_id` | ❌ Not present | `string?` | Optional | Can add |
| `commitment.bundle_hash` | `string?` | `string` | Compatible | Ensure present |
| `commitment.merkle_root` | `string?` | `string` | Compatible | Ensure present |
| **Receipt** |
| `commit_id` | `string` | `string` | ✅ Compatible | Direct |
| `receipt_version` | ❌ Not present | `string` (required) | Missing in UI | Must add |
| `bundle_hash` | `string?` | `string` (required) | Optional in UI | Must ensure |
| `merkle_root` | `string?` | `string` (required) | Optional in UI | Must ensure |
| `commitment_record` | ❌ Not present | `CommitmentRecord` (required) | Missing in UI | **CRITICAL** - Must construct |
| `inclusion_proof` | `InclusionProof \| string[]?` | `InclusionProof` (required) | Different structure | **CRITICAL** - Must convert |
| `sth` | `SignedTreeHead?` | `SignedTreeHead` (required) | Different structure | **CRITICAL** - Must convert |

**Critical Finding**: ✅ **RESOLVED** - API response DOES include `commitment_record`.

**Investigation Result**: 
- API returns `Receipt` type (from `@trident/verifier/src/types.js`) at line 518-532 in `apps/api/src/server.ts`
- Receipt includes: `commitment_record`, `inclusion_proof`, `sth` (all required fields)
- UI receives this directly via `DebateRunResponse` interface
- UI types (`CommitReceipt`) are loose/incomplete but actual API response matches verifier types

**Conclusion**: Type conversion should be straightforward - API response already matches verifier types. UI types are just loose TypeScript definitions. Minimal conversion needed (mostly type assertions with validation).

---

### 1.4 Node.js Dependency Inventory

#### Complete Buffer Usage Map

**Total Instances**: 76+ across codebase

**By File**:

1. **`packages/canonical/src/merkle.ts`** (20+ instances):
   - `leafHash()`: `Buffer.concat()`, `Buffer.from()` (2 instances)
   - `bundleNode()`: `Buffer.from()`, `Buffer.concat()` (2 instances)
   - `merkleRoot()`: `Buffer[]` arrays, no direct Buffer calls
   - `bundleMerkleRoot()`: Calls `merkleRoot()` with `Buffer[]`
   - `merkleProof()`: `Buffer[]` arrays
   - `verifyProof()`: `Buffer` parameters
   - `bundleHash()`: `Buffer.from()`, `Buffer.concat()` (2 instances)
   - `logLeafHash()`: `Buffer.from()`, `Buffer.concat()` (2 instances)
   - `logNode()`: `Buffer.from()`, `Buffer.concat()` (2 instances)
   - `ledgerMerkleRoot()`: `Buffer[]` arrays
   - `logMerkleProof()`: `Buffer[]` arrays
   - `verifyLogProof()`: `Buffer` parameters

2. **`packages/verifier/src/bundle.ts`** (5+ instances):
   - Return types: `Buffer[]`, `Buffer`
   - `formatHashString()`: `hash.toString("hex")` (Buffer method)

3. **`packages/verifier/src/signatures.ts`** (2 instances):
   - `verifyPublisherSignature()`: `Buffer.from(canonical, "utf8")`
   - `verifySTHSignature()`: `Buffer.from(canonical, "utf8")`

4. **`packages/verifier/src/ledger.ts`** (3 instances):
   - `verifyLedgerInclusionProof()`: `Buffer.from(expectedRootHash, "hex")`
   - `Buffer.from(hex, "hex")` in map (2 instances)

5. **`packages/verifier/src/disclosure.ts`** (2 instances):
   - `Buffer.from(expectedRootHex, "hex")`
   - `Buffer.from(hex, "hex")` in map

6. **`packages/canonical/src/ed25519.ts`** (2 instances):
   - `toBase64Url()`: `Buffer.from(bytes).toString("base64")`
   - `fromBase64Url()`: `Buffer.from(b64, "base64")`

#### node:crypto Usage

**Location**: `packages/canonical/src/sha256.ts`

**Function**: `sha256(bytes): Buffer`
- Uses: `createHash("sha256")`
- Synchronous API
- Returns: `Buffer`

**Used By**:
- `leafHash()` - Called for each committed leaf
- `bundleNode()` - Called for each internal node
- `bundleHash()` - Called once per bundle
- `logLeafHash()` - Called for ledger leaves
- `logNode()` - Called for ledger nodes

**Total Calls**: ~20+ per bundle verification

#### CommonJS require() Usage

**Location**: `packages/canonical/src/jcs.ts`

**Code**:
```typescript
const require = createRequire(import.meta.url);
const serialize = require("canonicalize");
```

**Issue**: CommonJS require in ES module
**Fix**: Convert to ES module import (works with bundler)

---

## Part 2: Implementation Strategy

### 2.1 Approach Selection

**Option 1: Browser-Compatible Verifier** ✅ **SELECTED**

**Rationale**:
- Maintains single source of truth (same algorithm)
- Clear separation: Node.js vs browser entry points
- Easier to test parity
- No server dependency

**Implementation**:
- Create `@trident/verifier/browser` entry point
- Async API (Web Crypto is async)
- Uses Web Crypto API + Buffer polyfill
- Same algorithm, different runtime

**Option 2: Unified with Environment Detection** ❌ Rejected

**Rationale**:
- More complex (environment detection everywhere)
- Harder to maintain
- Mixing sync/async APIs

**Option 3: Server-Side Endpoint** ❌ Rejected

**Rationale**:
- Requires network round-trip
- Server dependency
- Not suitable for offline verification

---

### 2.2 Buffer Strategy Decision

**Selected**: **Option A - Buffer Polyfill** (for v0)

**Rationale**:
- Minimal code changes
- Faster implementation
- Proven approach (used by many libraries)
- Can optimize later if needed

**Implementation**:
- Use `buffer` npm package (already added)
- Vite polyfills Buffer globally
- All existing Buffer code works unchanged

**Future Optimization**: Option B - Uint8Array abstraction (smaller bundle, more refactoring)

---

### 2.3 Async Refactoring Strategy

**Challenge**: Node.js version is synchronous, browser crypto is async.

**Solution**: Create parallel async versions

**Pattern**:
```typescript
// Node.js (existing)
export function sha256(bytes): Buffer { ... }

// Browser (new)
export async function sha256Browser(bytes): Promise<Uint8Array> { ... }
```

**All Functions Must Become Async**:
- `sha256()` → `sha256Browser()` (async)
- `leafHash()` → `leafHashBrowser()` (async)
- `bundleNode()` → `bundleNodeBrowser()` (async)
- `bundleMerkleRoot()` → `bundleMerkleRootBrowser()` (async)
- `bundleHash()` → `bundleHashBrowser()` (async)
- `logLeafHash()` → `logLeafHashBrowser()` (async)
- `logNode()` → `logNodeBrowser()` (async)
- `verifyLogProof()` → `verifyLogProofBrowser()` (async)
- `recomputeBundleCommitment()` → `recomputeBundleCommitmentBrowser()` (async)
- `verifyPublisherSignature()` → `verifyPublisherSignatureBrowser()` (async)
- `verifySTHSignature()` → `verifySTHSignatureBrowser()` (async)
- `verifyLedgerInclusionProof()` → `verifyLedgerInclusionProofBrowser()` (async)
- `verifyReceipt()` → `verifyReceiptBrowser()` (async)

---

## Part 3: Detailed Implementation Plan

### Phase 1: Browser Crypto Layer ✅ (80% Complete)

**Objective**: Create browser-compatible implementations of all crypto primitives.

#### 1.1 SHA-256 ✅ Complete

**File**: `packages/canonical/src/sha256.browser.ts`

**Status**: ✅ Created and complete

**Functions**:
- `sha256Browser(bytes): Promise<Uint8Array>` ✅
- `sha256HexBrowser(bytes): Promise<string>` ✅
- `formatHash(hex): string` ✅

**Testing Needed**: Parity tests with Node.js version

#### 1.2 Buffer Utilities ✅ Complete

**File**: `packages/canonical/src/buffer-utils.ts`

**Status**: ✅ Created and complete

**Functions**:
- `isNode(): boolean` ✅
- `uint8ArrayToHex(bytes): string` ✅
- `hexToUint8Array(hex): Uint8Array` ✅
- `concatUint8Arrays(arrays): Uint8Array` ✅
- `stringToUint8Array(str): Uint8Array` ✅
- `uint8ArrayToString(bytes): string` ✅
- `uint8ArrayToBase64(bytes): Promise<string>` ✅
- `base64ToUint8Array(b64): Promise<Uint8Array>` ✅

**Testing Needed**: Verify all functions work correctly

#### 1.3 Ed25519 ✅ Complete

**File**: `packages/canonical/src/ed25519.ts`

**Status**: ✅ Updated for browser compatibility

**Functions**: All work in both environments
- `ed25519Verify()` ✅ (uses tweetnacl, already compatible)
- `toBase64Url()` ✅ (browser-compatible)
- `fromBase64Url()` ✅ (browser-compatible)

#### 1.4 JCS Canonicalization ⚠️ Needs Fix

**File**: `packages/canonical/src/jcs.ts`

**Current**:
```typescript
const require = createRequire(import.meta.url);
const serialize = require("canonicalize");
```

**Required Fix**:
```typescript
import canonicalize from "canonicalize";

export function jcs(value: unknown): string {
  const normalized = normalizeStrings(value);
  const out = canonicalize(normalized);
  if (typeof out !== "string") {
    throw new Error("JCS canonicalization failed");
  }
  return out;
}
```

**Action**: Convert to ES module import

**Testing**: Verify output matches current implementation

---

### Phase 2: Browser Merkle Operations ❌ (Not Started)

**Objective**: Create async browser versions of all Merkle tree operations.

**File**: `packages/canonical/src/merkle.browser.ts` (NEW)

#### 2.1 Required Functions

**Function 1**: `leafHashBrowser(path, value): Promise<Uint8Array>`

**Algorithm** (must match Node.js exactly):
```
1. canonicalValue = jcs(value)
2. prefix = "leaf:" + path + "\0"
3. input = concat(stringToUint8Array(prefix), stringToUint8Array(canonicalValue))
4. return await sha256Browser(input)
```

**Test**: Same input → Same output as `leafHash()`

**Function 2**: `bundleNodeBrowser(left, right): Promise<Uint8Array>`

**Algorithm**:
```
1. prefix = "node:"
2. input = concat(stringToUint8Array(prefix), left, right)
3. return await sha256Browser(input)
```

**Function 3**: `bundleMerkleRootBrowser(leaves): Promise<Uint8Array>`

**Algorithm** (critical - must match exactly):
```
1. If leaves.length === 0: throw error
2. If leaves.length === 1: return leaves[0]
3. currentLevel = leaves
4. While currentLevel.length > 1:
   a. nextLevel = []
   b. For each pair (left, right):
      - If pair exists: nextLevel.push(await bundleNodeBrowser(left, right))
      - If odd (last node alone): nextLevel.push(await bundleNodeBrowser(left, left))
   c. currentLevel = nextLevel
5. Return currentLevel[0]
```

**Critical**: Duplicate-last rule must be applied at every level, exactly as Node.js version.

**Function 4**: `bundleHashBrowser(merkleRoot): Promise<Uint8Array>`

**Algorithm**:
```
1. prefix = "bundle:rb.v1\0"
2. input = concat(stringToUint8Array(prefix), merkleRoot)
3. return await sha256Browser(input)
```

**Function 5**: `logLeafHashBrowser(commitmentRecord): Promise<Uint8Array>`

**Algorithm**:
```
1. canonical = jcs(commitmentRecord)
2. prefix = "logleaf:"
3. input = concat(stringToUint8Array(prefix), stringToUint8Array(canonical))
4. return await sha256Browser(input)
```

**Function 6**: `logNodeBrowser(left, right): Promise<Uint8Array>`

**Algorithm**:
```
1. prefix = "lognode:"
2. input = concat(stringToUint8Array(prefix), left, right)
3. return await sha256Browser(input)
```

**Function 7**: `verifyLogProofBrowser(leafHash, rootHash, auditPath, leafIndex, treeSize): Promise<boolean>`

**Algorithm** (must match Node.js exactly):
```
1. current = leafHash
2. currentIndex = leafIndex
3. For each node in auditPath:
   a. parentIndex = floor(currentIndex / 2)
   b. isLeft = (currentIndex % 2) === 0
   c. If isLeft:
      - current = await logNodeBrowser(current, node)
   d. Else:
      - current = await logNodeBrowser(node, current)
   e. currentIndex = parentIndex
4. Return current === rootHash
```

**Deliverables**:
- [ ] `packages/canonical/src/merkle.browser.ts` with all 7 functions
- [ ] Unit tests: Compare each function output with Node.js version
- [ ] Algorithm documentation

---

### Phase 3: Browser Verifier Functions ❌ (Not Started)

**Objective**: Create browser-compatible versions of all verifier functions.

#### 3.1 Bundle Recomputation

**File**: `packages/verifier/src/bundle.browser.ts` (NEW)

**Function**: `recomputeBundleCommitmentBrowser(bundle): Promise<{...}>`

**Algorithm** (must match Node.js exactly):
```typescript
async function recomputeBundleCommitmentBrowser(bundle: Bundle): Promise<{
  leafHashes: Uint8Array[];
  merkleRoot: Uint8Array;
  bundleHash: Uint8Array;
  leafHashesByPath: Record<string, Uint8Array>;
}> {
  const leafHashesInOrder: Uint8Array[] = [];
  const leafHashesByPath: Record<string, Uint8Array> = {};
  
  // Extract in EXACT order (COMMITTED_LEAF_PATHS_ORDERED)
  for (const path of COMMITTED_LEAF_PATHS_ORDERED) {
    const value = getValueByPath(bundle, path);
    const hash = await leafHashBrowser(path, value);
    leafHashesInOrder.push(hash);
    leafHashesByPath[path] = hash;
  }
  
  // Compute merkle root (same algorithm as Node.js)
  const merkleRoot = await bundleMerkleRootBrowser(leafHashesInOrder);
  
  // Compute bundle hash
  const bundleHash = await bundleHashBrowser(merkleRoot);
  
  return {
    leafHashes: leafHashesInOrder,
    merkleRoot,
    bundleHash,
    leafHashesByPath
  };
}
```

**Helper**: `formatHashStringBrowser(hash: Uint8Array): string`
```typescript
function formatHashStringBrowser(hash: Uint8Array): string {
  const hex = uint8ArrayToHex(hash);
  return formatHash(hex); // "sha256:hex"
}
```

#### 3.2 Signature Verification

**File**: `packages/verifier/src/signatures.browser.ts` (NEW)

**Function**: `verifyPublisherSignatureBrowser(commitmentRecord): Promise<boolean>`

**Algorithm** (must match Node.js exactly):
```typescript
async function verifyPublisherSignatureBrowser(
  commitmentRecord: CommitmentRecord
): Promise<boolean> {
  // 1. Extract pubkey and signature
  const pubkey = commitmentRecord.publisher.pubkey_ed25519;
  const signature = commitmentRecord.publisher.sig_ed25519;
  
  // 2. Construct signing record (signature = null)
  const signingRecord = {
    bundle_hash: commitmentRecord.bundle_hash,
    commit_id: commitmentRecord.commit_id,
    commit_version: commitmentRecord.commit_version,
    dataset_tag: commitmentRecord.dataset_tag,
    merkle_root: commitmentRecord.merkle_root,
    prev_bundle_hash: commitmentRecord.prev_bundle_hash,
    publisher: {
      pubkey_ed25519: commitmentRecord.publisher.pubkey_ed25519,
      publisher_id: commitmentRecord.publisher.publisher_id,
      sig_ed25519: null
    },
    submitted_at: commitmentRecord.submitted_at,
    visibility: commitmentRecord.visibility
  };
  
  // 3. JCS canonicalize
  const canonical = jcs(signingRecord);
  
  // 4. Convert to bytes
  const message = stringToUint8Array(canonical);
  
  // 5. Verify Ed25519
  return ed25519Verify(message, signature, pubkey);
}
```

**Function**: `verifySTHSignatureBrowser(sth): Promise<boolean>`

**Algorithm** (similar pattern):
```typescript
async function verifySTHSignatureBrowser(sth: SignedTreeHead): Promise<boolean> {
  const pubkey = sth.pubkey_ed25519;
  const signature = sth.signature;
  
  const sthForSigning = {
    pubkey_ed25519: sth.pubkey_ed25519,
    root_hash: sth.root_hash,
    signature: null,
    sth_version: sth.sth_version,
    timestamp: sth.timestamp,
    tree_size: sth.tree_size
  };
  
  const canonical = jcs(sthForSigning);
  const message = stringToUint8Array(canonical);
  
  return ed25519Verify(message, signature, pubkey);
}
```

#### 3.3 Ledger Verification

**File**: `packages/verifier/src/ledger.browser.ts` (NEW)

**Function**: `verifyLedgerInclusionProofBrowser(...): Promise<boolean>`

**Algorithm** (must match Node.js exactly):
```typescript
async function verifyLedgerInclusionProofBrowser(
  commitmentRecord: CommitmentRecord,
  inclusionProof: InclusionProof,
  sth: SignedTreeHead
): Promise<boolean> {
  // 1. Compute log leaf hash
  const logLeaf = await logLeafHashBrowser(commitmentRecord);
  const logLeafHex = uint8ArrayToHex(logLeaf);
  
  // 2. Compare with proof leaf_hash
  const expectedLeafHash = inclusionProof.leaf_hash.replace(/^sha256:/, "");
  if (logLeafHex !== expectedLeafHash) {
    return false;
  }
  
  // 3. Extract root hash from STH
  const expectedRootHash = sth.root_hash.replace(/^sha256:/, "");
  const rootHash = hexToUint8Array(expectedRootHash);
  
  // 4. Convert audit path
  const auditPath = inclusionProof.audit_path.map((hash) => {
    const hex = hash.replace(/^sha256:/, "");
    return hexToUint8Array(hex);
  });
  
  // 5. Verify proof
  return await verifyLogProofBrowser(
    logLeaf,
    rootHash,
    auditPath,
    inclusionProof.leaf_index,
    inclusionProof.tree_size
  );
}
```

**Function**: `verifySTHRootConsistencyBrowser(...): Promise<boolean>`

**Algorithm**: Same as Node.js (currently returns `true`)

#### 3.4 Main Browser Entry Point

**File**: `packages/verifier/src/browser.ts` (✅ Started, needs completion)

**Current Status**: Skeleton exists, references non-existent functions

**Required Completion**:
1. Import all browser functions (once created)
2. Implement `verifyReceiptBrowser()` with exact same steps as Node.js
3. Ensure error messages match

**Function**: `verifyReceiptBrowser(bundle, receipt): Promise<VerificationResult>`

**Implementation** (must match Node.js `verifyReceipt()` exactly):
```typescript
export async function verifyReceiptBrowser(
  bundle: Bundle,
  receipt: Receipt
): Promise<VerificationResult> {
  const errors: string[] = [];
  
  // Step 1: Recompute bundle commitment
  let computedCommitment;
  try {
    computedCommitment = await recomputeBundleCommitmentBrowser(bundle);
  } catch (error) {
    errors.push(`Bundle recomputation failed: ${error.message}`);
    return { ok: false, errors };
  }
  
  // Step 2: Verify bundle hash
  const computedBundleHash = formatHashStringBrowser(computedCommitment.bundleHash);
  if (computedBundleHash !== receipt.bundle_hash) {
    errors.push(`Bundle hash mismatch: computed ${computedBundleHash}, receipt has ${receipt.bundle_hash}`);
  }
  
  // Step 3: Verify merkle root
  const computedMerkleRoot = formatHashStringBrowser(computedCommitment.merkleRoot);
  if (computedMerkleRoot !== receipt.merkle_root) {
    errors.push(`Merkle root mismatch: computed ${computedMerkleRoot}, receipt has ${receipt.merkle_root}`);
  }
  
  // Step 4: Verify commitment record bundle_hash
  if (receipt.commitment_record.bundle_hash !== computedBundleHash) {
    errors.push(`Commitment record bundle_hash mismatch: expected ${computedBundleHash}, got ${receipt.commitment_record.bundle_hash}`);
  }
  
  // Step 5: Verify commitment record merkle_root
  const commitmentMerkleRoot = receipt.commitment_record.merkle_root.replace(/^sha256:/, "");
  const computedMerkleRootHex = uint8ArrayToHex(computedCommitment.merkleRoot);
  if (commitmentMerkleRoot !== computedMerkleRootHex) {
    errors.push(`Commitment record merkle_root mismatch: expected ${computedMerkleRootHex}, got ${commitmentMerkleRoot}`);
  }
  
  // Step 6: Verify publisher signature
  if (!(await verifyPublisherSignatureBrowser(receipt.commitment_record))) {
    errors.push("Publisher signature verification failed");
  }
  
  // Step 7: Verify STH signature
  if (!(await verifySTHSignatureBrowser(receipt.sth))) {
    errors.push("STH signature verification failed");
  }
  
  // Step 8: Verify ledger inclusion proof
  if (!(await verifyLedgerInclusionProofBrowser(
    receipt.commitment_record,
    receipt.inclusion_proof,
    receipt.sth
  ))) {
    errors.push("Ledger inclusion proof verification failed");
  }
  
  // Step 9: Verify STH root consistency
  if (!(await verifySTHRootConsistencyBrowser(receipt.inclusion_proof, receipt.sth))) {
    errors.push("STH root consistency check failed");
  }
  
  return {
    ok: errors.length === 0,
    errors
  };
}
```

**Deliverables**:
- [ ] `packages/verifier/src/bundle.browser.ts`
- [ ] `packages/verifier/src/signatures.browser.ts`
- [ ] `packages/verifier/src/ledger.browser.ts`
- [ ] Complete `packages/verifier/src/browser.ts`
- [ ] Update `packages/verifier/package.json` exports

---

### Phase 4: UI Integration ⚠️ (Needs Critical Fixes)

**Objective**: Replace verifier-shim with canonical verifier.

#### 4.1 Critical Fix: verifier-canonical.ts

**File**: `apps/ui/src/lib/verifier-canonical.ts`

**Current Issues**:

1. **❌ Wrong Import**:
   ```typescript
   // CURRENT (WRONG):
   import { verifyReceipt as verifyReceiptNode } from "@trident/verifier";
   
   // REQUIRED (CORRECT):
   import { verifyReceiptBrowser } from "@trident/verifier/browser";
   ```

2. **❌ Not Async**:
   ```typescript
   // CURRENT (WRONG):
   const verifierResult = verifyReceiptNode(verifierBundle, verifierReceipt);
   
   // REQUIRED (CORRECT):
   const verifierResult = await verifyReceiptBrowser(verifierBundle, verifierReceipt);
   ```

3. **❌ Type Conversion Incomplete**:
   ```typescript
   // CURRENT (WRONG):
   function convertBundle(uiBundle: ResponseBundle): Bundle {
     return uiBundle as unknown as Bundle; // Just a cast!
   }
   
   // REQUIRED (CORRECT):
   function convertBundle(uiBundle: ResponseBundle): Bundle {
     // Actual field mapping needed
     // Handle session_id, created_at (UI-specific)
     // Ensure bundle_version present
     // Map commitment structure
   }
   ```

4. **❌ Receipt Conversion Missing Critical Fields**:
   ```typescript
   // CURRENT (WRONG):
   function convertReceipt(uiReceipt: CommitReceipt): Receipt {
     return uiReceipt as unknown as Receipt; // Just a cast!
   }
   
   // REQUIRED (CORRECT):
   function convertReceipt(uiReceipt: CommitReceipt): Receipt {
     // CRITICAL: UI receipt doesn't have commitment_record
     // Must construct from available fields or fetch from API
     // Must convert inclusion_proof structure
     // Must ensure all required fields present
   }
   ```

#### 4.2 Type Conversion Implementation

**Investigation Needed**: Check API response structure

**Question**: Does the API response include `commitment_record` in the receipt?

**If YES**: Use directly
**If NO**: Must construct from available fields

**Function**: `convertReceipt(uiReceipt: CommitReceipt): Receipt`

**Required Mapping** (Simplified - API response already matches):
```typescript
function convertReceipt(uiReceipt: CommitReceipt): Receipt {
  // API response already includes all required fields
  // UI types are just loose - validate and assert
  
  if (!uiReceipt.commitment_record) {
    throw new Error("Receipt missing commitment_record (required for verification)");
  }
  
  if (!uiReceipt.inclusion_proof || Array.isArray(uiReceipt.inclusion_proof)) {
    throw new Error("Receipt inclusion_proof must be InclusionProof object, not array");
  }
  
  if (!uiReceipt.sth) {
    throw new Error("Receipt missing sth (required for verification)");
  }
  
  // Type assertion with validation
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

**Critical**: ✅ **RESOLVED** - API response includes `commitment_record`. Conversion is straightforward validation + type assertion.

#### 4.3 Update UI Components

**File**: `apps/ui/src/components/VerificationDrawer.tsx`

**Change Required**:
```typescript
// Line 28-32: Replace import
// OLD:
import {
  verifyReceipt,
  isVerifierAvailable,
} from "@/lib/verifier-shim";

// NEW:
import {
  verifyReceipt,
  isVerifierAvailable,
} from "@/lib/verifier-canonical";
```

**Verification**: Function signature is already async, should be compatible.

#### 4.4 Production Build Safety

**Requirement**: Fail fast if verifier unavailable in production.

**Implementation**:
```typescript
// In verifier-canonical.ts
export function isVerifierAvailable(): boolean {
  try {
    // Check if browser verifier can be imported
    // This will be checked at build time by Vite
    return true; // If import succeeds, available
  } catch {
    return false;
  }
}

// Build-time check (in vite.config.ts or build script)
// Fail build if verifier unavailable
```

**Deliverables**:
- [ ] Fix `verifier-canonical.ts`:
  - [ ] Use browser import
  - [ ] Make async
  - [ ] Implement proper type conversion
  - [ ] Handle missing fields
- [ ] Update `VerificationDrawer.tsx`
- [ ] Add production safety checks
- [ ] Test in browser

---

### Phase 5: Parity Testing ❌ (Not Started)

**Objective**: Prove browser verifier produces identical results.

#### 5.1 Test Structure

**File**: `apps/ui/test/verifier-parity.spec.ts` (NEW)

**Test Cases**:
1. All conformance vectors (0001, 0002, 0003, 0004-0005)
2. Negative tests (mutated bundles)
3. Error message comparison

**Test Pattern**:
```typescript
describe("Verifier Parity", () => {
  const vectors = loadConformanceVectors();
  
  for (const vector of vectors) {
    it(`Vector ${vector.id}: Browser matches CLI`, async () => {
      // Run CLI verifier
      const cliResult = verifyReceipt(vector.bundle, vector.receipt);
      
      // Run browser verifier
      const browserResult = await verifyReceiptBrowser(vector.bundle, vector.receipt);
      
      // Compare
      expect(browserResult.ok).toBe(cliResult.ok);
      expect(browserResult.errors.length).toBe(cliResult.errors.length);
      // Error messages should be equivalent
    });
  }
});
```

#### 5.2 Algorithm-Level Tests

**File**: `packages/canonical/test/parity.browser.spec.ts` (NEW)

**Test Each Function**:
- SHA-256: Same input → Same output
- JCS: Same object → Same canonical string
- Leaf hash: Same path/value → Same hash
- Merkle root: Same leaves → Same root
- Bundle hash: Same merkle root → Same bundle hash

**Deliverables**:
- [ ] Conformance vector tests
- [ ] Algorithm parity tests
- [ ] Error message tests
- [ ] CI integration

---

### Phase 6: Cleanup ❌ (Not Started)

**Objective**: Remove deprecated code.

**Deliverables**:
- [ ] Mark `verifier-shim.ts` as deprecated
- [ ] Remove after migration verified
- [ ] Update documentation
- [ ] Final review

---

## Part 4: Critical Path and Dependencies

### Dependency Graph

```
Phase 1 (Crypto Layer)
  ├─ sha256.browser.ts ✅
  ├─ buffer-utils.ts ✅
  ├─ ed25519.ts ✅
  └─ jcs.ts ⚠️ (needs ES module fix)
    ↓
Phase 2 (Merkle Operations)
  └─ merkle.browser.ts ❌
    ├─ Depends on: sha256.browser.ts ✅
    ├─ Depends on: buffer-utils.ts ✅
    └─ Depends on: jcs.ts ⚠️
    ↓
Phase 3 (Verifier Functions)
  ├─ bundle.browser.ts ❌
  │   └─ Depends on: merkle.browser.ts ❌
  ├─ signatures.browser.ts ❌
  │   └─ Depends on: jcs.ts ⚠️, ed25519.ts ✅
  ├─ ledger.browser.ts ❌
  │   └─ Depends on: merkle.browser.ts ❌
  └─ browser.ts ⚠️ (started)
      └─ Depends on: bundle, signatures, ledger ❌
    ↓
Phase 4 (UI Integration)
  └─ verifier-canonical.ts ⚠️
      └─ Depends on: browser.ts ❌
    ↓
Phase 5 (Testing)
  └─ parity tests ❌
      └─ Depends on: All phases complete
    ↓
Phase 6 (Cleanup)
  └─ Remove verifier-shim ❌
```

### Critical Path

**Must Complete in Order**:
1. Fix `jcs.ts` (ES module) - **BLOCKING**
2. Create `merkle.browser.ts` - **BLOCKING**
3. Create `bundle.browser.ts` - **BLOCKING**
4. Create `signatures.browser.ts` - **BLOCKING**
5. Create `ledger.browser.ts` - **BLOCKING**
6. Complete `browser.ts` - **BLOCKING**
7. Fix `verifier-canonical.ts` - **BLOCKING**
8. Update UI components
9. Add tests
10. Remove verifier-shim

---

## Part 5: Risk Assessment

### High Risk Items

1. **Type Conversion Complexity** 🔴
   - **Risk**: UI receipt structure incompatible with verifier
   - **Impact**: Verification may fail or produce wrong results
   - **Mitigation**: 
     - Investigate API response structure
     - Implement proper field mapping
     - Add runtime validation
     - Test with real API responses

2. **Algorithm Parity** 🔴
   - **Risk**: Browser implementation produces different results
   - **Impact**: Verification fails or gives wrong results
   - **Mitigation**:
     - Comprehensive parity tests
     - Code review (compare algorithms)
     - Use same test vectors
     - CI blocks if parity fails

3. **Missing commitment_record** 🔴
   - **Risk**: UI receipt doesn't include `commitment_record`
   - **Impact**: Cannot verify (missing required field)
   - **Mitigation**:
     - Check API response structure
     - Construct from available fields if needed
     - Or fetch from separate endpoint

### Medium Risk Items

4. **Performance** 🟡
   - **Risk**: Browser verification too slow
   - **Impact**: Poor user experience
   - **Mitigation**: Benchmark early, optimize if needed

5. **Bundle Size** 🟡
   - **Risk**: Large bundle size increase
   - **Impact**: Slower page loads
   - **Mitigation**: Measure, optimize if needed

### Low Risk Items

6. **Error Messages** 🟢
   - **Risk**: Different error messages
   - **Impact**: Minor (functionality same)
   - **Mitigation**: Equivalent messages acceptable

---

## Part 6: Success Criteria

### Must Have (Blocking)

1. ✅ **Parity**: All conformance vectors produce identical results
   - Same `ok` value (true/false)
   - Same number of errors
   - Equivalent error information

2. ✅ **Production Safety**: Cannot silently downgrade
   - Build fails if verifier unavailable
   - Runtime fails fast if verification fails
   - No silent fallbacks

3. ✅ **Type Safety**: All conversions validated
   - Runtime validation
   - Clear error messages
   - Handles missing fields gracefully

### Should Have (Important)

4. ⚠️ **Performance**: < 5 seconds for typical bundle
5. ⚠️ **Bundle Size**: < 100KB gzipped increase
6. ⚠️ **Error Messages**: Equivalent information

---

## Part 7: Implementation Checklist

### Immediate (Critical Path)

**Week 1: Foundation**
- [ ] Fix `jcs.ts` - ES module import
- [ ] Create `merkle.browser.ts` - All 7 functions
- [ ] Unit tests for Merkle parity
- [ ] Create `bundle.browser.ts`
- [ ] Create `signatures.browser.ts`
- [ ] Create `ledger.browser.ts`
- [ ] Complete `browser.ts`
- [ ] Update `package.json` exports

**Week 2: Integration**
- [x] Investigate API response structure (commitment_record) - ✅ RESOLVED: API includes it
- [ ] Fix `verifier-canonical.ts`:
  - [ ] Use browser import
  - [ ] Implement type conversion
  - [ ] Handle missing fields
- [ ] Update `VerificationDrawer.tsx`
- [ ] Add production safety checks

**Week 3: Testing**
- [ ] Create parity tests
- [ ] Run all conformance vectors
- [ ] Verify identical results
- [ ] Performance benchmarks
- [ ] CI integration

**Week 4: Cleanup**
- [ ] Remove verifier-shim
- [ ] Update documentation
- [ ] Final review
- [ ] PR submission

---

## Part 8: Open Questions

### Critical Questions

1. **Q**: Does API response include `commitment_record` in receipt?
   - **Answer**: ✅ **YES** - API returns full `Receipt` type with `commitment_record` (line 518-532 in `server.ts`)
   - **Impact**: Type conversion is straightforward - API response matches verifier types

2. **Q**: What is the exact structure of UI `CommitReceipt` from API?
   - **Answer**: ✅ **RESOLVED** - API returns verifier `Receipt` type. UI `CommitReceipt` is just a loose type definition.
   - **Impact**: Minimal conversion needed (type assertion with validation)

3. **Q**: Are there any UI-specific fields that need special handling?
   - **Answer**: UI `ResponseBundle` has `session_id`, `created_at` (not in verifier `Bundle`). These can be ignored/stripped during conversion.
   - **Impact**: Simple field filtering in `convertBundle()`

### Design Questions

4. **Q**: Buffer polyfill vs Uint8Array abstraction?
   - **Recommendation**: Start with polyfill, optimize later
   - **Impact**: Implementation speed vs bundle size

5. **Q**: Dev-only fallback needed?
   - **Recommendation**: No, fail-fast for production safety
   - **Impact**: Simpler implementation

6. **Q**: Error message format - identical or equivalent?
   - **Recommendation**: Equivalent (same information)
   - **Impact**: Testing requirements

---

## Part 9: Next Steps

### Immediate Actions

1. **Investigate API Response Structure**
   - Check what fields are actually in API response
   - Determine if `commitment_record` is present
   - Document exact structure

2. **Fix Critical Issues**
   - Fix `jcs.ts` ES module import
   - Fix `verifier-canonical.ts` import and async usage

3. **Begin Phase 2**
   - Create `merkle.browser.ts`
   - Start with `leafHashBrowser()` (simplest)
   - Test parity with Node.js version
   - Continue with remaining functions

### Decision Points

1. **Review this plan** - Confirm approach
2. **Answer open questions** - Especially API structure
3. **Prioritize phases** - Can some be parallelized?
4. **Assign ownership** - Who implements what?

---

## Conclusion

This plan provides a comprehensive roadmap for eliminating split-brain verification. The key challenges are:

1. **Type Compatibility**: UI and verifier types differ significantly
2. **Async Refactoring**: All crypto operations must become async
3. **Algorithm Parity**: Must ensure identical results

The plan is structured in phases with clear deliverables and success criteria. The critical path is well-defined, and risks are identified with mitigation strategies.

**Recommendation**: Proceed with implementation, starting with Phase 1 fixes and Phase 2 (Merkle operations), as these are the foundation for everything else.
