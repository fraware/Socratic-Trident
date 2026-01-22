# Package.json Scripts to Add

The following scripts should be added to `package.json` for export-ready CI/CD:

```json
{
  "scripts": {
    "dev": "vite",
    "dev:mock": "VITE_TRIDENT_MOCK_API=true vite",
    "build": "vite build",
    "preview": "vite preview",
    "lint": "eslint . --ext ts,tsx --report-unused-disable-directives --max-warnings 0",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:coverage": "vitest run --coverage",
    "test:e2e": "playwright test",
    "test:e2e:ui": "playwright test --ui",
    "ci": "npm run lint && npm run typecheck && npm run test && npm run build"
  }
}
```

## Script Descriptions

| Script | Purpose |
|--------|---------|
| `dev` | Start development server |
| `dev:mock` | Start with mock API enabled |
| `build` | Create production bundle |
| `preview` | Preview production build locally |
| `lint` | Run ESLint with zero warnings policy |
| `typecheck` | Run TypeScript compiler check |
| `test` | Run unit tests once |
| `test:watch` | Run unit tests in watch mode |
| `test:coverage` | Run tests with coverage report |
| `test:e2e` | Run Playwright E2E tests |
| `test:e2e:ui` | Run E2E tests with Playwright UI |
| `ci` | Full CI pipeline: lint → typecheck → test → build |

## Notes

1. The `ci` script runs all checks in sequence and fails fast on any error
2. `lint` uses `--max-warnings 0` to treat warnings as errors
3. `typecheck` uses `--noEmit` to only check types without generating files
4. For Windows compatibility, use cross-env for `dev:mock`:
   ```json
   "dev:mock": "cross-env VITE_TRIDENT_MOCK_API=true vite"
   ```
