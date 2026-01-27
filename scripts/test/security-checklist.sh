#!/usr/bin/env bash
set -euo pipefail

# Security Checklist Script
# Automated security validation for deployment
#
# Usage:
#   ./scripts/test/security-checklist.sh

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

error() {
  echo -e "${RED}✗ ERROR: $1${NC}" >&2
  ERRORS=$((ERRORS + 1))
}

warn() {
  echo -e "${YELLOW}⚠ WARN: $1${NC}" >&2
  WARNINGS=$((WARNINGS + 1))
}

info() {
  echo -e "${GREEN}✓${NC} $1"
}

step() {
  echo -e "\n${BLUE}==>${NC} $1"
}

# Initialize counters
ERRORS=0
WARNINGS=0

# Get script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# Change to repo root
cd "$REPO_ROOT"

echo -e "${GREEN}=== Security Checklist ===${NC}\n"

# =============================================================================
# Step 1: Check for Hardcoded Secrets
# =============================================================================

step "Step 1: Checking for hardcoded secrets in code"

# Patterns to search for (excluding test files and examples)
SECRET_PATTERNS=(
  "password.*=.*['\"][^'\"]*['\"]"
  "secret.*=.*['\"][^'\"]*['\"]"
  "api[_-]?key.*=.*['\"][^'\"]*['\"]"
  "private[_-]?key.*=.*['\"][^'\"]*['\"]"
  "token.*=.*['\"][^'\"]*['\"]"
)

FOUND_SECRETS=0
for pattern in "${SECRET_PATTERNS[@]}"; do
  # Search in code files, excluding test files, examples, and node_modules
  results=$(git grep -iE "$pattern" -- "*.ts" "*.tsx" "*.js" "*.jsx" "*.json" 2>/dev/null | \
    grep -vE "(test|spec|example|dev_|mock|fixture|\.d\.ts)" || true)
  
  if [ -n "$results" ]; then
    while IFS= read -r line; do
      if [ -n "$line" ]; then
        # Skip if it's reading from environment variables (process.env, config, etc.)
        # This includes patterns like: process.env.KEY, config?.key, env.KEY, etc.
        if echo "$line" | grep -qiE "(process\.env|config\?\.|env\.|getenv|\.env\[|\.env\.|from.*env|import.*env|process\.env\.[A-Z_]+)"; then
          # Legitimate - reading from environment
          continue
        fi
        # Skip if it's using || or ?? operators with env vars (fallback patterns)
        if echo "$line" | grep -qiE "(process\.env.*\|\||config.*\|\||env.*\|\|)"; then
          # Legitimate - using env var with fallback
          continue
        fi
        # Skip if it's masking/displaying (substring, slice, mask, display, log)
        if echo "$line" | grep -qiE "(substring|slice|mask|display|log\(|console\.|\.\.\.|truncate|substring\(.*\)|slice\(.*\))"; then
          # Legitimate - masking or displaying, not storing
          continue
        fi
        # Skip if it's parsing/splitting (split, map, filter, trim, replace)
        # These are operations on variables, not hardcoded values
        if echo "$line" | grep -qiE "(\.split\(|\.map\(|\.filter\(|\.trim\(|\.replace\(|split\(.*\)|map\(.*\)|filter\(.*\)|trim\(.*\))"; then
          # Legitimate - parsing, not storing hardcoded value
          continue
        fi
        # Skip if it's a function call or method chain (but check for hardcoded values)
        if echo "$line" | grep -qiE "(\(.*\)|=>|function|const.*=|let.*=|var.*=)"; then
          # Check if the value is actually hardcoded (long string literal)
          # Only flag if there's a long hardcoded string (12+ chars) that's not empty/default
          if echo "$line" | grep -qiE "=.*['\"][^'\"]{12,}['\"]"; then
            # Has a long hardcoded string value - check if it's a dev/test value or empty
            if echo "$line" | grep -qE "(dev_|test_|example|mock|placeholder|your-|TODO|FIXME|empty|default|\"\"|'')"; then
              warn "Potential hardcoded secret (may be placeholder): $line"
            elif echo "$line" | grep -qiE "(process\.env|config|env\.)"; then
              # Has env var reference - likely legitimate
              continue
            else
              error "Potential hardcoded secret found: $line"
              FOUND_SECRETS=$((FOUND_SECRETS + 1))
            fi
          else
            # No long hardcoded string - likely legitimate code
            continue
          fi
        fi
        # Skip if it's a comment
        if echo "$line" | grep -qiE "(//|/\*|\*\/|@param|@returns|@example)"; then
          continue
        fi
        # Check if it's a dev/test value or empty string
        if echo "$line" | grep -qE "(dev_|test_|example|mock|placeholder|your-|TODO|FIXME|empty|default|\"\"|'')"; then
          warn "Potential hardcoded secret (may be placeholder): $line"
        else
          error "Potential hardcoded secret found: $line"
          FOUND_SECRETS=$((FOUND_SECRETS + 1))
        fi
      fi
    done <<< "$results"
  fi
