#!/usr/bin/env bash
set -euo pipefail

# Pre-flight Checks Script
# Validates environment, tools, and repository state before testing
#
# Usage:
#   ./scripts/test/preflight-checks.sh
#
# This script checks:
# 1. Required tools and versions
# 2. System resources (disk space, memory)
# 3. Repository state
# 4. No secrets in tracked files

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

# Function to show summary (called on exit)
show_summary() {
  # Disable exit on error for summary function
  set +e
  echo ""
  echo -e "${BLUE}=== Pre-flight Checks Summary ===${NC}"
  echo "Errors: ${ERRORS:-0}"
  echo "Warnings: ${WARNINGS:-0}"
  echo ""
  
  if [ "${ERRORS:-0}" -eq 0 ] && [ "${WARNINGS:-0}" -eq 0 ]; then
    info "All pre-flight checks passed"
    echo ""
    echo "Environment is ready for testing."
    set -e
    return 0
  elif [ "${ERRORS:-0}" -eq 0 ]; then
    warn "Pre-flight checks completed with warnings (non-blocking)"
    echo ""
    echo "Review warnings above. Testing can proceed, but issues should be addressed."
    set -e
    return 0
  else
    echo ""
    echo -e "${RED}Pre-flight checks failed with ${ERRORS:-0} error(s)${NC}"
    echo ""
    echo "Fix errors above before proceeding with testing."
    set -e
    return 1
  fi
}

# Trap to ensure summary is shown even on early exit
trap 'show_summary; exit $?' EXIT

echo -e "${GREEN}=== Pre-flight Checks ===${NC}\n"
echo "Repository root: $REPO_ROOT"
echo ""

# =============================================================================
# Step 1: Environment Validation
# =============================================================================

step "Step 1: Validating environment and tools"

# Check Node.js version
if command -v node &> /dev/null; then
  NODE_VERSION=$(node --version | sed 's/v//')
  NODE_MAJOR=$(echo "$NODE_VERSION" | cut -d'.' -f1)
  if [ "$NODE_MAJOR" = "20" ]; then
    info "Node.js version: $NODE_VERSION (20.x required)"
  else
    error "Node.js version is $NODE_VERSION (20.x required)"
  fi
else
  error "Node.js is not installed or not in PATH"
fi

# Check pnpm version
if command -v pnpm &> /dev/null; then
  PNPM_VERSION=$(pnpm --version)
  EXPECTED_PNPM="9.15.4"
  if [ "$PNPM_VERSION" = "$EXPECTED_PNPM" ]; then
    info "pnpm version: $PNPM_VERSION (required: $EXPECTED_PNPM)"
  else
    warn "pnpm version is $PNPM_VERSION (expected: $EXPECTED_PNPM)"
  fi
else
  error "pnpm is not installed or not in PATH"
fi

# Check Docker
if command -v docker &> /dev/null; then
  DOCKER_VERSION=$(docker --version)
  info "Docker: $DOCKER_VERSION"
else
  error "Docker is not installed or not in PATH"
fi

# Check Docker Compose (v2 or v1)
COMPOSE_CMD=""
if docker compose version &> /dev/null 2>&1; then
  COMPOSE_VERSION=$(docker compose version)
  info "Docker Compose (v2): $COMPOSE_VERSION"
  COMPOSE_CMD="docker compose"
elif command -v docker-compose &> /dev/null; then
  COMPOSE_VERSION=$(docker-compose --version)
  info "Docker Compose (v1): $COMPOSE_VERSION"
  COMPOSE_CMD="docker-compose"
else
  error "Docker Compose is not installed or not in PATH"
fi

# Check git
if command -v git &> /dev/null; then
  GIT_VERSION=$(git --version)
  info "Git: $GIT_VERSION"
else
  error "Git is not installed or not in PATH"
fi

# Check curl
if command -v curl &> /dev/null; then
  CURL_VERSION=$(curl --version | head -n1)
  info "curl: $CURL_VERSION"
else
  error "curl is not installed or not in PATH"
fi

# =============================================================================
# Step 2: System Resources
# =============================================================================

step "Step 2: Checking system resources"

# Check disk space
if command -v df &> /dev/null; then
  DISK_USAGE=$(df -h . | tail -1 | awk '{print $5}' | sed 's/%//')
  DISK_AVAILABLE=$(df -h . | tail -1 | awk '{print $4}')
  if [ "$DISK_USAGE" -lt 90 ]; then
    info "Disk space: ${DISK_USAGE}% used, ${DISK_AVAILABLE} available"
  else
    warn "Disk space: ${DISK_USAGE}% used (may be low for builds)"
  fi
