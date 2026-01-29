# Release Notes: v0.1.0-rc.1

**Release Date**: January 2026  
**Release Candidate**: v0.1.0-rc.1

## Scope

This release candidate includes the core functionality of Socratic Trident, a transparency-first system for generating verifiable, source-backed arguments with default dissent.

### Included Components

**Core Infrastructure:**
- Monorepo structure with pnpm workspaces and Turborepo
- Cryptographic primitives library (`packages/canonical`): JCS canonicalization (RFC8785 subset), SHA-256 hashing, Merkle tree operations, Ed25519 signatures
- Verifier library and CLI (`packages/verifier`): Independent verification of receipts, disclosed leaves, and revision chains
- Invariants specification with frozen leaf ordering

**Services:**
- **Ledger Service** (`apps/ledger`): File-backed transparency log with STH generation, inclusion proofs, consistency proofs, Ed25519 signing
- **API Orchestrator** (`apps/api`): Complete Session → Inquiry → Debate → Receipt workflow with bundle assembly, commitment computation, and ledger submission
- **UI Application** (`apps/ui`): Full Vite + React frontend with complete workflow, MSW integration, E2E tests, accessibility features

**Debate Engine:**
- Model provider abstraction supporting OpenAI (Structured Outputs), Anthropic (tool use), and Stub (testing)
- Position generation for multiple stances (PROPONENT, DEVILS_ADVOCATE, etc.)
- Schema validation with repair loop (max 2 retries)
- Evidence discipline enforcement with three modes (`log_only`, `warn`, `hard_fail`)
- Synthesis generation with three style variants (`minimal`, `detailed`, `crux_focused`)
- LLM-generated contextual inquiry questions (with stub fallback)
- Argument graph construction (simplified)

**Evidence Management:**
- Evidence pack builder with provided, retrieved, and decoy evidence
- SearchRetriever with Tavily Search API integration
- In-memory caching (5-minute TTL) and rate limiting
- Deterministic ordering and full provenance tracking

**Additional Features:**
- Judge scoring system for debate outputs
- TSE evaluation harness (Python-based)
- PostgreSQL-backed session persistence with Prisma ORM
- Pilot safety features: structured logging with request IDs, metrics endpoint (`/metrics`), rate limiting, Bearer token authentication
- Export functionality: bundle, receipt, HTML, TXT, manifest formats
- Comprehensive test suite: conformance tests, contract tests, integration tests, E2E tests (mock and real modes)
- CI/CD pipeline with GitHub Actions

### What Works End-to-End

1. Session creation → Inquiry (LLM-generated contextual questions when `USE_REAL_MODELS=true`, stub fallback) → Debate (with real or stub models) → Bundle + Receipt generation
2. Bundle commitment computation (Merkle root + hash) and ledger submission
3. Independent verification via `st-verify` CLI tool
4. UI workflow with complete session management, inquiry, debate results display, and verification
5. Evidence discipline enforcement with configurable strictness
6. Evidence retrieval via Tavily Search API (when `TAVILY_API_KEY` set) with caching and rate limiting
7. Synthesis style variants producing different output structures
8. All conformance tests pass (cryptographic invariants verified)
9. Persistent sessions with PostgreSQL (survives API restarts)
10. API contract formalized with OpenAPI spec and contract tests

## Known Limitations

**Deployment:**
- **No production deployment configuration existed previously; pilot uses Docker Compose**
- No Docker/Kubernetes production deployment configurations
- Docker Compose available for local development only

**Transparency Log:**
- Current implementation is a transparency log service (v0), not yet a "public ledger"
- Public ledger with mirroring + checkpoint distribution planned for future versions

**Model Integration:**
- Real model providers (OpenAI, Anthropic) require `USE_REAL_MODELS=true` flag and API keys
- Default mode uses `StubProvider` which returns mock JSON responses (useful for testing without API costs)
- Structured Outputs support implemented but repair loops may still occur

