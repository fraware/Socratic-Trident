# Comprehensive Testing Guide

This document provides a systematic approach to test all components and validate deployment readiness for Socratic Trident releases.

## Overview

The testing strategy is organized into 12 phases covering:
- Pre-flight checks (environment, tools, repository state)
- Unit and integration tests (all code-level tests)
- Build and package tests (Docker images)
- Deployment stack tests (Docker Compose)
- End-to-end tests (full workflows)
- Operational procedure tests (backup, restore, rotation)
- Documentation and compliance tests
- Gate script validation
- Failure scenario tests
- Integration and compatibility tests
- Performance tests
- Final validation

## Quick Start

For a complete test run, use the master test script:

```bash
./scripts/test/all.sh
```

This runs all test phases in sequence:
1. Pre-flight checks (environment, tools, repository state)
2. Basic release gates (verify_rc.sh)
3. Pilot deployment gates (pilot_gate.sh)
4. Operational procedure tests (backup, restore, rotation)
5. Documentation validation
6. Security checklist

All phases must pass for deployment readiness.

**Skip specific phases** (if needed):
```bash
./scripts/test/all.sh --skip-preflight    # Skip pre-flight checks
./scripts/test/all.sh --skip-operational  # Skip operational tests
./scripts/test/all.sh --skip-docs         # Skip documentation validation
./scripts/test/all.sh --skip-security     # Skip security checklist
```

## Test Phases

### Phase 0: Pre-flight Checks

**Objective**: Ensure environment and repository are ready for testing

**Script**: `scripts/test/preflight-checks.sh`

**Automated checks**:
- Node.js version (20.x required)
- pnpm version (9.15.4 required)
- Docker and Docker Compose availability
- Git and curl availability
- System resources (disk space, memory)
- Repository state (clean working directory)
- No secrets in tracked files

**Manual commands** (if running checks individually):
```bash
# Verify tools
node --version        # Should be 20.x
pnpm --version       # Should be 9.15.4
docker --version
docker compose version  # or docker-compose --version
git --version
curl --version

# Check resources
df -h                 # Disk space
free -h               # Memory (Linux) or equivalent

# Verify repository state
git status
git log -1
```

**Expected**: All tools available, sufficient resources, clean repository state

### Phase 2: Unit and Integration Tests

**Objective**: Verify all code-level tests pass

**Commands**:
```bash
# Install dependencies
pnpm install

# Security audit
pnpm audit --audit-level=moderate

# Build
pnpm build

# Type check
pnpm typecheck

# Run all tests
pnpm test

# Schema validation
pnpm validate:schemas

# Contract tests
pnpm --filter @trident/spec test
```

**Test Suites**:
- Unit tests: All packages and apps
- Integration tests: API full flow, evidence strictness, synthesis styles, retrieval
- Contract tests: Schema compliance, UI path requirements, version headers
- Conformance tests: Cryptographic invariants via test vectors

**Expected**: All tests pass, no moderate+ security vulnerabilities

### Phase 3: Build and Package Tests

**Objective**: Verify Docker images build successfully

**Commands**:
```bash
# Build API image
docker build -f infra/docker/api/Dockerfile -t socratic-trident-api:test .

# Build Ledger image
docker build -f infra/docker/ledger/Dockerfile -t socratic-trident-ledger:test .

# Build UI image
docker build -f infra/docker/ui/Dockerfile -t socratic-trident-ui:test .

# Verify image contents
docker run --rm socratic-trident-api:test ls -la /app/dist
docker run --rm socratic-trident-ledger:test ls -la /app/dist
docker run --rm socratic-trident-ui:test ls -la /usr/share/nginx/html
```

**Expected**: All images build, contain expected artifacts, reasonable sizes

### Phase 4: Deployment Stack Tests

**Objective**: Verify Docker Compose stack works correctly

**Script**: `scripts/test/validate-compose-stack.sh` (validates configuration)

**Automated validation**:
```bash
# Validate compose stack configuration
./scripts/test/validate-compose-stack.sh
```

**Manual commands** (if running checks individually):
```bash
cd infra/compose

# Validate compose file
docker compose -f docker-compose.pilot.yml config

# Prepare environment
cp .env.pilot.example .env
# Edit .env with configuration

# Generate keys if needed
sudo ./infra/scripts/gen_keys_ed25519.sh | sudo tee -a /etc/socratic-trident/secrets.env

# Start stack
docker compose -f docker-compose.pilot.yml --env-file .env up -d --build

# Check status
docker compose -f docker-compose.pilot.yml ps

# Verify health
curl http://localhost/health
curl http://localhost/api/health
curl http://localhost/ledger/health
```

**Expected**: All services start and become healthy, health endpoints return 200 OK

### Phase 5: End-to-End Tests

**Objective**: Verify full workflows work correctly

