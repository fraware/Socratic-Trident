# Test Scripts Documentation

This directory contains comprehensive test scripts for validating deployment readiness according to the testing plan.

## Master Test Runner

The main entry point is `all.sh`, which orchestrates all test phases:

```bash
./scripts/test/all.sh
```

### Options

- `--skip-preflight`: Skip pre-flight checks
- `--skip-operational`: Skip operational procedure tests (backup, restore, rotation)
- `--skip-docs`: Skip documentation validation
- `--skip-security`: Skip security checklist

### Environment Variables

- `SKIP_PREFLIGHT`: Skip pre-flight checks (default: false)
- `SKIP_OPERATIONAL`: Skip operational procedure tests (default: false)
- `SKIP_DOCS`: Skip documentation validation (default: false)
- `SKIP_SECURITY`: Skip security checklist (default: false)

## Test Scripts

### Pre-flight Checks

**`preflight-checks.sh`**: Validates environment, tools, and repository state
- Checks Node.js, pnpm, Docker, git, curl versions
- Verifies disk space and memory
- Validates repository state and checks for secrets in code

### Environment Validation

**`validate-env.sh [path/to/.env]`**: Validates environment variables
- Checks required variables for production mode
- Validates URL formats, base64url keys, comma-separated lists
- Rejects dev keys in production
- Validates conditional requirements (e.g., AUTH_TOKENS when AUTH_ENABLED=true)

### Operational Procedure Tests

These tests require the compose stack to be running:

**`test-backup-restore.sh`**: Tests backup and restore procedures
- Creates test data
- Runs backup script
- Verifies backup files created
- Tests restore procedure (may require manual confirmation)

**`test-key-rotation.sh`**: Tests Ed25519 key rotation
- Captures current keys and STH
- Generates new keys
- Provides instructions for manual key update
- Verifies key rotation process

**`test-token-rotation.sh`**: Tests AUTH_TOKENS rotation
- Enables authentication
- Tests old tokens
- Adds new tokens (zero downtime)
- Tests new tokens
- Removes old tokens
- Verifies old tokens rejected

**`test-failure-scenarios.sh`**: Tests service failure recovery
- API service failure recovery
- Ledger service failure recovery
- Database failure recovery
- Caddy failure recovery
- Configuration error handling

### Performance Tests

**`performance-baseline.sh`**: Establishes performance baselines
- Measures health check response times
- Measures API operation response times
- Measures Ledger operation response times
- Monitors resource usage
- Tests concurrent requests

### Documentation Validation

**`validate-documentation.sh`**: Validates documentation accuracy
- Tests commands from PILOT_OPERATOR_RUNBOOK.md
- Validates KEY_MANAGEMENT.md commands
- Validates TLS_PILOT_VM.md paths
- Validates RELEASE_NOTES_v0.1.0.md commands
- Validates README.md quick start commands

### Security Checklist

**`security-checklist.sh`**: Automated security validation
- Checks for hardcoded secrets in code
- Verifies .gitignore excludes secrets
- Checks TLS configuration
- Verifies authentication configuration
- Checks rate limiting configuration
- Verifies CORS configuration
- Checks for dev keys in production code
- Checks security headers
- Checks Docker security
- Checks secrets management

### Deployment Validation

**`validate-deployment.sh [base_url]`**: Post-deployment validation
- Checks health endpoints
- Validates TLS certificates
- Tests API endpoints
- Tests Ledger endpoints
- Checks UI accessibility
- Tests full workflow
- Checks CORS headers
- Tests authentication (if enabled)

### Diagnostic Scripts

**`check-api-env.sh`**: Diagnostic script for API container environment
- Checks container status
- Shows environment variables
- Shows .env file contents
- Shows docker-compose configuration
- Shows container logs

## Test Phases

The comprehensive test plan includes 12 phases:

1. **Pre-flight Checks**: Environment and repository validation
2. **Unit and Integration Tests**: All code-level tests (via `verify_rc.sh`)
3. **Build and Package Tests**: Docker image builds (via `pilot_gate.sh`)
4. **Deployment Stack Tests**: Compose validation (via `pilot_gate.sh`)
5. **End-to-End Tests**: Smoke E2E test (via `verify_rc.sh` and `pilot_gate.sh`)
6. **Operational Procedure Tests**: Backup, restore, rotation (separate scripts)
7. **Documentation and Compliance Tests**: Documentation validation, security checklist
8. **Gate Script Validation**: `verify_rc.sh` and `pilot_gate.sh` execution
9. **Failure Scenario Tests**: Service recovery tests
10. **Integration and Compatibility Tests**: Schema validation, contract tests
11. **Performance Tests**: Performance baselines
12. **Final Validation**: Complete gate run

## Usage Examples

### Full Test Run

```bash
# Run all tests
./scripts/test/all.sh
```

### Skip Optional Tests

```bash
# Skip operational tests (require running compose stack)
./scripts/test/all.sh --skip-operational
```

### Individual Test Scripts

```bash
# Pre-flight checks only
./scripts/test/preflight-checks.sh

# Validate environment
./scripts/test/validate-env.sh infra/compose/.env

# Test backup/restore (requires compose stack)
cd infra/compose && docker compose -f docker-compose.pilot.yml up -d
cd ../..
./scripts/test/test-backup-restore.sh

# Performance baseline (requires compose stack)
./scripts/test/performance-baseline.sh

# Security checklist
./scripts/test/security-checklist.sh

# Documentation validation
./scripts/test/validate-documentation.sh
```

## Prerequisites

### For All Tests

- Node.js 20.x
- pnpm 9.15.4
- Docker and Docker Compose
- Git
- curl

### For Operational Tests

- Compose stack running: `cd infra/compose && docker compose -f docker-compose.pilot.yml up -d`
- sudo access (for backup/restore scripts)

### For Performance Tests

- Compose stack running
- Sufficient system resources

## Integration with CI/CD

The test scripts are designed to work in CI/CD pipelines:

- `verify_rc.sh`: Runs in CI for every PR (unit tests, build, smoke E2E)
- `pilot_gate.sh`: Runs before deployment (Docker builds, compose stack, E2E)
- `all.sh`: Comprehensive test suite for release validation

## Manual Verification

After automated tests pass, complete manual verification:

1. Review service logs: `docker compose -f infra/compose/docker-compose.pilot.yml logs`
2. Verify UI loads in browser: Navigate to `http://localhost/`
3. Create session and run debate via UI
4. Verify receipt verification panel works
5. Test export functionality (bundle, receipt, HTML, TXT)
6. Test from different browsers if available

See `docs/TESTING.md` for complete manual verification checklist.
