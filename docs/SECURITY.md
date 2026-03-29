# Security Guide

## Purpose

Provide security hardening guidance for deploying Socratic Trident in production/pilot environments, with emphasis on the UI’s threat model, safe defaults, and operational guardrails.

## Audience

Operators, security reviewers, and engineers preparing a pilot or production deployment.

## Last reviewed

2026-03-29

## Related

- `docs/KEY_MANAGEMENT.md` - Key lifecycle practices
- `docs/RUNBOOK.md` - Canonical operational workflows and environment variables
- `docs/DEPLOY_PILOT.md` - Pilot deployment topology and steps

---

This document provides security hardening guidance for deploying the Socratic Trident UI in production environments.

## Overview

The UI is designed with security-first principles:

- Authentication tokens stored in memory only (never persisted)
- Debug features disabled by default in production
- Strict Content Security Policy (CSP) support
- LocalStorage cache with enforced TTL
- No sensitive data in exports

## Authentication Token Storage

### Current Implementation

**Status: Secure** - Authentication tokens are stored in memory only.

- **Source**: Environment variable `VITE_TRIDENT_AUTH_TOKEN` (build-time injection)
- **Storage**: Memory only (JavaScript variable)
- **Transmission**: `Authorization: Bearer <token>` HTTP header
- **Persistence**: Never written to localStorage, sessionStorage, or cookies

### Verification

The token is accessed via `TRIDENT_AUTH_TOKEN` in `apps/ui/src/lib/config.ts` and used only in API requests (`apps/ui/src/lib/api.ts`). No persistence mechanisms are used.

### Recommendations

1. **Build-time injection**: Set `VITE_TRIDENT_AUTH_TOKEN` in your CI/CD pipeline, not in source code
2. **Token rotation**: Implement regular token rotation policies
3. **Scope tokens**: Use tokens with minimal required permissions
4. **Monitor usage**: Log token usage for anomaly detection

## Debug Panel Security

### Current Implementation

**Status: Hardened** - Debug panel requires explicit opt-in for production.

- **Development**: Enabled by default (can be disabled with `VITE_ENABLE_DEBUG_PANEL=false`)
- **Production**: Disabled by default (requires `VITE_ENABLE_DEBUG_PANEL=true` to enable)
- **Conditional rendering**: Panel only renders when `ENABLE_DEBUG_PANEL` is true

### Configuration

```typescript
// Production: Explicit opt-in required
ENABLE_DEBUG_PANEL = VITE_ENABLE_DEBUG_PANEL === 'true';

// Development: Enabled by default, can opt-out
ENABLE_DEBUG_PANEL = VITE_ENABLE_DEBUG_PANEL !== 'false';
```

### Security Implications

The debug panel exposes:

- API request/response history
- Version headers
- Request IDs
- Error details

**Recommendation**: Keep debug panel disabled in production unless explicitly needed for troubleshooting.

## LocalStorage Cache TTL Enforcement

### Current Implementation

**Status: Enforced** - Cache entries are validated against TTL on load.

- **TTL Source**: `CACHE_TTL_MS` from config (default: 24 hours)
- **Validation**: Age checked on every cache read
- **Cleanup**: Expired entries automatically removed
- **Clock skew protection**: Negative age (future timestamps) rejected

### Cache Structure

```typescript
interface CachedDebateResult {
  bundle: ResponseBundle;
  receipt: CommitReceipt;
  cachedAt: number; // Unix timestamp in milliseconds
}
```

### TTL Enforcement Logic

```typescript
const age = Date.now() - cached.cachedAt;
if (age < CACHE_TTL_MS && age >= 0) {
  // Valid cache entry
} else {
  // Expired or invalid - remove
  localStorage.removeItem(key);
}
```

### Testing

Cache TTL enforcement is tested in `apps/ui/src/hooks/__tests__/useDebateCache.test.ts`:

- Expired entries are removed
- Valid entries are loaded
- Clock skew (negative age) is rejected
- Invalid JSON is handled gracefully

