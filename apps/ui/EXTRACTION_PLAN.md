# Extraction Plan: Socratic Trident UI → Cursor Monorepo

This document provides a complete plan for extracting the Vite/React UI codebase and integrating it into the Cursor monorepo as `apps/ui` (or `apps/trident-ui`).

---

## Table of Contents

1. [Directory Structure](#1-directory-structure)
2. [Extraction Steps](#2-extraction-steps)
3. [Monorepo Wiring Plan](#3-monorepo-wiring-plan)
4. [Dependency Plan](#4-dependency-plan)
5. [Build & Test Plan](#5-build--test-plan)
6. [Migration Notes](#6-migration-notes)
7. [Ready to Merge Checklist](#7-ready-to-merge-checklist)

---

## 1. Directory Structure

### Target Layout in Monorepo

```
cursor-monorepo/
├── apps/
│   └── ui/                          # Extracted Trident UI
│       ├── src/
│       │   ├── components/          # React components
│       │   │   ├── ui/              # shadcn/ui primitives
│       │   │   ├── ErrorBoundary.tsx
│       │   │   ├── ErrorPresenter.tsx
│       │   │   ├── VerificationDrawer.tsx
│       │   │   └── ...
│       │   ├── contracts/           # JSON Schema contracts
│       │   │   ├── bundle.contract.json
│       │   │   ├── receipt.contract.json
│       │   │   └── evidence-strict-fail.contract.json
│       │   ├── hooks/               # React hooks
│       │   ├── lib/                 # Utilities and config
│       │   │   ├── api.ts
│       │   │   ├── config.ts        # Environment config
│       │   │   ├── contracts.ts     # Product contracts
│       │   │   ├── errors.ts        # Error taxonomy
│       │   │   ├── export.ts
│       │   │   ├── observability.ts
│       │   │   ├── types.ts
│       │   │   ├── validation.ts    # AJV schema validation
│       │   │   ├── verifier.ts
│       │   │   ├── verifier-shim.ts # Verifier compatibility layer
│       │   │   └── utils.ts
│       │   ├── mocks/               # MSW mock handlers
│       │   │   ├── browser.ts
│       │   │   ├── data.ts
│       │   │   ├── handlers.ts
│       │   │   └── index.ts
│       │   ├── pages/               # Route components
│       │   ├── test/                # Unit test setup
│       │   ├── App.tsx
│       │   ├── App.css
│       │   ├── index.css
│       │   ├── main.tsx
│       │   └── vite-env.d.ts
│       ├── e2e/                     # Playwright E2E tests
│       │   ├── accessibility.spec.ts
│       │   ├── compatibility.spec.ts
│       │   ├── critical-flow.spec.ts
│       │   ├── error-handling.spec.ts
│       │   ├── export.spec.ts
│       │   ├── keyboard-a11y.spec.ts
│       │   ├── strict-fail.spec.ts
│       │   ├── test-utils.ts
│       │   └── verification.spec.ts
│       ├── public/                  # Static assets
│       │   ├── favicon.ico
│       │   ├── mockServiceWorker.js
│       │   ├── placeholder.svg
│       │   └── robots.txt
│       ├── .env.example
│       ├── index.html
│       ├── package.json             # App-specific dependencies
│       ├── playwright.config.ts
│       ├── postcss.config.js
│       ├── tailwind.config.ts
│       ├── tsconfig.json            # Extends root, app-specific paths
│       ├── vite.config.ts
│       ├── vitest.config.ts
│       ├── MIGRATION.md
│       ├── RELEASE.md
│       ├── SECURITY_NOTES.md
│       └── V0_EXPORT_CHECKLIST.md
│
├── packages/
│   ├── schemas/                     # Shared JSON schemas (new or existing)
│   │   ├── src/
│   │   │   ├── bundle.schema.json
│   │   │   ├── receipt.schema.json
│   │   │   └── index.ts
│   │   ├── package.json
│   │   └── tsconfig.json
│   │
│   └── verifier/                    # Shared verifier package (@trident/verifier)
│       ├── src/
│       │   ├── index.ts
│       │   ├── verify.ts
│       │   ├── merkle.ts
│       │   └── crypto.ts
│       ├── package.json
│       └── tsconfig.json
│
├── package.json                     # Root workspace config
├── pnpm-workspace.yaml
├── turbo.json
└── tsconfig.base.json               # Shared TS config
```

---

## 2. Extraction Steps

### Step 1: Create App Directory

```bash
# In monorepo root
mkdir -p apps/ui
```

### Step 2: Copy Source Files

```bash
# Copy all source directories
cp -r lovable-ui/src apps/ui/
cp -r lovable-ui/e2e apps/ui/
cp -r lovable-ui/public apps/ui/

# Copy config files
cp lovable-ui/index.html apps/ui/
cp lovable-ui/vite.config.ts apps/ui/
cp lovable-ui/vitest.config.ts apps/ui/
cp lovable-ui/playwright.config.ts apps/ui/
cp lovable-ui/tailwind.config.ts apps/ui/
cp lovable-ui/postcss.config.js apps/ui/
cp lovable-ui/.env.example apps/ui/

# Copy documentation
cp lovable-ui/MIGRATION.md apps/ui/
cp lovable-ui/RELEASE.md apps/ui/
cp lovable-ui/SECURITY_NOTES.md apps/ui/
cp lovable-ui/V0_EXPORT_CHECKLIST.md apps/ui/
```

### Step 3: Create App package.json

```json
{
  "name": "@trident/ui",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "dev:mock": "VITE_TRIDENT_MOCK_API=true vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview",
    "lint": "eslint . --ext ts,tsx --report-unused-disable-directives --max-warnings 0",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:e2e": "playwright test",
    "test:e2e:ui": "playwright test --ui",
    "ci": "pnpm run lint && pnpm run typecheck && pnpm run test && pnpm run build"
  },
  "dependencies": {
    "@trident/schemas": "workspace:*",
    "@trident/verifier": "workspace:*"
  }
}
```

### Step 4: Remove Lovable-Specific Code

```bash
# Remove lovable-tagger (dev-only, not needed in monorepo)
# In vite.config.ts, remove:
#   import { componentTagger } from "lovable-tagger";
#   mode === "development" && componentTagger()

# Remove tailwind.config.lov.json (Lovable internal)
rm apps/ui/src/tailwind.config.lov.json
```

### Step 5: Update Import Paths

If consuming shared packages, update imports:

```typescript
// Before (local)
import type { ResponseBundle } from "./types";
import { validateBundleContract } from "./validation";

// After (shared packages)
import type { ResponseBundle } from "@trident/schemas";
import { validateBundleContract } from "@trident/schemas/validation";

// Verifier (if shared)
import { verifyReceipt } from "@trident/verifier";
```

---

## 3. Monorepo Wiring Plan

### 3.1 pnpm-workspace.yaml

```yaml
packages:
  - "apps/*"
  - "packages/*"
```

### 3.2 Root package.json

```json
{
  "name": "cursor-monorepo",
  "private": true,
  "packageManager": "pnpm@9.0.0",
  "scripts": {
    "dev": "turbo run dev",
    "build": "turbo run build",
    "test": "turbo run test",
    "lint": "turbo run lint",
    "typecheck": "turbo run typecheck",
    "ci": "turbo run ci",
    
    "ui:dev": "turbo run dev --filter=@trident/ui",
    "ui:build": "turbo run build --filter=@trident/ui",
    "ui:test": "turbo run test --filter=@trident/ui",
    "ui:e2e": "turbo run test:e2e --filter=@trident/ui",
    "ui:e2e:real": "E2E_REAL_API=true turbo run test:e2e --filter=@trident/ui"
  },
  "devDependencies": {
    "turbo": "^2.0.0",
    "typescript": "^5.6.0"
  }
}
```

### 3.3 turbo.json

```json
{
  "$schema": "https://turbo.build/schema.json",
  "globalDependencies": ["**/.env.*local"],
  "pipeline": {
    "build": {
      "dependsOn": ["^build"],
      "outputs": ["dist/**"]
    },
    "dev": {
      "cache": false,
      "persistent": true
    },
    "test": {
      "dependsOn": ["^build"],
      "outputs": []
    },
    "test:e2e": {
      "dependsOn": ["build"],
      "outputs": ["playwright-report/**"]
    },
    "lint": {
      "outputs": []
    },
    "typecheck": {
      "dependsOn": ["^build"],
      "outputs": []
    },
    "ci": {
      "dependsOn": ["lint", "typecheck", "test", "build"],
      "outputs": []
    }
  }
}
```

### 3.4 TypeScript Configuration

#### Root tsconfig.base.json

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "useDefineForClassFields": true,
    "lib": ["ES2020", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noEmit": true,
    "jsx": "react-jsx",
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noFallthroughCasesInSwitch": true,
    "esModuleInterop": true,
    "forceConsistentCasingInFileNames": true,
    "declaration": true,
    "declarationMap": true
  }
}
```

#### apps/ui/tsconfig.json

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "baseUrl": ".",
    "paths": {
      "@/*": ["./src/*"],
      "@trident/schemas": ["../../packages/schemas/src"],
      "@trident/schemas/*": ["../../packages/schemas/src/*"],
      "@trident/verifier": ["../../packages/verifier/src"],
      "@trident/verifier/*": ["../../packages/verifier/src/*"]
    }
  },
  "include": ["src"],
  "references": [
    { "path": "../../packages/schemas" },
    { "path": "../../packages/verifier" }
  ]
}
```

### 3.5 Shared Packages Consumption

#### packages/schemas/package.json

```json
{
  "name": "@trident/schemas",
  "version": "1.0.0",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "exports": {
    ".": "./src/index.ts",
    "./validation": "./src/validation.ts",
    "./contracts/*": "./src/contracts/*.json"
  }
}
```

#### packages/verifier/package.json

```json
{
  "name": "@trident/verifier",
  "version": "1.0.0",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "exports": {
    ".": "./src/index.ts"
  },
  "dependencies": {
    "@noble/ed25519": "^2.0.0"
  }
}
```

### 3.6 Environment Variable Naming

| Lovable Standalone | Monorepo Convention |
|--------------------|---------------------|
| `VITE_TRIDENT_API_BASE_URL` | `VITE_TRIDENT_API_BASE_URL` (unchanged) |
| `VITE_TRIDENT_AUTH_TOKEN` | `VITE_TRIDENT_AUTH_TOKEN` (unchanged) |
| `VITE_TRIDENT_MOCK_API` | `VITE_TRIDENT_MOCK_API` (unchanged) |
| `VITE_ENABLE_FULL_VERIFIER` | `VITE_ENABLE_FULL_VERIFIER` (unchanged) |

**Convention**: All UI-specific env vars keep `VITE_` prefix (required by Vite). No changes needed.

For shared env across apps, consider:
- `.env` at monorepo root (shared defaults)
- `apps/ui/.env.local` (app-specific overrides)

---

## 4. Dependency Plan

### 4.1 Dependencies to Move to Root (Shared)

These are used across multiple packages/apps or are dev tooling:

```json
{
  "devDependencies": {
    "@playwright/test": "^1.57.0",
    "@types/node": "^20.0.0",
    "eslint": "^9.0.0",
    "prettier": "^3.0.0",
    "typescript": "^5.6.0",
    "turbo": "^2.0.0",
    "vitest": "^2.0.0"
  }
}
```

### 4.2 Dependencies to Keep App-Scoped (apps/ui)

These are UI-specific and should remain in `apps/ui/package.json`:

#### Runtime Dependencies

```json
{
  "dependencies": {
    "@radix-ui/react-accordion": "^1.2.11",
    "@radix-ui/react-alert-dialog": "^1.1.14",
    "@radix-ui/react-checkbox": "^1.3.2",
    "@radix-ui/react-dialog": "^1.1.14",
    "@radix-ui/react-dropdown-menu": "^2.1.15",
    "@radix-ui/react-label": "^2.1.7",
    "@radix-ui/react-popover": "^1.1.14",
    "@radix-ui/react-progress": "^1.1.7",
    "@radix-ui/react-scroll-area": "^1.2.9",
    "@radix-ui/react-select": "^2.2.5",
    "@radix-ui/react-separator": "^1.1.7",
    "@radix-ui/react-slot": "^1.2.3",
    "@radix-ui/react-switch": "^1.2.5",
    "@radix-ui/react-tabs": "^1.1.12",
    "@radix-ui/react-toast": "^1.2.14",
    "@radix-ui/react-tooltip": "^1.2.7",
    "@tanstack/react-query": "^5.83.0",
    "ajv": "^8.17.1",
    "class-variance-authority": "^0.7.1",
    "clsx": "^2.1.1",
    "date-fns": "^3.6.0",
    "jszip": "^3.10.1",
    "lucide-react": "^0.462.0",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "react-hook-form": "^7.61.1",
    "react-router-dom": "^6.30.1",
    "sonner": "^1.7.4",
    "tailwind-merge": "^2.6.0",
    "tailwindcss-animate": "^1.0.7",
    "vaul": "^0.9.9",
    "zod": "^3.25.76",
    "zustand": "^5.0.10"
  }
}
```

#### Dev Dependencies (App-Scoped)

```json
{
  "devDependencies": {
    "@hookform/resolvers": "^3.10.0",
    "@types/jszip": "^3.4.0",
    "@vitejs/plugin-react-swc": "^3.7.0",
    "autoprefixer": "^10.4.19",
    "msw": "^2.12.7",
    "postcss": "^8.4.38",
    "tailwindcss": "^3.4.4",
    "vite": "^5.4.0"
  }
}
```

### 4.3 Dependencies to Remove

```json
{
  "remove": {
    "lovable-tagger": "Lovable-specific dev tool",
    "next-themes": "Only used in sonner.tsx, can simplify"
  }
}
```

### 4.4 Dependencies That Become Workspace References

```json
{
  "dependencies": {
    "@trident/schemas": "workspace:*",
    "@trident/verifier": "workspace:*"
  }
}
```

---

## 5. Build & Test Plan

### 5.1 Command Reference

| Task | Command | Description |
|------|---------|-------------|
| UI Dev | `pnpm ui:dev` | Start Vite dev server |
| UI Dev (Mock) | `VITE_TRIDENT_MOCK_API=true pnpm ui:dev` | Dev with mock API |
| UI Build | `pnpm ui:build` | Production build |
| UI Test (Unit) | `pnpm ui:test` | Run Vitest unit tests |
| UI E2E (Mock) | `pnpm ui:e2e` | E2E with mock API |
| UI E2E (Real) | `pnpm ui:e2e:real` | E2E against real API |
| Full CI | `pnpm ci` | All packages: lint + typecheck + test + build |

### 5.2 Turborepo Task Graph

```
┌─────────────────┐
│  @trident/schemas  │
│       build        │
└────────┬──────────┘
         │
         ▼
┌─────────────────┐
│ @trident/verifier │
│       build        │
└────────┬──────────┘
         │
         ▼
┌─────────────────┐
│   @trident/ui     │
│       build        │
└────────┬──────────┘
         │
         ▼
┌─────────────────┐
│   @trident/ui     │
│     test:e2e      │
└─────────────────┘
```

### 5.3 CI Pipeline Stages

```yaml
# .github/workflows/ci.yml
jobs:
  ci:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v3
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'pnpm'
      
      - run: pnpm install --frozen-lockfile
      - run: pnpm ci
      
      - name: Install Playwright
        run: pnpm exec playwright install --with-deps
        working-directory: apps/ui
      
      - name: E2E Tests (Mock)
        run: pnpm ui:e2e
        env:
          VITE_TRIDENT_MOCK_API: 'true'
      
      - name: Upload E2E Report
        if: failure()
        uses: actions/upload-artifact@v4
        with:
          name: playwright-report
          path: apps/ui/playwright-report/
```

---

## 6. Migration Notes

### 6.1 Code Changes Required

#### vite.config.ts

```typescript
// BEFORE (Lovable)
import { componentTagger } from "lovable-tagger";

export default defineConfig(({ mode }) => ({
  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
}));

// AFTER (Monorepo)
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
```

#### TypeScript Paths (tsconfig.json)

```json
// BEFORE (Lovable standalone)
{
  "compilerOptions": {
    "paths": {
      "@/*": ["./src/*"]
    }
  }
}

// AFTER (Monorepo with workspace refs)
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "paths": {
      "@/*": ["./src/*"],
      "@trident/schemas": ["../../packages/schemas/src"],
      "@trident/verifier": ["../../packages/verifier/src"]
    }
  },
  "references": [
    { "path": "../../packages/schemas" },
    { "path": "../../packages/verifier" }
  ]
}
```

#### Import Updates (if using shared packages)

```typescript
// src/lib/types.ts - Move to @trident/schemas
// src/lib/validation.ts - Move to @trident/schemas
// src/lib/verifier-shim.ts - Update to use @trident/verifier

// Example: verifier-shim.ts
// BEFORE
async function fallbackVerify() { ... }

// AFTER
import { verifyReceipt as fullVerify } from "@trident/verifier";

export async function verifyReceipt(bundle, receipt) {
  if (ENABLE_FULL_VERIFIER && isVerifierAvailable()) {
    return fullVerify(bundle, receipt);
  }
  return fallbackVerify(bundle, receipt);
}
```

#### Playwright Config

```typescript
// BEFORE
export default defineConfig({
  testDir: './e2e',
  webServer: {
    command: 'npm run dev',
  },
});

// AFTER
export default defineConfig({
  testDir: './e2e',
  webServer: {
    command: 'pnpm run dev',
    cwd: __dirname,
  },
});
```

### 6.2 Asset Handling

No changes needed. Vite's `public/` directory handling works the same:
- `public/mockServiceWorker.js` → Served at `/mockServiceWorker.js`
- `public/favicon.ico` → Served at `/favicon.ico`

For assets imported in code (`src/assets/`), Vite handles bundling automatically.

### 6.3 Environment Files

```
apps/ui/
├── .env                    # Defaults (committed)
├── .env.local              # Local overrides (gitignored)
├── .env.production         # Production defaults (committed)
└── .env.production.local   # Production secrets (gitignored)
```

### 6.4 Mock Service Worker

MSW configuration remains the same. The `public/mockServiceWorker.js` file is generated by:

```bash
cd apps/ui
npx msw init public/ --save
```

---

## 7. Ready to Merge Checklist

### Pre-Merge Verification

| # | Item | Status |
|---|------|--------|
| 1 | **Directory structure matches plan** - All files in correct locations under `apps/ui/` | ☐ |
| 2 | **package.json created** - App-scoped dependencies, workspace refs for shared packages | ☐ |
| 3 | **tsconfig.json updated** - Extends root, paths include workspace packages | ☐ |
| 4 | **vite.config.ts cleaned** - lovable-tagger removed, paths correct | ☐ |
| 5 | **Lovable artifacts removed** - `tailwind.config.lov.json`, `.lovable/` directory | ☐ |
| 6 | **pnpm install succeeds** - All dependencies resolve from workspace | ☐ |
| 7 | **pnpm ui:build succeeds** - Production build completes with zero warnings | ☐ |
| 8 | **pnpm ui:test succeeds** - All unit tests pass | ☐ |
| 9 | **pnpm ui:e2e succeeds** - All E2E tests pass with mock API | ☐ |
| 10 | **pnpm ui:dev works** - Dev server starts, app loads correctly | ☐ |
| 11 | **Shared packages integrated** - `@trident/schemas` and `@trident/verifier` imports work | ☐ |
| 12 | **Environment variables documented** - `.env.example` updated for monorepo context | ☐ |
| 13 | **CI pipeline configured** - turbo.json tasks, GitHub Actions workflow | ☐ |
| 14 | **No hardcoded Lovable URLs** - No references to lovable.app or lovable-specific services | ☐ |
| 15 | **Documentation updated** - MIGRATION.md reflects monorepo setup | ☐ |

### Post-Merge Verification

| # | Item | Status |
|---|------|--------|
| 1 | **CI passes on main** - All checks green after merge | ☐ |
| 2 | **E2E works against real API** - `pnpm ui:e2e:real` with staging backend | ☐ |
| 3 | **Production build deploys** - `apps/ui/dist/` deploys to staging | ☐ |
| 4 | **Full flow works** - Landing → Inquiry → Debate with real backend | ☐ |
| 5 | **Verification works** - Receipt verification passes in production mode | ☐ |

---

## Quick Reference Commands

```bash
# Setup after clone
pnpm install

# Development
pnpm ui:dev                              # Start UI dev server
VITE_TRIDENT_MOCK_API=true pnpm ui:dev   # With mock API

# Build
pnpm ui:build                            # Build UI for production

# Test
pnpm ui:test                             # Unit tests
pnpm ui:e2e                              # E2E with mock API
E2E_REAL_API=true pnpm ui:e2e            # E2E with real API

# Full CI
pnpm ci                                  # All packages
pnpm --filter @trident/ui ci             # UI only
```

---

## File Manifest

Files to copy from Lovable export:

```
src/                    → apps/ui/src/
e2e/                    → apps/ui/e2e/
public/                 → apps/ui/public/
index.html              → apps/ui/index.html
vite.config.ts          → apps/ui/vite.config.ts (modify)
vitest.config.ts        → apps/ui/vitest.config.ts
playwright.config.ts    → apps/ui/playwright.config.ts (modify)
tailwind.config.ts      → apps/ui/tailwind.config.ts
postcss.config.js       → apps/ui/postcss.config.js
.env.example            → apps/ui/.env.example
MIGRATION.md            → apps/ui/MIGRATION.md
RELEASE.md              → apps/ui/RELEASE.md
SECURITY_NOTES.md       → apps/ui/SECURITY_NOTES.md
V0_EXPORT_CHECKLIST.md  → apps/ui/V0_EXPORT_CHECKLIST.md
```

Files to create new:

```
apps/ui/package.json    → New (from template in Section 2)
apps/ui/tsconfig.json   → New (from template in Section 3.4)
```

Files to NOT copy:

```
package.json            → Create new, don't copy
package-lock.json       → Not needed (using pnpm)
bun.lockb               → Not needed
node_modules/           → Regenerated by pnpm
.lovable/               → Lovable-specific
*.lov.json              → Lovable-specific
```