**Debate Features:**
- Argument graph construction is simplified (full support/attack edge tracking not complete)
- Tournament selection (pairwise judge comparisons) not implemented (uses simplified scorecard)
- Multi-round debates not supported (single round only)
- Cross-critique rounds (Round 1.5) not implemented

**Evidence & Retrieval:**
- Evidence ranking uses basic confidence scores from Tavily (no advanced relevance scoring)
- Only Tavily Search API implemented (no SerpAPI, academic search APIs like arXiv, PubMed)

**Evaluation:**
- Expected Update Contract (EUC) validation not implemented in TSE harness
- Per-style metrics available in reports but EUC validation missing

**Monitoring:**
- Basic metrics endpoint exists (`/metrics`)
- No full observability stack (Prometheus, Grafana, etc.)

**Frontend:**
- Next.js shell (`apps/web`) exists but no UI logic implemented

## Deployment Summary

**Local Development:**
See [docs/RUNBOOK.md](docs/RUNBOOK.md) for complete local development setup instructions.

**Pilot Deployment:**

The pilot deployment uses **Docker Compose on a single VM** with a complete stack including PostgreSQL, Ledger, API, UI, and Caddy reverse proxy. This is a single-machine deployment suitable for pilot testing and small-scale production use.

**Architecture:**
- Single VM hosting all services
- Docker Compose orchestrates all containers
- Caddy reverse proxy handles TLS termination
- Persistent volumes for PostgreSQL and ledger data

See [docs/DEPLOY_PILOT.md](docs/DEPLOY_PILOT.md) for complete pilot deployment instructions.

**Quick Start:**
```bash
# 1. Navigate to compose directory
cd infra/compose

# 2. Configure environment
cp .env.pilot.example .env
# Edit .env with your configuration (see below)

# 3. Generate ledger keys (first time only)
sudo ./infra/scripts/gen_keys_ed25519.sh | sudo tee -a /etc/socratic-trident/secrets.env
sudo chmod 600 /etc/socratic-trident/secrets.env

# 4. Deploy stack
./infra/scripts/pilot_up.sh

# Or manually:
docker compose -f docker-compose.pilot.yml --env-file .env up -d --build
```

**Required Environment Variables:**
- `DATABASE_URL`: PostgreSQL connection string (e.g., `postgresql://trident:password@postgres:5432/trident`)
- `ALLOWED_ORIGINS`: Comma-separated CORS origins (e.g., `https://yourdomain.com` or `http://localhost`)
- `LEDGER_PUBKEY_ED25519`: Ed25519 public key (base64url-encoded)
- `LEDGER_SECRETKEY_ED25519`: Ed25519 secret key (base64url-encoded)
- `AUTH_TOKENS`: Comma-separated Bearer tokens (if `AUTH_ENABLED=true`)

**Full Documentation:**
- [docs/PILOT_OPERATOR_RUNBOOK.md](docs/PILOT_OPERATOR_RUNBOOK.md): Complete operator guide
- [docs/KEY_MANAGEMENT.md](docs/KEY_MANAGEMENT.md): Key generation and management
- [docs/TLS_PILOT_VM.md](docs/TLS_PILOT_VM.md): TLS/HTTPS configuration
- `infra/compose/.env.pilot.example`: Environment variable reference

**Production Deployment:**
Production deployment documentation will be added in a future release. Current pilot deployments use Docker Compose.

## Rollback Procedure

### Artifacts to Revert

If a rollback is necessary, revert the following:

1. **Git Tag**: Delete the release tag if created
   ```bash
   git tag -d v0.1.0-rc.1
   git push origin :refs/tags/v0.1.0-rc.1  # If already pushed
   ```

2. **Git Commit**: Revert the release commit if needed
   ```bash
   git revert <release-commit-hash>
   ```

