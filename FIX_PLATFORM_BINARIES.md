# Fixing Platform-Specific Binary Mismatches

## Problem

When running `pnpm run dev`, you may see errors like:
- `Cannot find module @rollup/rollup-win32-ia32-msvc` (but `win32-x64` is present)
- `@esbuild/win32-x64` is present but needs `@esbuild/win32-ia32`

This happens when dependencies were installed for one architecture (e.g., 64-bit) but Node.js is running as a different architecture (e.g., 32-bit).

## Solution: Reinstall Dependencies

The fix is to remove `node_modules` and reinstall dependencies so pnpm installs the correct platform-specific binaries for your current Node.js architecture.

### Step 1: Remove node_modules and lock file

```powershell
# Remove node_modules (this may take a moment)
Remove-Item -Recurse -Force node_modules

# Remove pnpm lock file to force fresh install
Remove-Item -Force pnpm-lock.yaml
```

Or in CMD:
```cmd
rmdir /s /q node_modules
del pnpm-lock.yaml
```

### Step 2: Reinstall dependencies

```powershell
pnpm install
```

This will reinstall all dependencies with the correct platform-specific binaries matching your current Node.js architecture.

### Step 3: Verify and run

```powershell
pnpm run dev
```

## Why This Happens

- **Multiple Node.js installations**: You have multiple Node.js installations (nodist, nodejs, nvm4w, local nodejs)
- **Architecture mismatch**: Dependencies were installed for one architecture but Node.js is running as another
- **PATH priority**: The first Node.js in PATH (nodist) might be a different architecture than expected

## Root Cause: 32-bit Node.js from nodist

The issue is that nodist's Node.js (`C:\Program Files (x86)\Nodist\bin\node.exe`) is **32-bit** (ia32), but pnpm detects your system as 64-bit and installs 64-bit binaries. This creates a mismatch.

## Solution: Switch to 64-bit Node.js

You have multiple Node.js installations. The best fix is to use a 64-bit Node.js version.

### Option 1: Switch nodist to 64-bit (Recommended)

**IMPORTANT**: nodist requires the `NODIST_X64` environment variable to be set to use 64-bit versions.

1. Set the environment variable permanently:
   ```powershell
   # PowerShell (permanent)
   [System.Environment]::SetEnvironmentVariable("NODIST_X64", "1", "User")
   ```
   Or in CMD:
   ```cmd
   setx NODIST_X64 "1"
   ```
   **Close and reopen your terminal after running setx!**

2. Check which Node.js versions nodist has:
   ```cmd
   nodist list
   ```

3. Switch to a 64-bit version of Node.js 20.10.0:
   ```cmd
   nodist 20.10.0
   ```
   (With `NODIST_X64=1` set, nodist will automatically use 64-bit)

4. Verify the architecture:
   ```cmd
   node -p "process.arch"
   ```
   Should show `x64` (not `ia32`)

5. Verify which Node.js binary is being used:
   ```cmd
   where.exe node
   node -p "process.versions"
   ```

6. Reinstall dependencies (clean install):
   ```powershell
   Remove-Item -Recurse -Force node_modules
   Remove-Item -Force pnpm-lock.yaml
   # Clear pnpm store cache
   pnpm store prune
   pnpm install
   ```

### Option 2: Use a Different Node.js Installation

If nodist doesn't have a 64-bit version, you can temporarily use another Node.js installation:

1. Check which Node.js installations you have:
   ```cmd
   where.exe node
   ```

2. Temporarily remove nodist from PATH or use a different Node.js:
   - `C:\Program Files\nodejs\node.exe` (likely 64-bit)
   - `C:\Users\mateo\AppData\Local\nodejs\node.exe` (likely 64-bit)

3. Reinstall dependencies with the 64-bit Node.js active.
