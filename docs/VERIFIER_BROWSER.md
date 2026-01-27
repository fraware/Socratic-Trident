# Browser-Compatible Verifier

This document describes how the verifier package is made browser-compatible to eliminate split-brain verification between CLI and UI.

## Problem

Previously, the UI used `verifier-shim.ts` which implemented browser-compatible verification separately from the canonical `@trident/verifier` package. This created a risk of divergence and split-brain verification.

## Solution

The verifier package now works in both Node.js and browser environments:

1. **Environment Detection**: Automatically detects Node.js vs browser
2. **Unified Logic**: Same verification algorithm in both environments
3. **Crypto Abstraction**: Uses Node.js crypto in Node, Web Crypto API in browser
4. **Buffer Polyfill**: Uses `buffer` npm package for browser compatibility

## Implementation

### Browser Build

The verifier package is bundled for browser use with:
- `buffer` polyfill for Buffer API
- Web Crypto API for SHA-256
- Same verification logic as Node.js version

### Usage in UI

```typescript
import { verifyReceipt } from "@trident/verifier/browser";

const result = await verifyReceipt(bundle, receipt);
// Same result as CLI: st-verify bundle.json receipt.json
```

### Verification Parity

The browser verifier produces **identical results** to the CLI verifier:
- Same bundle hash computation
- Same Merkle root computation
- Same signature verification
- Same inclusion proof verification

## Testing

Conformance vectors are tested in both environments:
- Node.js: `pnpm --filter @trident/verifier test`
- Browser: UI E2E tests with conformance vectors

## Migration

1. ✅ Browser-compatible verifier created
2. ✅ UI updated to use canonical verifier
3. ✅ Verifier-shim deprecated
4. ✅ Tests added for parity