**Commands**:
```bash
# Smoke E2E test (standalone)
pnpm smoke-e2e

# Smoke E2E test (against compose stack)
export TRIDENT_API_BASE_URL="http://localhost/v1"
export TRIDENT_LEDGER_BASE_URL="http://localhost/ledger/v1"
pnpm smoke-e2e

# UI E2E tests (mock mode)
pnpm test:e2e:mock

# UI E2E tests (real API mode)
export E2E_REAL_API=true
pnpm test:e2e:real
```

**Expected**: Full workflows complete, receipt verification passes, UI E2E tests pass

### Phase 6: Operational Procedure Tests

**Objective**: Verify backup, restore, and rotation procedures work

**Scripts**: 
- `scripts/test/test-backup-restore.sh` - Backup and restore procedures
- `scripts/test/test-key-rotation.sh` - Key rotation procedure
- `scripts/test/test-token-rotation.sh` - Token rotation procedure
- `scripts/test/test-failure-scenarios.sh` - Failure recovery tests
- `scripts/test/performance-baseline.sh` - Performance baselines

**Automated tests** (require compose stack running):
```bash
# Run all operational tests
./scripts/test/test-backup-restore.sh
./scripts/test/test-key-rotation.sh
./scripts/test/test-token-rotation.sh
./scripts/test/test-failure-scenarios.sh
./scripts/test/performance-baseline.sh
```

**Manual Backup Test**:
```bash
# Create test data (create session via API)
curl -X POST http://localhost/v1/sessions -H "Content-Type: application/json" -d '{"query": "Test query"}'

# Run backup
sudo ./infra/scripts/backup.sh /tmp/test-backup-$(date +%Y%m%d-%H%M%S)

# Verify backup files
ls -lh /tmp/test-backup-*/
```

**Restore Test**:
```bash
# Stop stack
docker compose -f infra/compose/docker-compose.pilot.yml down

# Run restore
sudo ./infra/scripts/restore.sh /tmp/test-backup-<timestamp>

# Verify data integrity
curl http://localhost/v1/sessions  # Should show restored session
```

**Key Rotation Test**:
```bash
# Backup current keys
sudo cp /etc/socratic-trident/secrets.env /tmp/keys-backup.env

# Generate new keys
sudo ./infra/scripts/gen_keys_ed25519.sh > /tmp/new-keys.txt

# Update secrets file
sudo nano /etc/socratic-trident/secrets.env

# Restart ledger
docker compose -f infra/compose/docker-compose.pilot.yml restart ledger

# Verify new keys in use
curl http://localhost/ledger/v1/sth | jq .public_key
```

**Token Rotation Test**:
```bash
# Set AUTH_ENABLED=true and AUTH_TOKENS=old-token-1,old-token-2
# Restart API
# Test with old tokens (should work)
# Update AUTH_TOKENS=old-token-1,old-token-2,new-token-1,new-token-2
# Restart API
# Test with new token (should work)
# Update AUTH_TOKENS=new-token-1,new-token-2
# Restart API
# Test with old token (should fail), new token (should work)
```

**Expected**: All operational procedures work correctly

### Phase 7: Documentation and Compliance Tests

**Objective**: Verify documentation accuracy and security compliance

**Scripts**:
- `scripts/test/validate-documentation.sh` - Documentation validation
- `scripts/test/security-checklist.sh` - Security compliance checks

**Automated tests**:
```bash
# Validate documentation
./scripts/test/validate-documentation.sh

# Security checklist
./scripts/test/security-checklist.sh
```

**Manual Documentation Tests**:
- Execute commands from `docs/PILOT_OPERATOR_RUNBOOK.md`
- Execute commands from `docs/KEY_MANAGEMENT.md`
- Execute commands from `docs/TLS_PILOT_VM.md`
- Verify all file paths are correct
- Verify all service names match compose file

**Manual Security Tests**:
```bash
# Verify .gitignore excludes secrets
grep -E "secrets|keys|\.env" .gitignore

# Search for hardcoded secrets
git grep -i "password\|secret\|key" -- "*.ts" "*.tsx" "*.js" "*.json" | grep -v "test\|example\|dev_"

# Test production gating
# Set NODE_ENV=production, use dev keys - should reject
# Set NODE_ENV=production, missing keys - should fail fast
```

**Expected**: Documentation is accurate, no secrets in code, production gating works

### Phase 8: Gate Script Validation

**Objective**: Verify gate scripts work correctly

**Commands**:
```bash
# Basic release gate
./scripts/release/verify_rc.sh

# Pilot deployment gate
./scripts/release/pilot_gate.sh

# Master test script (runs both)
./scripts/test/all.sh
```

**Expected**: All gate scripts pass, exit codes are correct

### Phase 9: Failure Scenario Tests

**Objective**: Verify system handles failures gracefully

**Service Failure Tests**:
```bash
# Stop API, verify health fails, restart, verify recovers
docker compose -f infra/compose/docker-compose.pilot.yml stop api
curl http://localhost/api/health  # Should fail
docker compose -f infra/compose/docker-compose.pilot.yml start api
curl http://localhost/api/health  # Should succeed
```