## Content Security Policy (CSP)

### Recommended Headers

Deploy the UI with the following CSP headers:

```http
Content-Security-Policy:
  default-src 'self';
  script-src 'self' 'unsafe-inline' 'unsafe-eval';
  style-src 'self' 'unsafe-inline';
  img-src 'self' data: https:;
  font-src 'self' data:;
  connect-src 'self' https://api.yourdomain.com https://ledger.yourdomain.com;
  frame-ancestors 'none';
  base-uri 'self';
  form-action 'self';
  upgrade-insecure-requests;
```

### CSP Breakdown

| Directive                   | Value                                                             | Purpose                                              |
| --------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------- |
| `default-src`               | `'self'`                                                          | Default source for all resources                     |
| `script-src`                | `'self' 'unsafe-inline' 'unsafe-eval'`                            | Required for Vite HMR in dev; tighten for production |
| `style-src`                 | `'self' 'unsafe-inline'`                                          | Required for Tailwind CSS                            |
| `img-src`                   | `'self' data: https:`                                             | Allow images from self, data URIs, and HTTPS         |
| `font-src`                  | `'self' data:`                                                    | Allow fonts from self and data URIs                  |
| `connect-src`               | `'self' https://api.yourdomain.com https://ledger.yourdomain.com` | Restrict API calls to known endpoints                |
| `frame-ancestors`           | `'none'`                                                          | Prevent clickjacking                                 |
| `base-uri`                  | `'self'`                                                          | Restrict base tag usage                              |
| `form-action`               | `'self'`                                                          | Restrict form submissions                            |
| `upgrade-insecure-requests` | (flag)                                                            | Upgrade HTTP to HTTPS                                |

### Production CSP (Stricter)

For production builds, use a stricter CSP:

```http
Content-Security-Policy:
  default-src 'self';
  script-src 'self';
  style-src 'self' 'unsafe-inline';
  img-src 'self' data: https:;
  font-src 'self' data:;
  connect-src 'self' https://api.yourdomain.com https://ledger.yourdomain.com;
  frame-ancestors 'none';
  base-uri 'self';
  form-action 'self';
  upgrade-insecure-requests;
  report-uri /csp-report;
```

**Note**: Remove `'unsafe-inline'` and `'unsafe-eval'` from `script-src` for production. This requires:

- Inlining critical CSS (or using nonce-based CSP)
- Avoiding `eval()` and `new Function()` in production code

### Implementation

#### Nginx Example

```nginx
server {
    listen 443 ssl http2;
    server_name ui.yourdomain.com;

    root /var/www/trident-ui/dist;
    index index.html;

    # CSP Header
    add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' https://api.yourdomain.com https://ledger.yourdomain.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests;" always;

    # Security Headers
    add_header X-Frame-Options "DENY" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-XSS-Protection "1; mode=block" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "geolocation=(), microphone=(), camera=()" always;

    # HSTS
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

#### Vercel Example

Create `vercel.json`:

```json
{
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        {
          "key": "Content-Security-Policy",
          "value": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' https://api.yourdomain.com https://ledger.yourdomain.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests;"
        },
        {
          "key": "X-Frame-Options",
          "value": "DENY"
        },
        {
          "key": "X-Content-Type-Options",
          "value": "nosniff"
        },
        {
          "key": "Referrer-Policy",
          "value": "strict-origin-when-cross-origin"
        }
      ]
    }
  ]
}
```

#### Cloudflare Workers Example

```javascript
addEventListener('fetch', (event) => {
  event.respondWith(handleRequest(event.request));
});

