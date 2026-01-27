# Deprecated: Next.js Shell (v0)

**Status**: Deprecated for v0  
**Date**: 2026-01-15  
**Reason**: Minimal skeleton implementation; canonical UI is `apps/ui` (Vite + React)

## Current State

The `apps/web` directory contains a minimal Next.js shell with:
- Basic `app/layout.tsx` and `app/page.tsx`
- Configuration for API/Ledger base URLs
- No functional UI logic implemented

## Decision

Per ADR-001, `apps/web` is **deprecated for v0** and kept as a placeholder for future Next.js-based deployment.

## Future Migration Path

If Next.js is needed in the future:
1. Migrate components from `apps/ui` to `apps/web`, OR
2. Create a new Next.js app that imports from `apps/ui`

## Canonical UI Application

The active UI application is located at:
- **Path**: `apps/ui`
- **Package**: `@trident/ui`
- **Technology**: Vite 5.4.19 + React 18.3.1
- **Port**: `8080` (configurable via `PORT`)

See `apps/ui/README.md` for complete documentation.