**Configuration Error Tests**:
```bash
# Remove DATABASE_URL, restart API - should fail with clear error
# Set invalid DATABASE_URL format - should fail with format error
# Set dev keys in production - should reject
```

**Expected**: Services fail fast with clear errors, recover after fixes

### Phase 10: Integration and Compatibility Tests

**Objective**: Verify services work together correctly

**Cross-Service Tests**:
```bash
# Full workflow via compose stack
curl -X POST http://localhost/v1/sessions -d '{"query": "Test"}'
# ... complete workflow

# Request ID propagation
curl -H "X-Request-ID: test-123" http://localhost/v1/health -v
# Verify X-Request-ID in response

# Database migration test
# Start fresh database, start API with RUN_MIGRATIONS=true
# Verify migrations applied
```

**Expected**: Full workflow works, request IDs propagate, migrations work

### Phase 11: Performance Tests

**Objective**: Establish performance baselines

**Script**: `scripts/test/performance-baseline.sh`

**Automated test** (require compose stack running):
```bash
./scripts/test/performance-baseline.sh
```

**Manual Commands**:
```bash
# Measure response times
time curl http://localhost/api/health
time curl -X POST http://localhost/v1/sessions -d '{"query": "Test"}'

# Monitor resources
docker stats

# Concurrent requests
for i in {1..10}; do curl http://localhost/api/health & done; wait
```

**Expected**: Response times are acceptable, resource usage is reasonable

### Phase 12: Final Validation

**Objective**: Complete final checks before release

**Commands**:
```bash
# Run both gate scripts
./scripts/release/verify_rc.sh
./scripts/release/pilot_gate.sh

# Manual verification
# - UI loads in browser
# - Can create session and run debate
# - Receipt verification works
# - Export functionality works
```

**Expected**: All gates pass, manual verification confirms everything works

## Test Execution Strategies

### Full Test Run

Run all phases in sequence:

```bash
# Automated phases (1-8)
./scripts/test/all.sh

# Manual phases (9-12)
# Follow instructions in each phase section
```

### Incremental Testing

Test individual components:

```bash
# Unit tests only
pnpm test

# Integration tests only
pnpm --filter @trident/api test:integration

# Docker builds only
docker build -f infra/docker/api/Dockerfile -t socratic-trident-api:test .

# Compose stack only
cd infra/compose && docker compose -f docker-compose.pilot.yml up -d
```

### CI/CD Integration

The gate scripts are designed for CI/CD:

```yaml
# Example GitHub Actions workflow
- name: Run Release Gates
  run: ./scripts/release/verify_rc.sh

- name: Run Pilot Gates
  run: ./scripts/release/pilot_gate.sh
```

## Troubleshooting

### Tests Fail

1. **Check logs**: Review service logs for errors
2. **Verify environment**: Ensure all required tools are installed
3. **Check resources**: Verify sufficient disk space and memory
4. **Review configuration**: Check `.env` file is correct
5. **Clean state**: Try `docker compose down -v` and restart

### Docker Builds Fail

1. **Check Docker daemon**: `docker info`
2. **Check disk space**: `df -h`
3. **Review Dockerfile**: Verify paths are correct
4. **Check build context**: Ensure running from repository root

### Compose Stack Fails

1. **Check compose file**: `docker compose -f docker-compose.pilot.yml config`
2. **Check environment**: Verify `.env` file exists and is correct
3. **Check logs**: `docker compose logs`
4. **Check health**: `docker compose ps`
5. **Verify ports**: Ensure ports 80, 443 are available

### Smoke E2E Fails

1. **Check services running**: `docker compose ps`
2. **Check health endpoints**: `curl http://localhost/api/health`
3. **Check URLs**: Verify `TRIDENT_API_BASE_URL` and `TRIDENT_LEDGER_BASE_URL` are correct
4. **Check verifier**: Ensure `st-verify` CLI is built: `pnpm --filter @trident/verifier build`

## Success Criteria

All tests must pass for deployment readiness:

- All unit tests pass
- All integration tests pass
- All contract tests pass
- All conformance tests pass
- All Docker images build successfully
- Compose stack starts and all services are healthy
- Smoke E2E test passes with receipt verification
- UI E2E tests pass (mock mode)
- Backup and restore procedures work
- Key rotation procedure works
- Environment validation works correctly
- Both gate scripts pass
- Documentation is accurate and executable
- No secrets in code
- Production gating works correctly

## Related Documentation

- `docs/PILOT_OPERATOR_RUNBOOK.md`: Operational procedures
- `docs/KEY_MANAGEMENT.md`: Key generation and management
- `docs/TLS_PILOT_VM.md`: TLS configuration
- `RELEASE_NOTES_v0.1.0.md`: Release checklist and procedures
- `scripts/release/verify_rc.sh`: Basic release gates
- `scripts/release/pilot_gate.sh`: Pilot deployment gates