else
  warn "df command not available, skipping disk space check"
fi

# Check memory (platform-specific)
if command -v free &> /dev/null; then
  # Linux
  MEM_TOTAL=$(free -h | grep "^Mem:" | awk '{print $2}')
  MEM_AVAILABLE=$(free -h | grep "^Mem:" | awk '{print $7}')
  info "Memory: ${MEM_TOTAL} total, ${MEM_AVAILABLE} available"
elif command -v vm_stat &> /dev/null; then
  # macOS
  MEM_PAGES=$(vm_stat | grep "Pages free" | awk '{print $3}' | sed 's/\.//')
  info "Memory: Checking available (macOS)"
else
  warn "Memory check not available on this platform"
fi

# =============================================================================
# Step 3: Repository State Validation
# =============================================================================

step "Step 3: Validating repository state"

# Verify in correct directory
if [ ! -f "package.json" ] || [ ! -f "pnpm-workspace.yaml" ]; then
  error "Not in Socratic-Trident repository root. Expected package.json and pnpm-workspace.yaml."
else
  info "Repository root verified (package.json and pnpm-workspace.yaml found)"
fi

# Check git status
if [ -d ".git" ]; then
  set +e  # Temporarily disable exit on error
  GIT_STATUS=$(git status --porcelain 2>/dev/null || echo "")
  set -e  # Re-enable exit on error
  
  if [ -z "$GIT_STATUS" ]; then
    info "Git working directory is clean"
  else
    warn "Git working directory has uncommitted changes:"
    echo "$GIT_STATUS" | head -10 || true
    set +e  # Temporarily disable exit on error for wc
    LINE_COUNT=$(echo "$GIT_STATUS" | wc -l 2>/dev/null || echo "0")
    set -e  # Re-enable exit on error
    if [ "${LINE_COUNT:-0}" -gt 10 ] 2>/dev/null; then
      echo "... (and more)"
    fi
  fi
  
  # Check current commit
  set +e  # Temporarily disable exit on error
  CURRENT_COMMIT=$(git log -1 --oneline 2>/dev/null || echo "Unable to get commit")
  set -e  # Re-enable exit on error
  info "Current commit: $CURRENT_COMMIT"
else
  warn "Not a git repository (or .git directory not found)"
fi

# Check for untracked files that should be ignored
if [ -d ".git" ]; then
  set +e  # Temporarily disable exit on error for grep (may return 1 if no matches)
  UNTRACKED=$(git status --porcelain | grep "^??" | awk '{print $2}' || true)
  set -e  # Re-enable exit on error
  
  if [ -n "$UNTRACKED" ]; then
    # Check if any untracked files match .gitignore patterns
    IGNORED_COUNT=0
    NOT_IGNORED_COUNT=0
    while IFS= read -r file; do
      if [ -n "$file" ]; then
        set +e  # Temporarily disable exit on error for git check-ignore
        if git check-ignore -q "$file" 2>/dev/null; then
          IGNORED_COUNT=$((IGNORED_COUNT + 1))
        else
          NOT_IGNORED_COUNT=$((NOT_IGNORED_COUNT + 1))
          if [ $NOT_IGNORED_COUNT -le 5 ]; then
            warn "Untracked file not ignored: $file"
          fi
        fi
        set -e  # Re-enable exit on error
      fi
    done <<< "$UNTRACKED"
    
    if [ $NOT_IGNORED_COUNT -eq 0 ]; then
      info "All untracked files are properly ignored"
    elif [ $NOT_IGNORED_COUNT -gt 5 ]; then
      warn "... and $((NOT_IGNORED_COUNT - 5)) more untracked files not ignored"
    fi
  else
    info "No untracked files"
  fi
fi

# =============================================================================
# Step 4: Security Checks
# =============================================================================

step "Step 4: Checking for secrets in tracked files"

# Check for potential secrets in code (excluding tests and examples)
# Look for hardcoded secrets: assignments where the value is a literal string that looks like a real secret
# Exclude: environment variable access, empty strings, function calls, comments, placeholders

