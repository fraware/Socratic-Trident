# Socratic Trident UI

A Vite + React frontend application for the Socratic Trident debate system. Provides a complete user interface for creating sessions, answering inquiry questions, running debates, and verifying receipts.

## Overview

The UI application is a fully integrated frontend that connects to the Socratic Trident backend services:

- **API Service** (`apps/api`): Orchestrates sessions, inquiry, and debate execution
- **Ledger Service** (`apps/ledger`): Transparency log for verifiable receipts

The UI supports both **mock mode** (for offline development and E2E testing) and **real API mode** (for integration with live backend).

## Documentation

- [Documentation index](../../docs/README.md)
- [Runbook](../../docs/RUNBOOK.md)
- [UI deployment](../../docs/DEPLOY_UI.md)
- [Troubleshooting](../../docs/TROUBLESHOOTING_UI.md)
- [Glossary](../../docs/GLOSSARY.md)

## Features

- **Complete Workflow**: Session creation → Inquiry questions → Debate execution → Receipt verification
- **Mock Service Worker (MSW)**: Offline development and deterministic E2E testing
- **Receipt Verification**: Full verification using `@trident/verifier` with browser-compatible shim fallback
- **Contract Validation**: JSON schema validation with error display
- **Accessibility**: WCAG 2.1 AA compliant with keyboard navigation and screen reader support
- **E2E Tests**: Comprehensive Playwright test suite

## Quick Start

### Prerequisites

- Node.js 20+ (64-bit recommended)
- pnpm 9+
- Backend services running (API on port 4000, Ledger on port 4001) - optional for mock mode

### Installation

```bash
# Install dependencies (from monorepo root)
pnpm install

# Install Playwright browsers (for E2E tests)
pnpm --filter @trident/ui test:e2e:install
```

### Development

```bash
# Default: if 127.0.0.1:4000 is closed → MSW mock API; if open → proxy /v1 to API
pnpm --filter @trident/ui dev

# Always MSW: pnpm dev:ui-mock (repo root) or pnpm dev:mock (from apps/ui)
# Always Vite proxy (real API): pnpm --filter @trident/ui dev:live

# UI runs on http://localhost:8080 (or PORT environment variable)
```

The UI automatically connects to:

- API: `http://localhost:4000` (configurable via `VITE_TRIDENT_API_BASE_URL`)
- Ledger: `http://localhost:4001` (configurable via `VITE_TRIDENT_LEDGER_BASE_URL`)

### Mock Mode

For offline development without a backend:

```bash
# From monorepo root (recommended)
pnpm dev:ui-mock

# Or inside this package
pnpm dev:mock

# Or set env yourself (Unix-style)
VITE_TRIDENT_MOCK_API=true pnpm --filter @trident/ui dev
```

When mock mode is enabled:

- All API requests are intercepted by MSW
- Responses are schema-valid and deterministic
- The UI displays "Mock API Active" in the Debug Panel
- Perfect for demos, testing, and offline development

## Configuration

### Environment Variables

All environment variables are prefixed with `VITE_` and must be set at build time.

**Setup:**

1. Copy `env.example` to `.env.local` (or `.env`)
2. Configure the backend service URLs if different from defaults

**Canonical Defaults:**

- API: `http://localhost:4000` (via `VITE_TRIDENT_API_BASE_URL`)
- Ledger: `http://localhost:4001` (via `VITE_TRIDENT_LEDGER_BASE_URL`)
- UI Dev Server: `8080` (via `PORT`)

**Required:**

- `VITE_TRIDENT_API_BASE_URL`: Backend API base URL (default: `http://localhost:4000`)

**Optional:**

- `VITE_TRIDENT_LEDGER_BASE_URL`: Ledger service URL (default: `http://localhost:4001`)
- `VITE_TRIDENT_AUTH_TOKEN`: Bearer token for authenticated requests
- `VITE_TRIDENT_MOCK_API`: Enable mock API mode (`true`/`false`)
- `VITE_ENABLE_DEBUG_PANEL`: Enable debug panel (`true`/`false`)
- `VITE_ENABLE_FULL_VERIFIER`: Enable full cryptographic verification (`true`/`false`)

