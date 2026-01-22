# Release Guide

Production build, testing, and deployment instructions for Socratic Trident UI.

## Quick Start

```bash
# Install dependencies
npm install

# Run in development mode
npm run dev

# Build for production
npm run build

# Run all checks (lint + typecheck + tests + build)
npm run ci
```

---

## Build Commands

### Development

```bash
npm run dev          # Start dev server on http://localhost:8080
npm run dev:mock     # Start with mock API mode enabled
```

### Production Build

```bash
npm run build        # Create production bundle in ./dist
npm run preview      # Preview production build locally
```

The production build:
- Outputs to `./dist` directory
- Minifies all JavaScript and CSS
- Tree-shakes unused code
- Generates source maps for debugging
- Is fully deterministic (same inputs = same outputs)

### Verification

```bash
npm run lint         # Run ESLint
npm run typecheck    # Run TypeScript type checking
npm run test         # Run unit tests (Vitest)
npm run test:e2e     # Run E2E tests (Playwright)
npm run ci           # Run all checks in sequence
```

---

## Environment Variables

All environment variables are prefixed with `VITE_` and documented in `.env.example`.

### Required for Production

| Variable | Description | Default |
|----------|-------------|---------|
| `VITE_TRIDENT_API_BASE_URL` | Backend API base URL | `http://localhost:4000` |

### Optional Configuration

| Variable | Description | Default |
|----------|-------------|---------|
| `VITE_TRIDENT_LEDGER_BASE_URL` | Transparency log URL | `http://localhost:4100` |
| `VITE_TRIDENT_AUTH_TOKEN` | Bearer token for auth | None |
| `VITE_TRIDENT_MOCK_API` | Enable mock API mode | `false` |
| `VITE_ENABLE_DEBUG_PANEL` | Show debug panel | `true` in dev |
| `VITE_ENABLE_LOCAL_CACHE` | Enable result caching | `true` |
| `VITE_ENABLE_FULL_VERIFIER` | Full receipt verification | `true` in prod |
| `VITE_VERIFIER_PUBLIC_KEY` | Ed25519 public key | None |
| `VITE_CACHE_TTL_MS` | Cache TTL in ms | `86400000` (24h) |
| `VITE_REQUEST_TIMEOUT_MS` | Request timeout in ms | `30000` (30s) |

### Production Environment Setup

```bash
# Create production .env file
cp .env.example .env.production.local

# Edit with production values
VITE_TRIDENT_API_BASE_URL=https://api.trident.example.com
VITE_TRIDENT_AUTH_TOKEN=your-production-token
VITE_ENABLE_FULL_VERIFIER=true
VITE_VERIFIER_PUBLIC_KEY=your-ed25519-public-key-base64
```

---

## Running Modes

### Real API Mode (Default)

Connects to the configured backend API:

```bash
# Set API URL and optional auth token
export VITE_TRIDENT_API_BASE_URL=https://api.trident.example.com
export VITE_TRIDENT_AUTH_TOKEN=your-token

npm run dev
```

### Mock API Mode

Uses MSW (Mock Service Worker) for deterministic, offline-capable responses:

```bash
# Enable mock mode
export VITE_TRIDENT_MOCK_API=true

npm run dev

# Or use the shorthand
npm run dev:mock
```

Mock mode provides:
- Schema-valid API responses
- Deterministic data for testing
- No backend dependency
- Consistent E2E test results

---

## Testing

### Unit Tests (Vitest)

```bash
npm run test           # Run once
npm run test:watch     # Watch mode
npm run test:coverage  # With coverage report
```

### E2E Tests (Playwright)

```bash
# Install Playwright browsers (first time)
npx playwright install

# Run E2E tests with mock API (default)
npm run test:e2e

# Run specific test file
npx playwright test e2e/critical-flow.spec.ts

# Run with UI mode for debugging
npx playwright test --ui

# Run against real API (optional)
E2E_REAL_API=true \
VITE_TRIDENT_API_BASE_URL=https://api.trident.example.com \
VITE_TRIDENT_AUTH_TOKEN=your-token \
npm run test:e2e
```