done

if [ $FOUND_SECRETS -eq 0 ]; then
  info "No hardcoded secrets found in code"
fi

# =============================================================================
# Step 2: Verify .gitignore Excludes Secrets
# =============================================================================

step "Step 2: Verifying .gitignore excludes secrets"

GITIGNORE_FILE="$REPO_ROOT/.gitignore"
if [ ! -f "$GITIGNORE_FILE" ]; then
  error ".gitignore file not found"
else
  info ".gitignore file exists"
  
  # Check for common secret patterns in .gitignore
  SECRET_PATTERNS_IN_GITIGNORE=(
    "\.env"
    "secrets"
    "keys"
    "\.key"
    "\.pem"
    "\.p12"
    "\.pfx"
  )
  
  for pattern in "${SECRET_PATTERNS_IN_GITIGNORE[@]}"; do
    if grep -qE "$pattern" "$GITIGNORE_FILE"; then
      info ".gitignore excludes: $pattern"
    else
      warn ".gitignore may not exclude: $pattern"
    fi
  done
fi

# =============================================================================
# Step 3: Check TLS Configuration
# =============================================================================

step "Step 3: Checking TLS configuration"

# Check Caddyfile for HTTPS configuration
CADDYFILE="$REPO_ROOT/infra/caddy/Caddyfile"
if [ -f "$CADDYFILE" ]; then
  if grep -qE "https://|tls|auto_https" "$CADDYFILE"; then
    info "Caddyfile contains TLS/HTTPS configuration"
  else
    warn "Caddyfile may not have HTTPS configuration enabled"
  fi
  
  # Check for Let's Encrypt email
  if grep -qE "email.*@.*\." "$CADDYFILE"; then
    info "Caddyfile contains email for Let's Encrypt"
  else
    warn "Caddyfile may not have email configured for Let's Encrypt"
  fi
else
  warn "Caddyfile not found at expected location"
fi

# =============================================================================
# Step 4: Verify Authentication Configuration
# =============================================================================

step "Step 4: Checking authentication configuration"

# Check environment example for auth settings
ENV_EXAMPLE="$REPO_ROOT/infra/compose/.env.pilot.example"
if [ -f "$ENV_EXAMPLE" ]; then
  if grep -qE "AUTH_ENABLED.*=.*true" "$ENV_EXAMPLE"; then
    info "Environment example shows AUTH_ENABLED=true for production"
  else
    warn "Environment example may not show authentication enabled for production"
  fi
  
  if grep -qE "AUTH_TOKENS.*=" "$ENV_EXAMPLE"; then
    info "Environment example includes AUTH_TOKENS configuration"
  else
    warn "Environment example may not include AUTH_TOKENS"
  fi
fi

# Check entrypoint scripts validate auth
API_ENTRYPOINT="$REPO_ROOT/infra/docker/api/docker-entrypoint.sh"
if [ -f "$API_ENTRYPOINT" ]; then
  if grep -qE "AUTH_ENABLED|AUTH_TOKENS" "$API_ENTRYPOINT"; then
    info "API entrypoint script validates authentication"
  else
    warn "API entrypoint script may not validate authentication"
  fi
fi

# =============================================================================
# Step 5: Check Rate Limiting Configuration
# =============================================================================

step "Step 5: Checking rate limiting configuration"

if [ -f "$ENV_EXAMPLE" ]; then
  if grep -qE "RATE_LIMIT_ENABLED.*=.*true" "$ENV_EXAMPLE"; then
    info "Environment example shows rate limiting enabled"
  else
    warn "Environment example may not show rate limiting enabled"
  fi
fi

# =============================================================================
# Step 6: Verify CORS Configuration
# =============================================================================

step "Step 6: Checking CORS configuration"

if [ -f "$ENV_EXAMPLE" ]; then
  if grep -qE "ALLOWED_ORIGINS.*=" "$ENV_EXAMPLE"; then
    info "Environment example includes ALLOWED_ORIGINS configuration"
    
    # Check if example shows HTTPS
    if grep -qE "ALLOWED_ORIGINS.*https://" "$ENV_EXAMPLE"; then
      info "Environment example shows HTTPS origins"
    else
      warn "Environment example may not show HTTPS origins"
    fi
  else
    warn "Environment example may not include ALLOWED_ORIGINS"
  fi