See `env.example` for complete configuration options.

- `VITE_TRIDENT_AUTH_TOKEN`: Bearer token for authenticated requests
- `VITE_TRIDENT_MOCK_API`: Enable mock API mode (default: `false`)
- `VITE_ENABLE_DEBUG_PANEL`: Show debug panel (default: `true` in dev, `false` in prod)
- `VITE_ENABLE_LOCAL_CACHE`: Enable result caching (default: `true`)
- `VITE_ENABLE_FULL_VERIFIER`: Full receipt verification (default: `true` in prod, `false` in dev)
- `VITE_VERIFIER_PUBLIC_KEY`: Ed25519 public key for verifier (optional)
- `VITE_CACHE_TTL_MS`: Cache TTL in milliseconds (default: 24 hours)
- `VITE_REQUEST_TIMEOUT_MS`: Request timeout in milliseconds (default: 30 seconds)

### Version Compatibility

The UI checks API and schema versions for compatibility:

- **API Version**: Expected major version `1` (from `X-API-Version` header)
- **Schema Versions**: Expected `rb.v1` and `receipt.v1` (from `X-Schemas-Version` header)

Version mismatches are displayed in the UI with compatibility warnings or blocking errors.

## Testing

### Unit Tests (Vitest)

```bash
# Run unit tests
pnpm --filter @trident/ui test

# Watch mode
pnpm --filter @trident/ui test:watch
```

### E2E Tests (Playwright)

Playwright tests are split into two projects for different testing scenarios:

**Mock Project (Default - CI Safe):**

Runs against MSW (Mock Service Worker) for deterministic, backend-free testing. This is the default and runs in CI:

```bash
# Run mock E2E tests (default)
pnpm --filter @trident/ui test:e2e
# or explicitly:
pnpm --filter @trident/ui test:e2e:mock

# Run with UI mode for debugging
pnpm --filter @trident/ui test:e2e:mock --ui

# Run a specific test file
pnpm --filter @trident/ui test:e2e:mock e2e/critical-flow.spec.ts
```

**Real Project (Opt-in - Integration Testing):**

Runs against a live backend (API + Ledger) for integration validation. Requires backend services to be running:

```bash
# Option 1: Use the convenience script (recommended)
# This starts docker-compose services, runs tests, and cleans up
pnpm e2e:real

# Option 2: Manual setup
# Start backend services first:
docker-compose -f docker-compose.e2e.yml up -d
# Wait for services to be ready, then:
pnpm --filter @trident/ui test:e2e:real

# With UI mode for debugging
pnpm --filter @trident/ui test:e2e:real --ui

# Cleanup after manual setup
docker-compose -f docker-compose.e2e.yml down
```

**Note:**

- Mock project runs in CI and gates PRs
- Real project is opt-in and requires backend infrastructure
- Real API mode is automatically disabled in CI to keep builds deterministic

### Test Coverage

**E2E Test Files:**

- `critical-flow.spec.ts`: Full user flow from landing → session → inquiry → debate → evidence → verification
- `strict-fail.spec.ts`: 422 EVIDENCE_STRICT_FAIL handling and remediation panel
- `accessibility.spec.ts`: WCAG compliance, focus trapping, keyboard navigation
- `keyboard-a11y.spec.ts`: Keyboard shortcuts and navigation
- `compatibility.spec.ts`: Version compatibility checking
- `error-handling.spec.ts`: Error states and recovery
- `verification.spec.ts`: Receipt verification UI
- `export.spec.ts`: Export and sharing functionality

## Building

### Development Build

```bash
pnpm --filter @trident/ui build:dev
```

### Production Build

```bash
pnpm --filter @trident/ui build
```

The production build:

