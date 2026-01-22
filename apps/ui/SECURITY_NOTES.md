# Security Notes

Security considerations for the Socratic Trident UI.

---

## Overview

This document describes how the UI handles sensitive data, authentication tokens, storage, and what security boundaries exist. The UI is designed to be stateless where possible and minimize local data retention.

---

## Token Handling

### API Authentication Token

| Aspect | Implementation |
|--------|----------------|
| **Source** | Environment variable `VITE_TRIDENT_AUTH_TOKEN` |
| **Storage** | Memory only (no localStorage/sessionStorage) |
| **Transmission** | `Authorization: Bearer <token>` header |
| **Exposure** | Build-time injection; not in client bundle if not set |

**Important**: The auth token is injected at build time via Vite's environment variable system. In production:
- Set `VITE_TRIDENT_AUTH_TOKEN` in your deployment environment
- The token is included in API requests but NOT stored in localStorage
- Tokens are never logged or exported

### What IS Stored (localStorage)

| Key Pattern | Data | TTL | Purpose |
|-------------|------|-----|---------|
| `trident_cache_{sessionId}` | Cached debate results | 24 hours | Avoid redundant API calls |
| `trident_settings` | User preferences | Indefinite | Evidence strictness, debug panel state |

### What is NOT Stored

- ❌ Authentication tokens
- ❌ API keys
- ❌ User credentials
- ❌ Session identifiers (beyond cache keys)
- ❌ Personally identifiable information (PII)

---

## Local Storage

### Cache TTL and Cleanup

```typescript
// Default: 24 hours
CACHE_TTL_MS = 86400000

// Cache entry structure
interface CacheEntry {
  bundle: ResponseBundle;
  receipt: CommitReceipt;
  cachedAt: number;
  expiresAt: number;
}
```

Cache entries are automatically invalidated after TTL expires. Users can also:
- Clear cache via the Debug Panel
- Disable caching via `VITE_ENABLE_LOCAL_CACHE=false`

### Storage Quotas

The UI respects browser storage quotas:
- Typical localStorage limit: 5-10MB
- Cache entries are ~10-50KB each
- Graceful degradation if storage is full

---

## Data Export

### What's Exported

When users download an export bundle:

| File | Contents | Sensitive? |
|------|----------|------------|
| `bundle.json` | Debate content, positions, evidence | No (public) |
| `receipt.json` | Cryptographic receipt | No (public) |
| `meta.json` | Version info, request ID | No |
| `export.html` | Human-readable summary | No |
| `export.txt` | Plain text summary | No |

### Sanitization

Before export, bundles are sanitized:

```typescript
function sanitizeBundle(bundle: ResponseBundle): ResponseBundle {
  const sanitized = JSON.parse(JSON.stringify(bundle));
  delete sanitized._authToken;  // Never present, but defensive
  delete sanitized._internal;   // Remove any internal metadata
  return sanitized;
}
```

### Request ID in Exports

The `X-Request-ID` header is included in export metadata for debugging. This is:
- A random UUID per request
- Not linked to user identity
- Useful for backend correlation during support

---

## Third-Party Data

### What the UI Sends to the Backend

| Endpoint | Data Sent |
|----------|-----------|
| `POST /v1/sessions` | User's query text |
| `POST /v1/sessions/:id/inquiry/answers` | User's inquiry answers |
| `POST /v1/sessions/:id/debate/run` | (none - triggers processing) |

### What the UI Receives

- Debate positions and synthesis
- Evidence with citations (URLs, not content)
- Cryptographic receipts
- Version headers

### No Hidden Fetches

The UI makes no requests except to:
1. The configured `VITE_TRIDENT_API_BASE_URL`
2. The configured `VITE_TRIDENT_LEDGER_BASE_URL` (for verification)
3. Mock Service Worker (in mock mode, localhost only)

---

## Content Security

### Input Sanitization

User inputs (query, inquiry answers) are:
- Sent as JSON with proper Content-Type
- Not rendered as HTML anywhere
- Escaped when displayed

### Output Rendering

API responses are rendered with React, which escapes content by default:
- No `dangerouslySetInnerHTML` in debate content
- URLs in evidence are validated before rendering
- Export HTML uses explicit escaping

---

## Mock Mode Security

When `VITE_TRIDENT_MOCK_API=true`:
- MSW intercepts all API requests locally
- No network requests to external servers
- Deterministic responses from `src/mocks/data.ts`
- Safe for demos, testing, offline use

---

## Browser Security Features

The UI relies on standard browser security:

| Feature | Status |
|---------|--------|
| HTTPS | Required in production |
| CORS | Enforced by browser |
| CSP | Compatible (no inline scripts) |
| SRI | Compatible with build output |
| Cookies | Not used |

---

## Verification Integrity

### Client-Side Verification

When `VITE_ENABLE_FULL_VERIFIER=true`:
- Bundle hash is recomputed client-side
- Publisher signatures verified against public key
- STH signatures verified
- Merkle inclusion proofs validated

### Fallback Mode

When full verifier is disabled:
- Bundle hash recomputation only
- Structural integrity checks
- CLI verification instructions provided

### Public Key Management

The `VITE_VERIFIER_PUBLIC_KEY` environment variable:
- Should be set to the backend's Ed25519 public key
- Is public information (safe to embed)
- Required for signature verification

---

## Recommendations

### For Deployment

1. **Use HTTPS**: Always deploy behind HTTPS
2. **Set Content-Security-Policy**: Restrict script sources
3. **Enable HSTS**: Prevent protocol downgrade
4. **Set auth token securely**: Use deployment secrets, not `.env` files in repo

### For Development

1. **Use mock mode**: Avoid real tokens in development
2. **Clear localStorage**: Between testing sessions
3. **Review exports**: Before sharing debug bundles

### For Users

1. **Clear cache periodically**: Via Debug Panel
2. **Review exports before sharing**: Contains your queries
3. **Use incognito for sensitive queries**: Minimal local traces

---

## Incident Response

If a security issue is discovered:

1. **Token exposure**: Rotate the token immediately
2. **Cache data leak**: Clear localStorage, issue was client-side only
3. **API compromise**: Contact backend team; UI has no persistent credentials

---

## Audit Trail

The UI maintains no server-side audit trail. All audit information is:
- In the cryptographic receipt (backend-signed)
- In the response bundle (immutable after commit)
- In the export metadata (request ID for correlation)

For compliance audits, export the full bundle and verify via CLI:

```bash
st-verify receipt --bundle bundle.json --receipt receipt.json
```
