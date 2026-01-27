# Environment Variables and Ports Canonicalization

## Canonical Ports

The following ports are standardized across the entire Socratic Trident monorepo:

- **API**: `4000` (default)
- **Ledger**: `4001` (default)
- **UI Dev Server**: `8080` (default)
- **Next.js Web**: `3000` (default, deprecated for v0)

## Environment Variables

### UI Application (`apps/ui`)

**Canonical Environment Variables:**
- `VITE_TRIDENT_API_BASE_URL` - API base URL (default: `http://localhost:4000`)
- `VITE_TRIDENT_LEDGER_BASE_URL` - Ledger base URL (default: `http://localhost:4001`)
- `PORT` - UI dev server port (default: `8080`)

**Setup:**
1. Copy `apps/ui/env.example` to `apps/ui/.env.local`
2. Configure backend URLs if different from defaults
3. No manual port configuration needed for local development

**Example `.env.local`:**
```bash
# Backend services (canonical defaults)
VITE_TRIDENT_API_BASE_URL=http://localhost:4000
VITE_TRIDENT_LEDGER_BASE_URL=http://localhost:4001

# Optional: Custom port if 8080 is in use
# PORT=8081
```

### API Service (`apps/api`)

**Canonical Environment Variables:**
- `PORT` - API server port (default: `4000`)
- `TRIDENT_API_BASE_URL` - Public API URL (default: `http://localhost:4000`)
- `TRIDENT_LEDGER_BASE_URL` - Ledger service URL (default: `http://localhost:4001`)

### Ledger Service (`apps/ledger`)

**Canonical Environment Variables:**
- `PORT` or `LEDGER_PORT` - Ledger server port (default: `4001`)
- `TRIDENT_LEDGER_BASE_URL` - Ledger base URL (default: `http://localhost:4001`)

## CORS Configuration

Backend services (API and Ledger) automatically allow the following origins in development:

- `http://localhost:8080` - Canonical UI port
- `http://localhost:3000` - Next.js web port (deprecated)
- `http://localhost:5173` - Vite default port

## Docker Compose

The `docker-compose.yml` file uses canonical ports:

- API: `4000:4000`
- Ledger: `4001:4001`
- PostgreSQL: `5432:5432`

CORS origins include `http://localhost:8080` by default.

## E2E Tests

E2E tests use canonical defaults:

- UI test server: `8081` (to avoid conflicts with dev server on `8080`)
- API base URL: `http://localhost:4000` (via `VITE_TRIDENT_API_BASE_URL`)

## Migration Notes

### Removed Non-Canonical Ports

- ❌ `4100` - Previously used for ledger (now `4001`)
- ✅ `4001` - Canonical ledger port

### Removed Stale References

- All references to port `4100` have been removed or archived
- CORS configs updated to include canonical UI port `8080`
- Docker Compose updated to use canonical ports

## Verification Checklist

- [x] All services use canonical ports (API: 4000, Ledger: 4001, UI: 8080)
- [x] UI `env.example` created with canonical defaults
- [x] CORS configs include canonical UI port (8080)
- [x] Docker Compose uses canonical ports
- [x] E2E tests use canonical defaults
- [x] Documentation updated to reflect canonical ports
- [x] No references to non-canonical ports (4100) in active code

## Quick Start

**Zero-config local development:**

```bash
# Terminal 1: Ledger (port 4001)
pnpm --filter @trident/ledger dev

# Terminal 2: API (port 4000)
pnpm --filter @trident/api dev

# Terminal 3: UI (port 8080)
pnpm --filter @trident/ui dev
```

The UI automatically connects to:
- API: `http://localhost:4000`
- Ledger: `http://localhost:4001`

**No manual port configuration required!**