- Outputs to `./dist` directory
- Minifies all JavaScript and CSS
- Tree-shakes unused code
- Generates source maps for debugging
- Is fully deterministic (same inputs = same outputs)

### Preview Production Build

```bash
pnpm --filter @trident/ui preview
```

## CI Checks

Run all checks in sequence:

```bash
pnpm --filter @trident/ui ci
```

This runs:

1. `lint` - ESLint
2. `typecheck` - TypeScript type checking
3. `test` - Unit tests
4. `build` - Production build

## Project Structure

```
apps/ui/
├── src/
│   ├── components/      # React components
│   │   ├── ui/          # shadcn/ui primitives
│   │   └── ...          # Custom components
│   ├── lib/             # Utilities and configuration
│   │   ├── config.ts    # Environment configuration
│   │   ├── api.ts       # API client
│   │   ├── verifier.ts  # Receipt verification
│   │   └── validation.ts # Contract validation
│   ├── mocks/           # MSW handlers and setup
│   ├── pages/           # Page components
│   └── contracts/       # JSON schemas for validation
├── e2e/                 # Playwright E2E tests
├── scripts/             # Utility scripts
└── playwright.config.ts # Playwright configuration
```

## Key Components

### API Client (`src/lib/api.ts`)

Handles all API communication:

- Session creation and management
- Inquiry questions and answers
- Debate execution
- Error handling and retries
- Request/response logging

### Verifier (`src/lib/verifier.ts`)

Receipt verification integration:

- Uses `@trident/verifier` in production
- Falls back to verifier shim in development (browser compatibility)
- Full cryptographic verification: signatures, Merkle proofs, consistency proofs

### Contract Validation (`src/lib/validation.ts`)

JSON schema validation:

- Validates API responses against schemas
- Displays contract mismatch errors in UI
- Prevents API/UI drift

### MSW Integration (`src/mocks/`)

Mock Service Worker setup:

- Intercepts API requests in mock mode
- Provides deterministic responses
- Schema-valid mock data

## Accessibility

The UI is WCAG 2.1 AA compliant:

- **Keyboard Navigation**: Full keyboard support for all interactions
- **Screen Reader Support**: ARIA labels, live regions, semantic HTML
- **Focus Management**: Focus trapping in modals, skip links
- **Color Contrast**: Meets WCAG AA standards
- **Error Announcements**: Screen reader announcements for errors and status changes

## Security

### Token Handling

- Authentication tokens stored in memory only (not in localStorage)
- Tokens injected at build time via environment variables
- Never logged or exported

### Local Storage

- **Cached results**: Debate results cached with 24-hour TTL
- **User preferences**: Evidence strictness, debug panel state
- **No sensitive data**: No tokens, credentials, or PII stored

See `apps/ui/SECURITY_NOTES.md` for complete security documentation.

## Troubleshooting

### Port Already in Use

**Port Conflicts:**

If port 8080 is already in use:

```bash
# Set custom port
PORT=8081 pnpm --filter @trident/ui dev
```

### E2E Tests Failing

**WebServer timeout:**

- Ensure no other process is using port 8081
- Check that `pnpm exec vite` works manually
- Verify Playwright browsers are installed: `pnpm --filter @trident/ui test:e2e:install`

**Mock mode not working:**

- Ensure `VITE_TRIDENT_MOCK_API=true` is set
- Check browser console for MSW errors
- Verify MSW service worker is registered

### Contract Validation Errors

If you see contract mismatch errors:

- Check API version headers match expected versions
- Verify JSON schemas in `src/contracts/` are up to date
- Contact backend team if API contract changed

## Contributing

### Code Standards

- TypeScript strict mode
- ESLint + Prettier for code formatting
- All tests must pass
- E2E tests must pass in mock mode
- Accessibility requirements must be met

### Adding New Features

1. Write unit tests for new components
2. Add E2E tests for user-facing features
3. Update documentation
4. Ensure accessibility compliance
5. Run `pnpm --filter @trident/ui ci` before committing

## License

[To be determined]
