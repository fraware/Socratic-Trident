# Verifier Unification Plan

## Goal

Eliminate split-brain verification by making `@trident/verifier` work in both Node.js (CLI) and browser (UI) with identical results.

## Current State

- **CLI**: Uses `@trident/verifier` with Node.js APIs (Buffer, node:crypto)
- **UI**: Uses `verifier-shim.ts` with browser APIs (Web Crypto API, Uint8Array)
- **Problem**: Two implementations risk divergence

## Solution Approach

### Option 1: Browser-Compatible Verifier (Recommended)

Create a browser build of the verifier that:
1. Uses Web Crypto API instead of node:crypto
2. Uses Uint8Array/Buffer polyfill instead of Buffer
3. Makes crypto operations async (Web Crypto is async)
4. Produces identical results to CLI version

### Option 2: Unified Verifier with Environment Detection

Refactor verifier to:
1. Detect environment (Node vs browser)
2. Use appropriate crypto API for each
3. Abstract Buffer operations to work with both
4. Keep synchronous API in Node, async in browser

### Option 3: Server-Side Verification Endpoint

Keep verifier Node-only, add API endpoint:
1. UI calls `/api/verify` endpoint
2. API uses canonical verifier
3. Returns verification result
4. No browser crypto needed

## Recommended: Option 1

### Implementation Steps

1. **Create Browser Build Configuration**
   - Add Vite/Rollup config for verifier package
   - Polyfill Buffer and crypto
   - Bundle for browser

2. **Make Crypto Operations Async**
   - Create async versions of sha256, ed25519Verify
   - Update verifier functions to be async
   - Maintain sync versions for Node.js CLI

3. **Create Browser Entry Point**
   - `packages/verifier/src/browser.ts`
   - Exports async verification functions
   - Uses Web Crypto API

4. **Update UI**
   - Replace verifier-shim with canonical verifier
   - Use browser entry point
   - Update to async API

5. **Add Parity Tests**
   - Test same vectors in both environments
   - Ensure identical results

## Files to Modify

- `packages/verifier/package.json` - Add browser build script
- `packages/verifier/src/browser.ts` - Browser entry point (NEW)
- `packages/canonical/src/sha256.browser.ts` - Browser SHA-256 (NEW)
- `apps/ui/src/lib/verifier-canonical.ts` - UI integration (NEW)
- `apps/ui/vite.config.ts` - Add polyfills
- `apps/ui/src/components/VerificationDrawer.tsx` - Update imports
- Remove `apps/ui/src/lib/verifier-shim.ts` (DEPRECATED)

## Testing

- Run conformance vectors in both Node and browser
- Ensure identical pass/fail results
- Test error cases match

## Timeline

1. Create browser-compatible crypto functions
2. Create browser verifier entry point
3. Update UI to use canonical verifier
4. Add parity tests
5. Remove verifier-shim