3. **Docker Images**: If Docker images were built and pushed
   - Identify the image tags/versions used
   - Revert to previous image versions in deployment configuration
   - For Docker Compose: Update `docker-compose.yml` to use previous image tags or rebuild from previous commit

### Database Rollback

**If database migrations were run:**
- Review migration files in `packages/db/prisma/migrations/`
- Identify migrations added in this release
- Use Prisma migration rollback if needed:
  ```bash
  # WARNING: Only if migrations are reversible
  pnpm db:migrate:reset  # Development only - destroys data
  ```
- For production: Create and run a new migration to reverse schema changes if necessary

**Note**: Prisma migrations are generally forward-only. Rollback requires creating new migrations to reverse changes.

### Service Rollback

1. **Stop current services:**
   ```bash
   docker-compose down
   # Or stop individual services
   ```

2. **Revert to previous code version:**
   ```bash
   git checkout <previous-commit-hash>
   pnpm install
   pnpm build
   ```

3. **Restart services:**
   ```bash
   docker-compose up -d
   # Or start services individually
   ```

### Verification After Rollback

1. Verify services are running:
   ```bash
   curl http://localhost:4000/health
   curl http://localhost:4001/health
   ```

2. Run smoke test:
   ```bash
   pnpm smoke-e2e
   ```

3. Verify database schema matches previous version:
   ```bash
   pnpm db:studio  # Check schema visually
   ```

## Tag Instructions

**After all release checks pass**, create the release tag. The process is deterministic - no manual guesswork required.

### Deterministic Tagging Process

1. **Run verification gates:**
   ```bash
   # Basic gates (build, test, smoke)
   ./scripts/release/verify_rc.sh
   
   # Pilot deployment gates (Docker builds, compose stack, E2E with receipt verification)
   ./scripts/release/pilot_gate.sh
   ```

2. **Verify all gates passed:**
   - Both scripts exit with code 0
   - All health checks pass
   - Receipt verification succeeds
   - No errors in logs

3. **Create the tag:**
   ```bash
   # Ensure you're on the correct commit
   git checkout <release-commit-hash>
   
   # Create annotated tag
   git tag -a v0.1.0-rc.1 -m "Release candidate v0.1.0-rc.1"
   
   # Verify tag
   git show v0.1.0-rc.1
   
   # Push tag to remote (if ready)
   git push origin v0.1.0-rc.1
   ```

**No manual guesswork:** If both gate scripts pass, the release is ready for tagging. The scripts validate:
- Code builds and tests pass
- Docker images build successfully
- Compose stack starts and services are healthy
- End-to-end workflow works with receipt verification

**Pre-tag Verification:**
- Run `scripts/release/verify_rc.sh` (or equivalent) on a clean clone
- Run `scripts/release/pilot_gate.sh` to validate pilot deployment readiness
- Ensure `pnpm install && pnpm build && pnpm test && pnpm smoke-e2e` passes
- Review all changes in the release commit
- Verify CHANGELOG.md and RELEASE_NOTES_v0.1.0.md are accurate

**Pilot Gate Validation:**
The pilot gate script (`scripts/release/pilot_gate.sh`) validates:
1. Local build and test gates
2. Docker image builds for api/ledger/ui
3. Compose stack startup and health checks
4. End-to-end smoke test with receipt verification

Run on a fresh VM or CI runner:
```bash
./scripts/release/pilot_gate.sh
```

All gates must pass before tagging the release candidate.

## Build and Test Verification

**From a clean clone:**
```bash
git clone <repo-url>
cd Socratic-Trident
pnpm install
pnpm build
pnpm test
pnpm smoke-e2e
```

All commands must pass for the release candidate to be considered valid.

**Pilot Deployment Validation:**
```bash
# Run pilot gate (validates Docker builds, compose stack, E2E with receipt verification)
./scripts/release/pilot_gate.sh
```

The pilot gate script validates the complete pilot deployment stack including Docker image builds, compose stack startup, and end-to-end testing with receipt verification.

