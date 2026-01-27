#!/bin/bash
# Deployment script for Socratic Trident UI
# 
# Usage:
#   ./scripts/deploy.sh staging
#   ./scripts/deploy.sh production
#
# This script builds the UI independently and prepares it for deployment with environment-specific config.

set -e

ENVIRONMENT=${1:-staging}

if [ "$ENVIRONMENT" != "staging" ] && [ "$ENVIRONMENT" != "production" ]; then
  echo "Error: Environment must be 'staging' or 'production'"
  exit 1
fi

echo "Building UI for ${ENVIRONMENT}..."

# Build only the UI package (independent of other packages)
# This is faster and more reliable than building the entire monorepo
echo "Building @trident/ui independently..."
pnpm --filter @trident/ui build

if [ $? -ne 0 ]; then
  echo "Build failed!"
  exit 1
fi

# Check if environment-specific config exists
CONFIG_FILE="config.${ENVIRONMENT}.json"
DIST_CONFIG="dist/config.json"

if [ -f "$CONFIG_FILE" ]; then
  echo "Using environment-specific config: $CONFIG_FILE"
  cp "$CONFIG_FILE" "$DIST_CONFIG"
else
  echo "Warning: $CONFIG_FILE not found, using config.json.example as template"
  if [ -f "dist/config.json.example" ]; then
    cp dist/config.json.example "$DIST_CONFIG"
    echo "Please edit $DIST_CONFIG with ${ENVIRONMENT} values before deploying"
  else
    echo "Error: No config file found."
    echo "Create $CONFIG_FILE or ensure config.json.example exists in dist/"
    exit 1
  fi
fi

echo ""
echo "Build complete! Output in dist/"
echo ""
echo "Next steps:"
echo "1. Review $DIST_CONFIG"
echo "2. Deploy dist/ directory to ${ENVIRONMENT}"
echo "3. Verify deployment at /health endpoint"