fi

# =============================================================================
# Step 7: Check for Dev Keys in Production Code
# =============================================================================

step "Step 7: Checking for dev keys in production code"

# Check entrypoint scripts reject dev keys in production
if [ -f "$API_ENTRYPOINT" ]; then
  if grep -qE "dev_.*production|NODE_ENV.*production.*dev_" "$API_ENTRYPOINT"; then
    info "API entrypoint script checks for dev keys in production"
  else
    warn "API entrypoint script may not check for dev keys in production"
  fi
fi

LEDGER_ENTRYPOINT="$REPO_ROOT/infra/docker/ledger/docker-entrypoint.sh"
if [ -f "$LEDGER_ENTRYPOINT" ]; then
  if grep -qE "dev_.*production|NODE_ENV.*production.*dev_" "$LEDGER_ENTRYPOINT"; then
    info "Ledger entrypoint script checks for dev keys in production"
  else
    warn "Ledger entrypoint script may not check for dev keys in production"
  fi
fi

# =============================================================================
# Step 8: Check Security Headers
# =============================================================================

step "Step 8: Checking security headers configuration"

# Check Caddyfile for security headers
if [ -f "$CADDYFILE" ]; then
  SECURITY_HEADERS=(
    "X-Frame-Options"
    "X-Content-Type-Options"
    "X-XSS-Protection"
    "Strict-Transport-Security"
    "Content-Security-Policy"
  )
  
  for header in "${SECURITY_HEADERS[@]}"; do
    if grep -qiE "$header" "$CADDYFILE"; then
      info "Caddyfile includes security header: $header"
    else
      warn "Caddyfile may not include security header: $header"
    fi
  done
fi

# =============================================================================
# Step 9: Check Docker Security
# =============================================================================

step "Step 9: Checking Docker security configuration"

# Check Dockerfiles use non-root user
API_DOCKERFILE="$REPO_ROOT/infra/docker/api/Dockerfile"
if [ -f "$API_DOCKERFILE" ]; then
  if grep -qE "USER.*trident|adduser.*trident" "$API_DOCKERFILE"; then
    info "API Dockerfile uses non-root user"
  else
    warn "API Dockerfile may not use non-root user"
  fi
fi

LEDGER_DOCKERFILE="$REPO_ROOT/infra/docker/ledger/Dockerfile"
if [ -f "$LEDGER_DOCKERFILE" ]; then
  if grep -qE "USER.*trident|adduser.*trident" "$LEDGER_DOCKERFILE"; then
    info "Ledger Dockerfile uses non-root user"
  else
    warn "Ledger Dockerfile may not use non-root user"
  fi
fi

# =============================================================================
# Step 10: Check Secrets Management
# =============================================================================

step "Step 10: Checking secrets management"

# Check if secrets are documented
if [ -f "$REPO_ROOT/docs/SECURITY.md" ]; then
  if grep -qiE "secret|key.*management|vault" "$REPO_ROOT/docs/SECURITY.md"; then
    info "Security documentation mentions secrets management"
  else
    warn "Security documentation may not mention secrets management"
  fi
else
  warn "Security documentation (docs/SECURITY.md) not found"
fi

# Check for secrets.env reference
if [ -f "$ENV_EXAMPLE" ]; then
  if grep -qE "secrets\.env|/etc/socratic-trident" "$ENV_EXAMPLE"; then
    info "Environment example references secure secrets storage"
  else
    warn "Environment example may not reference secure secrets storage"
  fi
fi

# =============================================================================
# Summary
# =============================================================================

echo ""
echo -e "${BLUE}=== Security Checklist Summary ===${NC}"
echo "Errors: $ERRORS"
echo "Warnings: $WARNINGS"
echo ""

if [ $ERRORS -eq 0 ] && [ $WARNINGS -eq 0 ]; then
  info "All security checks passed"
  echo ""
  echo "The codebase appears to follow security best practices."
  exit 0
elif [ $ERRORS -eq 0 ]; then
  warn "Security checks completed with warnings"
  echo ""
  echo "Review warnings above. Address security concerns before production deployment."
  exit 0
else
  error "Security checks failed with $ERRORS error(s)"
  echo ""
  echo "Fix security issues above before proceeding with deployment."
  exit 1
fi
