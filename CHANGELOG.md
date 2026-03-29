# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- **API Container Architecture**: Simplified to use hoisted dependencies (`node-linker=hoisted`) with build-time Prisma client generation
  - Prisma client is now generated at build time in the builder stage, not at runtime
  - Removed complex symlink management for pnpm store resolution
  - Entrypoint script simplified to verification-only (no runtime generation)
  - Improved reliability and faster container startup

### Added

- No entries.

### Known Limitations

- No entries.

## [0.1.0] - 2026-01-27

### Added

- Initial release candidate (v0.1.0-rc.1)
- Complete end-to-end workflow: session creation → inquiry → debate → verification
- Cryptographic receipt generation and independent verification
- Bundle assembly with Merkle tree commitment
- Ledger service with STH (Signed Tree Head) generation
- UI with full workflow support and accessibility features
- Evidence discipline enforcement with configurable strictness
- Synthesis style variants (minimal, detailed, crux_focused)
- LLM-generated contextual inquiry questions (with stub fallback)
- Evidence retrieval via Tavily Search API
- Conformance tests with immutable test vectors
- Contract tests for API/UI schema validation
- Export functionality (bundle, receipt, HTML, TXT formats)
- Mock Service Worker integration for offline development
- Database migrations with Prisma
- Docker Compose setup for local development

### Known Limitations

- No production deployment configuration existed previously; pilot uses Docker Compose
- Transparency log service (v0) - not yet a public ledger with mirroring/checkpoint distribution
- Real model providers require explicit `USE_REAL_MODELS=true` flag and API keys
- Argument graph construction is simplified (full support/attack edge tracking not complete)
- Tournament selection (pairwise judge comparisons) not implemented
- Multi-round debates not supported (single round only)
- Evidence ranking uses basic confidence scores (no advanced relevance scoring)
- Advanced monitoring/observability stack not implemented (basic metrics endpoint only)
- Next.js shell (`apps/web`) exists but no UI logic implemented