See [docs/RUNBOOK.md](docs/RUNBOOK.md) for detailed testing instructions and troubleshooting.

## Tag and Artifact Naming Conventions

### Git Tags

**Format:** `v<major>.<minor>.<patch>-rc.<number>`

**Examples:**
- `v0.1.0-rc.1`: First release candidate for v0.1.0
- `v0.1.0-rc.2`: Second release candidate (if rc.1 has issues)
- `v0.1.0`: Final release (after rc candidates)

**Tagging Command:**
```bash
git tag -a v0.1.0-rc.1 -m "Release candidate v0.1.0-rc.1"
git push origin v0.1.0-rc.1
```

### Docker Image Tags

**Format:** `<service-name>:<version>` or `<service-name>:<version>-<commit-short>`

**Examples:**
- `socratic-trident-api:v0.1.0-rc.1`
- `socratic-trident-ledger:v0.1.0-rc.1`
- `socratic-trident-ui:v0.1.0-rc.1`
- `socratic-trident-api:v0.1.0-rc.1-a1b2c3d` (with commit hash)

**Build Commands:**
```bash
# Build with version tag
docker build -f infra/docker/api/Dockerfile -t socratic-trident-api:v0.1.0-rc.1 .
docker build -f infra/docker/ledger/Dockerfile -t socratic-trident-ledger:v0.1.0-rc.1 .
docker build -f infra/docker/ui/Dockerfile -t socratic-trident-ui:v0.1.0-rc.1 .
```

**Docker Compose Usage:**
Update `infra/compose/docker-compose.pilot.yml` to use tagged images:
```yaml
api:
  image: socratic-trident-api:v0.1.0-rc.1
  # ... or use build context for local builds
ledger:
  image: socratic-trident-ledger:v0.1.0-rc.1
ui:
  image: socratic-trident-ui:v0.1.0-rc.1
```

### Configuration Versions

**Schema Versions:**
- Bundle schema: `bundle.v1` (defined in `packages/spec/`)
- Receipt schema: `receipt.v1` (defined in `packages/spec/`)
- API contract: Versioned via OpenAPI spec (`packages/spec/openapi.yaml`)

**API Version Headers:**
- `X-API-Version`: API version (e.g., `v0.1.0-rc.1`)
- `X-Schemas-Version`: Schema version (e.g., `bundle.v1,receipt.v1`)

**Environment Variable Versions:**
- No explicit versioning for `.env` files
- Use `.env.pilot.example` as the canonical template
- Document breaking changes in release notes

## Known Operational Risks

### Pilot Deployment Risks

**1. Database Migration Failures**
- **Risk:** Database migrations may fail during API startup if schema changes are incompatible
- **Mitigation:** 
  - Test migrations on staging environment first
  - Backup database before deployment
  - Set `RUN_MIGRATIONS=false` to skip migrations if needed (manual migration required)
  - See [docs/PILOT_OPERATOR_RUNBOOK.md](docs/PILOT_OPERATOR_RUNBOOK.md) for rollback procedures

**2. Ledger Key Loss**
- **Risk:** Loss of Ed25519 secret keys results in inability to sign new STHs
- **Mitigation:**
  - Store keys securely in `/etc/socratic-trident/secrets.env` with `600` permissions
  - Backup keys securely (encrypted, offsite)
  - Document key rotation procedures
  - See [docs/KEY_MANAGEMENT.md](docs/KEY_MANAGEMENT.md) for key management

**3. Volume Data Loss**
- **Risk:** Docker volume data (PostgreSQL, Ledger log) may be lost if volumes are deleted
- **Mitigation:**
  - Use named volumes (not bind mounts) for persistence
  - Regular backups via `infra/scripts/backup.sh`
  - Test restore procedures
  - See [docs/PILOT_OPERATOR_RUNBOOK.md](docs/PILOT_OPERATOR_RUNBOOK.md) for backup/restore