FOUND_SECRETS=0
if [ -d ".git" ]; then
  # Search for suspicious patterns, then filter out legitimate code
  set +e  # Temporarily disable exit on error for git grep
  # Look for assignments with string literals that might be secrets
  # Pattern: variable name containing secret keywords, followed by = or :, followed by a quoted string (8+ chars)
  suspicious_lines=$(git grep -iE "(password|secret|api[_-]?key|private[_-]?key|token)\s*[=:]\s*['\"][^'\"]{8,}['\"]" -- "*.ts" "*.tsx" "*.js" "*.jsx" "*.json" 2>/dev/null | \
    grep -vE "(test|spec|example|dev_|mock|fixture|\.d\.ts|\.test\.|\.spec\.)" 2>/dev/null || true)
  set -e  # Re-enable exit on error
  
  if [ -n "$suspicious_lines" ]; then
    while IFS= read -r line || [ -n "$line" ]; do
      if [ -n "$line" ]; then
        # Skip lines that are clearly legitimate code:
        # - Contain process.env, Deno.env, or other env var access (most common case)
        # - Are empty string assignments (|| "", || '', = "", = '')
        # - Are part of function calls (split, map, filter, substring, slice, etc.)
        # - Are masking/displaying tokens (+ "...", substring, etc.)
        # - Are in comments (//, /*, */)
        # - Are clearly placeholders or test values
        set +e  # Temporarily disable exit on error for grep
        # Check if line contains environment variable access - if so, skip it
        if echo "$line" | grep -qiE "(process\.env|Deno\.env|\.env\[|\.env\.)" 2>/dev/null; then
          # This reads from environment variables - legitimate code
          :
        # Check if it's an empty string assignment
        elif echo "$line" | grep -qiE "(['\"]\s*['\"]|['\"]\s*\|\||\|\|\s*['\"]|=\s*['\"]\s*['\"]|:\s*['\"]\s*['\"])" 2>/dev/null; then
          # Empty string assignment - legitimate code
          :
        # Check if it's part of a function call or method chain
        elif echo "$line" | grep -qiE "(split\(|map\(|filter\(|trim\(|replace\(|substring\(|slice\(|\.split|\.map|\.filter|\.trim)" 2>/dev/null; then
          # Function call or method chain - legitimate code
          :
        # Check if it's masking or displaying (not storing)
        elif echo "$line" | grep -qiE "(substring|slice|mask|display|log\(|console\.|\.\.\.)" 2>/dev/null; then
          # Masking or displaying - legitimate code
          :
        # Check if it's a comment
        elif echo "$line" | grep -qiE "(//|/\*|\*\/|@param|@returns)" 2>/dev/null; then
          # Comment - skip
          :
        # Check if it's clearly a placeholder
        elif echo "$line" | grep -qiE "(dev_|test_|example|mock|placeholder|your-|TODO|FIXME)" 2>/dev/null; then
          # Placeholder - warn but don't error
          warn "Potential hardcoded secret (may be placeholder): $line"
        else
          # This might be a hardcoded secret - check if it looks like a real secret
          # Extract the string value from the line (first quoted string that's 8+ chars)
          secret_value=$(echo "$line" | grep -oE "['\"][^'\"]{12,}['\"]" | head -1)
          if [ -n "$secret_value" ]; then
            # Check if it looks like a real API key or token format
            if echo "$secret_value" | grep -qiE "(sk-[a-zA-Z0-9]{32,}|pk_[a-zA-Z0-9]{32,}|AIza[0-9A-Za-z_-]{35}|ghp_[a-zA-Z0-9]{36}|xoxb-[0-9-]+-[0-9a-zA-Z]{32})" 2>/dev/null; then
              # Looks like a real API key or token format
              error "Potential hardcoded secret found: $line"
              FOUND_SECRETS=$((FOUND_SECRETS + 1))
            else
              # Generic suspicious pattern - warn but don't error (might be legitimate)
              warn "Suspicious pattern (may be legitimate): $line"
            fi
          fi
        fi
        set -e  # Re-enable exit on error
      fi
    done <<< "$suspicious_lines"
  fi
  
  if [ $FOUND_SECRETS -eq 0 ]; then
    info "No hardcoded secrets found in tracked files"
  fi
else
  warn "Not a git repository, skipping secret check"
fi

# =============================================================================
# Summary
# =============================================================================

# Disable trap temporarily to avoid double execution
trap - EXIT

# Show summary and exit with appropriate code
show_summary
EXIT_CODE=$?
exit $EXIT_CODE