async function handleRequest(request) {
  const response = await fetch(request);
  const newResponse = new Response(response.body, response);

  newResponse.headers.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' https://api.yourdomain.com https://ledger.yourdomain.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests;",
  );
  newResponse.headers.set('X-Frame-Options', 'DENY');
  newResponse.headers.set('X-Content-Type-Options', 'nosniff');
  newResponse.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');

  return newResponse;
}
```

## Additional Security Headers

### Recommended Headers

```http
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
X-XSS-Protection: 1; mode=block
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: geolocation=(), microphone=(), camera=()
Strict-Transport-Security: max-age=31536000; includeSubDomains; preload
```

### Header Explanations

| Header                      | Value                                          | Purpose                                         |
| --------------------------- | ---------------------------------------------- | ----------------------------------------------- |
| `X-Frame-Options`           | `DENY`                                         | Prevent clickjacking attacks                    |
| `X-Content-Type-Options`    | `nosniff`                                      | Prevent MIME type sniffing                      |
| `X-XSS-Protection`          | `1; mode=block`                                | Legacy XSS protection (modern browsers use CSP) |
| `Referrer-Policy`           | `strict-origin-when-cross-origin`              | Control referrer information leakage            |
| `Permissions-Policy`        | `geolocation=(), microphone=(), camera=()`     | Disable unnecessary browser features            |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains; preload` | Force HTTPS connections                         |

## Dependency Security

### Vulnerability Scanning

Run dependency audits regularly:

```bash
# Check for vulnerabilities
pnpm audit

# Fix automatically (where possible)
pnpm audit --fix

# Check for outdated packages
pnpm outdated
```

### CI/CD Integration

Add to your CI pipeline:

```yaml
# .github/workflows/ci.yml
- name: Security audit
  run: pnpm audit --audit-level=moderate
```

### Package Review

Before merging dependencies, review:

- Package maintainer reputation
- Recent update frequency
- Known vulnerabilities (check npm advisories)
- License compatibility
- Bundle size impact

## Environment Variables

### Secure Configuration

**Never commit sensitive values to version control.**

Use environment variables for:

- `VITE_TRIDENT_AUTH_TOKEN`: API authentication token
- `VITE_TRIDENT_API_BASE_URL`: Backend API URL
- `VITE_TRIDENT_LEDGER_BASE_URL`: Ledger service URL
- `VITE_ENABLE_DEBUG_PANEL`: Debug panel flag (production: `false` or unset)

### Build-time vs Runtime

All `VITE_*` variables are injected at build time and included in the client bundle. Do not include sensitive values that should not be exposed to clients.

## Deployment Checklist

### Pre-Deployment

- [ ] Verify `VITE_ENABLE_DEBUG_PANEL` is not set (or explicitly `false`) for production
- [ ] Verify `VITE_TRIDENT_AUTH_TOKEN` is set via secure secret management
- [ ] Run `pnpm audit` and address any high/critical vulnerabilities
- [ ] Review recent dependency updates for security implications
- [ ] Test CSP headers in staging environment
- [ ] Verify HTTPS is enforced
- [ ] Confirm security headers are configured

### Post-Deployment

- [ ] Verify CSP headers are present (check browser DevTools)
- [ ] Test that debug panel is not visible in production
- [ ] Verify API connectivity with auth token
- [ ] Monitor error logs for CSP violations
- [ ] Test cache TTL enforcement
- [ ] Verify no sensitive data in localStorage

## Incident Response

### Token Exposure

If `VITE_TRIDENT_AUTH_TOKEN` is exposed:

1. Rotate the token immediately in the backend
2. Update the token in deployment secrets
3. Redeploy the UI
4. Review access logs for unauthorized usage

### CSP Violations

If CSP blocks legitimate resources:

1. Check browser console for violation reports
2. Update CSP header to allow required sources
3. Use `report-uri` to collect violation reports
4. Test thoroughly before deploying

### Cache Issues

If cache TTL is not enforced:

1. Clear all localStorage entries
2. Verify `CACHE_TTL_MS` is correctly configured
3. Test cache expiration logic
4. Review cache implementation for edge cases

## References

- [MDN: Content Security Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP)
- [OWASP: Content Security Policy Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html)
- [Security Headers](https://securityheaders.com/) - Test your deployment
- [CSP Evaluator](https://csp-evaluator.withgoogle.com/) - Validate your CSP
