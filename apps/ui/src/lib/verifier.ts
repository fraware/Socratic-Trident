/**
 * Client-Side Verifier for Socratic Trident
 * 
 * This module re-exports from the verifier shim which provides:
 * - Full verification mode (when ENABLE_FULL_VERIFIER=true)
 * - Fallback mode (hash-only verification for development)
 * 
 * @deprecated Import from '@/lib/verifier-shim' directly for new code
 */

// Re-export everything from the shim
export {
  verifyReceipt,
  computeBundleHash,
  isVerifierAvailable,
  isVerificationRequired,
  type FullVerificationResult,
  type VerificationCheckResult,
  type VerificationLevel,
} from "./verifier-shim";

// Legacy alias for backwards compatibility
export { verifyReceipt as verifyClientSide } from "./verifier-shim";
export { computeBundleHash as computeBundleHashForDisplay } from "./verifier-shim";