**4. Service Startup Failures**
- **Risk:** Services may fail to start due to missing environment variables or configuration errors
- **Mitigation:**
  - Environment validation runs before port binding (fails fast)
  - Check service logs: `docker compose -f infra/compose/docker-compose.pilot.yml logs <service>`
  - Verify health endpoints after startup
  - See [docs/PILOT_OPERATOR_RUNBOOK.md](docs/PILOT_OPERATOR_RUNBOOK.md) for troubleshooting

**5. Receipt Verification Failures**
- **Risk:** Receipt verification may fail if cryptographic primitives or ledger state is inconsistent
- **Mitigation:**
  - Run pilot gate script before release (`scripts/release/pilot_gate.sh`)
  - Verify receipts in staging environment
  - Check ledger STH consistency
  - See [docs/VERIFIER_AUDIT.md](docs/VERIFIER_AUDIT.md) for verification details

**6. TLS Certificate Issues**
- **Risk:** TLS certificate renewal failures may cause service interruption
- **Mitigation:**
  - Use Caddy for automatic TLS (recommended)
  - Monitor certificate expiry
  - Test certificate renewal in staging
  - See [docs/TLS_PILOT_VM.md](docs/TLS_PILOT_VM.md) for TLS configuration

**7. Resource Exhaustion**
- **Risk:** Services may exhaust CPU, memory, or disk resources under load
- **Mitigation:**
  - Monitor resource usage: `docker stats`
  - Set resource limits in compose file if needed
  - Monitor disk space for volumes
  - Scale services horizontally if needed (future enhancement)

**8. Network Connectivity Issues**
- **Risk:** Services may fail to communicate due to network configuration
- **Mitigation:**
  - Verify Docker network: `docker network inspect trident_net`
  - Check service DNS resolution (use service names, not IPs)
  - Verify port bindings and firewall rules
  - Test internal service communication

### General Risks

**1. Breaking Changes**
- **Risk:** Schema or API changes may break existing clients
- **Mitigation:**
  - Version schemas and APIs
  - Document breaking changes in release notes
  - Provide migration guides
  - Maintain backward compatibility where possible

**2. Security Vulnerabilities**
- **Risk:** Dependencies or code may contain security vulnerabilities
- **Mitigation:**
  - Regular dependency updates
  - Security audits
  - Follow security best practices (see [docs/SECURITY.md](docs/SECURITY.md))
  - Monitor security advisories

**3. Data Loss or Corruption**
- **Risk:** Database or ledger data may be lost or corrupted
- **Mitigation:**
  - Regular backups
  - Test restore procedures
  - Use transactional operations where possible
  - Monitor data integrity

**4. Performance Degradation**
- **Risk:** System performance may degrade under load
- **Mitigation:**
  - Load testing
  - Performance monitoring
  - Resource optimization
  - Caching strategies

## Release Checklist

Before tagging `v0.1.0-rc.1`:

- [ ] Run `scripts/release/verify_rc.sh` - passes
- [ ] Run `scripts/release/pilot_gate.sh` - passes
- [ ] Review CHANGELOG.md - accurate and complete
- [ ] Review RELEASE_NOTES_v0.1.0.md - accurate and complete
- [ ] Verify all tests pass: `pnpm test`
- [ ] Verify smoke E2E passes: `pnpm smoke-e2e`
- [ ] Verify Docker images build successfully
- [ ] Verify compose stack starts and health checks pass
- [ ] Verify receipt verification works end-to-end
- [ ] Review known limitations and risks
- [ ] Document any breaking changes
- [ ] Update version numbers if needed
- [ ] Create release tag: `git tag -a v0.1.0-rc.1 -m "Release candidate v0.1.0-rc.1"`

## Support

For issues or questions:
- Review [docs/RUNBOOK.md](docs/RUNBOOK.md) for operational workflows
- Check [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) if it exists
- See [docs/SECURITY.md](docs/SECURITY.md) for security-related concerns
