#!/bin/sh
# Script to ensure hoisted dependencies are accessible for TypeScript
# This handles pnpm's symlink structure more robustly
# Solution C: Manual symlink creation for problematic packages

set -e

NODE_MODULES="/app/node_modules"
PNPM_DIR="$NODE_MODULES/.pnpm"

echo "=== Ensuring hoisted dependencies are accessible ==="
echo "NODE_MODULES: $NODE_MODULES"
echo "PNPM_DIR: $PNPM_DIR"

# Check if .pnpm exists
if [ ! -d "$PNPM_DIR" ]; then
    echo "⚠ Warning: .pnpm directory not found. pnpm may not be installed correctly."
    exit 1
fi

# Function to create symlink if module doesn't exist
ensure_symlink() {
    local MODULE_NAME=$1
    local TARGET_PATH="$NODE_MODULES/$MODULE_NAME"
    
    # If already exists, skip
    if [ -e "$TARGET_PATH" ]; then
        echo "✓ $MODULE_NAME already accessible at $TARGET_PATH"
        return 0
    fi
    
    echo "Searching for $MODULE_NAME..."
    
    # Strategy 1: Find in .pnpm directory with version pattern
    # pnpm stores packages as: .pnpm/<name>@<version>/node_modules/<name>
    local FOUND_PATH=$(find "$PNPM_DIR" -type d -path "*/$MODULE_NAME@*/node_modules/$MODULE_NAME" 2>/dev/null | head -1)
    
    if [ -n "$FOUND_PATH" ] && [ -d "$FOUND_PATH" ]; then
        echo "  Found at: $FOUND_PATH"
        echo "  Creating symlink: $TARGET_PATH -> $FOUND_PATH"
        ln -sf "$FOUND_PATH" "$TARGET_PATH"
        # Verify symlink was created
        if [ -L "$TARGET_PATH" ] || [ -d "$TARGET_PATH" ]; then
            echo "  ✓ Symlink created successfully"
            return 0
        else
            echo "  ✗ Failed to create symlink"
            return 1
        fi
    fi
    
    # Strategy 2: Try finding by package name pattern (without version)
    local ALT_PATH=$(find "$PNPM_DIR" -type d -name "$MODULE_NAME" -path "*/node_modules/$MODULE_NAME" 2>/dev/null | head -1)
    if [ -n "$ALT_PATH" ] && [ -d "$ALT_PATH" ]; then
        echo "  Found (alt) at: $ALT_PATH"
        echo "  Creating symlink: $TARGET_PATH -> $ALT_PATH"
        ln -sf "$ALT_PATH" "$TARGET_PATH"
        if [ -L "$TARGET_PATH" ] || [ -d "$TARGET_PATH" ]; then
            echo "  ✓ Symlink created successfully"
            return 0
        fi
    fi
    
    # Strategy 3: Try finding any directory with the name
    local ANY_PATH=$(find "$PNPM_DIR" -type d -name "$MODULE_NAME" 2>/dev/null | head -1)
    if [ -n "$ANY_PATH" ] && [ -d "$ANY_PATH" ]; then
        echo "  Found (any) at: $ANY_PATH"
        echo "  Creating symlink: $TARGET_PATH -> $ANY_PATH"
        ln -sf "$ANY_PATH" "$TARGET_PATH"
        if [ -L "$TARGET_PATH" ] || [ -d "$TARGET_PATH" ]; then
            echo "  ✓ Symlink created successfully"
            return 0
        fi
    fi
    
    echo "  ✗ Warning: Could not find $MODULE_NAME in .pnpm directory"
    echo "  Searched in: $PNPM_DIR"
    return 1
}

# Function to handle scoped packages (e.g., @fastify/cors)
ensure_scoped_symlink() {
    local SCOPE=$1
    local PACKAGE=$2
    local FULL_NAME="$SCOPE/$PACKAGE"
    local SCOPE_DIR="$NODE_MODULES/$SCOPE"
    local TARGET_PATH="$SCOPE_DIR/$PACKAGE"
    
    # Create scope directory if it doesn't exist
    if [ ! -d "$SCOPE_DIR" ]; then
        mkdir -p "$SCOPE_DIR"
        echo "Created scope directory: $SCOPE_DIR"
    fi
    
    # If already exists, skip
    if [ -e "$TARGET_PATH" ]; then
        echo "✓ $FULL_NAME already accessible at $TARGET_PATH"
        return 0
    fi
    
    echo "Searching for scoped package $FULL_NAME..."
    
    # Strategy 1: Find with version pattern
    # pnpm stores scoped packages as: .pnpm/@scope+package@version/node_modules/@scope/package
    local FOUND_PATH=$(find "$PNPM_DIR" -type d -path "*@${SCOPE#@}+${PACKAGE}@*/node_modules/$SCOPE/$PACKAGE" 2>/dev/null | head -1)
    
    if [ -n "$FOUND_PATH" ] && [ -d "$FOUND_PATH" ]; then
        echo "  Found at: $FOUND_PATH"
        echo "  Creating symlink: $TARGET_PATH -> $FOUND_PATH"
        ln -sf "$FOUND_PATH" "$TARGET_PATH"
        if [ -L "$TARGET_PATH" ] || [ -d "$TARGET_PATH" ]; then
            echo "  ✓ Symlink created successfully"
            return 0
        fi
    fi
    
    # Strategy 2: Find any @scope/package in .pnpm
    local ALT_PATH=$(find "$PNPM_DIR" -type d -path "*/$SCOPE/$PACKAGE" 2>/dev/null | head -1)
    if [ -n "$ALT_PATH" ] && [ -d "$ALT_PATH" ]; then
        echo "  Found (alt) at: $ALT_PATH"
        echo "  Creating symlink: $TARGET_PATH -> $ALT_PATH"
        ln -sf "$ALT_PATH" "$TARGET_PATH"
        if [ -L "$TARGET_PATH" ] || [ -d "$TARGET_PATH" ]; then
            echo "  ✓ Symlink created successfully"
            return 0
        fi
    fi
    
    echo "  ✗ Warning: Could not find $FULL_NAME in .pnpm directory"
    return 1
}

# Ensure critical dependencies are accessible
echo ""
echo "Processing regular packages..."
ensure_symlink "tweetnacl" || echo "  ⚠ tweetnacl not found - may cause build errors"
ensure_symlink "canonicalize" || echo "  ⚠ canonicalize not found - may cause build errors"
ensure_symlink "ajv" || echo "  ⚠ ajv not found - may cause build errors"
ensure_symlink "ajv-formats" || echo "  ⚠ ajv-formats not found - may cause build errors"
ensure_symlink "fastify" || echo "  ⚠ fastify not found - may cause build errors"

echo ""
echo "Processing scoped packages..."
ensure_scoped_symlink "@fastify" "cors" || echo "  ⚠ @fastify/cors not found - may cause build errors"

echo ""
echo "=== Verification ==="
echo "Checking if critical modules are now accessible:"
for MODULE in tweetnacl canonicalize; do
    if [ -e "$NODE_MODULES/$MODULE" ]; then
        echo "  ✓ $MODULE is accessible"
    else
        echo "  ✗ $MODULE is NOT accessible"
    fi
done

echo ""
echo "=== Dependency check complete ==="