### Test Coverage by File

| Test File | Coverage |
|-----------|----------|
| `critical-flow.spec.ts` | Landing → Inquiry → Debate flow |
| `verification.spec.ts` | Receipt verification UI |
| `accessibility.spec.ts` | WCAG compliance, focus management |
| `keyboard-a11y.spec.ts` | Keyboard navigation |
| `export.spec.ts` | Export/download functionality |
| `strict-fail.spec.ts` | 422 evidence strict fail handling |
| `error-handling.spec.ts` | Error states (422, 429, 5xx) |
| `compatibility.spec.ts` | API version compatibility |

---

## Export Bundle

### Generate Export ZIP

From the Debate page UI:
1. Click "Export" button
2. Select "Download ZIP Bundle"
3. ZIP contains: `bundle.json`, `receipt.json`, `export.html`, `export.txt`, `meta.json`

### Generate PDF

1. Click "Print / PDF" button
2. Use browser print dialog → "Save as PDF"

### Programmatic Export

```typescript
import { downloadExportZip, openHtmlForPdf } from "@/lib/export";

// Download ZIP bundle
await downloadExportZip(bundle, receipt, { includeDebugHistory: true });

// Open print-friendly HTML for PDF
openHtmlForPdf(bundle, receipt);
```

### Export Contents

| File | Description |
|------|-------------|
| `bundle-{sessionId}.json` | Full response bundle (sanitized) |
| `receipt-{sessionId}.json` | Commit receipt for verification |
| `export-{sessionId}.html` | Print-friendly HTML summary |
| `export-{sessionId}.txt` | Plain text summary |
| `meta-{sessionId}.json` | Export metadata + version info |

---

## CI/CD Integration

### GitHub Actions Example

```yaml
name: CI

on: [push, pull_request]

jobs:
  ci:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'npm'
      
      - name: Install dependencies
        run: npm ci
      
      - name: Run CI checks
        run: npm run ci
      
      - name: Install Playwright
        run: npx playwright install --with-deps
      
      - name: Run E2E tests
        run: npm run test:e2e
        env:
          VITE_TRIDENT_MOCK_API: 'true'
      
      - name: Upload test artifacts
        if: failure()
        uses: actions/upload-artifact@v4
        with:
          name: playwright-report
          path: playwright-report/
```

### npm CI Script

The `npm run ci` command runs all checks in sequence:

```bash
npm run lint && npm run typecheck && npm run test && npm run build
```

This ensures:
1. No ESLint errors or warnings
2. TypeScript compiles without errors
3. All unit tests pass
4. Production build completes without errors

---

## Build Determinism

The build is designed to be deterministic:

1. **Lockfile**: `package-lock.json` is committed and used via `npm ci`
2. **No dynamic imports**: All dependencies resolved at build time
3. **Fixed timestamps**: Export ZIP uses consistent date handling
4. **Environment isolation**: All config via explicit env vars

To verify determinism:

```bash
# Build twice and compare
npm run build
mv dist dist-1
npm run build
diff -r dist-1 dist
```

---

## Deployment Checklist

- [ ] Set production environment variables
- [ ] Run `npm run ci` - all checks pass
- [ ] Run `npm run test:e2e` - E2E tests pass
- [ ] Build with `npm run build`
- [ ] Verify `dist/` contains expected files
- [ ] Test preview with `npm run preview`
- [ ] Deploy `dist/` to hosting platform

---

## Troubleshooting

### Build Fails

```bash
# Clear caches and rebuild
rm -rf node_modules dist
npm ci
npm run build
```

### Mock API Not Working

Ensure `VITE_TRIDENT_MOCK_API=true` is set before starting the dev server. The mock service worker only initializes on app startup.

### E2E Tests Flaky

```bash
# Run with retries
npx playwright test --retries=2

# Run in headed mode to debug
npx playwright test --headed --debug
```

### Type Errors After Update

```bash
# Regenerate types
npm run typecheck

# If schema changed, update contracts
# in src/contracts/*.contract.json
```
