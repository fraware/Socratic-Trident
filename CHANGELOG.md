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

- Core infrastructure for transparency-first debate system
- Cryptographic primitives (JCS canonicalization, SHA-256, Merkle trees, Ed25519)
- Verifier library and CLI tool (`st-verify`)
- Ledger service for transparency log (v0)
- API orchestrator with Session → Inquiry → Debate → Receipt workflow
- UI application with complete workflow and verification
- Debate engine with position generation, evidence discipline, synthesis styles
- Evidence pack builder with Tavily Search API integration
- Model provider abstraction (OpenAI, Anthropic, Stub)
- Judge scoring system
- TSE evaluation harness
- PostgreSQL-backed session persistence
- Pilot safety features (structured logging, metrics, rate limiting, Bearer token auth)
- E2E tests with Playwright (mock and real modes)
- CI/CD pipeline with GitHub Actions

### Known Limitations

- No production deployment configuration (pilot uses Docker Compose)
- Transparency log service (v0) - public ledger with mirroring/checkpoint distribution planned for future versions
- Stub mode uses `StubProvider` (set `USE_REAL_MODELS=false`); real models require API keys
- Argument graph construction is simplified
- Tournament selection for position ranking not implemented
- Multi-round debates may not be fully productized; treat as experimental unless explicitly validated in your deployment
- Evidence ranking uses basic confidence scores from Tavily
- Advanced monitoring/observability stack not implemented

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
- Real model providers require API keys; set `USE_REAL_MODELS=false` to force stub mode
- Argument graph construction is simplified (full support/attack edge tracking not complete)
- Tournament selection (pairwise judge comparisons) not implemented
- Multi-round debates may not be fully productized; treat as experimental unless explicitly validated in your deployment
- Evidence ranking uses basic confidence scores (no advanced relevance scoring)
- Advanced monitoring/observability stack not implemented (basic metrics endpoint only)
- Next.js shell (`apps/web`) exists but no UI logic implemented
