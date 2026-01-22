# Fixing NODIST_PREFIX Error

## Problem
When running `pnpm run dev`, you may see:
```
Please set the path to the nodist directory in the NODIST_PREFIX environment variable.
```

This happens because nodist (Node.js version manager for Windows) is installed but not properly configured.

## Solution Options

### Option 1: Set NODIST_PREFIX (If using nodist)

1. Your nodist installation directory: `C:\Program Files (x86)\Nodist`
2. Set the environment variable in PowerShell:

**For PowerShell:**
```powershell
# For current session only
$env:NODIST_PREFIX = "C:\Program Files (x86)\Nodist"

# Or to set permanently (User-level, no admin required):
[System.Environment]::SetEnvironmentVariable("NODIST_PREFIX", "C:\Program Files (x86)\Nodist", "User")
```

**For CMD (Command Prompt):**
```cmd
REM For current session only (may not work with Turbo's child processes)
set NODIST_PREFIX=C:\Program Files (x86)\Nodist

REM To set permanently (User-level) - REQUIRED for Turbo:
setx NODIST_PREFIX "C:\Program Files (x86)\Nodist"
REM IMPORTANT: After running setx, close and reopen your terminal!
```

3. Restart your terminal and try again:
```powershell
pnpm run dev
```

### Option 2: Use Node.js Directly (Bypass nodist)

If you have Node.js installed directly (not through nodist):

1. Ensure Node.js is in your PATH:
```powershell
node --version  # Should work without nodist
```

2. If Node.js works directly, you can temporarily disable nodist by removing it from PATH or uninstalling it.

### Option 3: Quick Workaround - Run UI Directly

You can run the UI dev server directly without going through Turbo:

```powershell
cd apps/ui
pnpm run dev
```

This bypasses the Turbo orchestration and may avoid the nodist issue.

## Verify Node.js is Working

After setting NODIST_PREFIX, verify:

```powershell
node --version
npm --version
pnpm --version
```

All should work without errors.
