# Deployment Troubleshooting Guide

This guide addresses common issues when building and deploying the UI.

## Issue: Build Fails with Dependency Errors

### Problem
When running `pnpm build` from the monorepo root, other packages (like `@trident/common`) may fail, preventing the UI from building.

### Solution: Build UI Independently

The UI can be built independently without requiring other packages to build successfully:

**From monorepo root:**
```bash
pnpm --filter @trident/ui build
```

**From apps/ui directory:**
```bash
cd apps/ui
pnpm build
```

This builds only the UI package and is:
- **Faster**: Only builds what's needed
- **More reliable**: Doesn't depend on other packages
- **Same output**: Produces identical `dist/` directory

## Issue: Path Encoding Problems (Windows)

### Problem
PowerShell may have issues with special characters in directory paths (e.g., "é" in "Matéo").

### Solutions

**Option 1: Use pnpm filter from any directory**
```powershell
# Works from any directory, avoids path issues
pnpm --filter @trident/ui build
```

**Option 2: Use relative paths**
```powershell
# Navigate using relative paths
cd ..\..\apps\ui
pnpm build
```

**Option 3: Use the deployment script**
```powershell
# The deployment script handles path issues
pnpm --filter @trident/ui deploy:staging
```

## Issue: Config Files Not Found

### Problem
Deployment script fails because `config.staging.json` or `config.production.json` don't exist.

### Solution

The deployment script will automatically:
1. Look for environment-specific config (`config.staging.json` or `config.production.json`)
2. If not found, use `dist/config.json.example` as a template
3. Prompt you to edit the config before deploying

**Manual approach:**
```powershell
# Copy example config
Copy-Item apps/ui/dist/config.json.example apps/ui/dist/config.json

# Edit config.json with your environment values
# Then deploy dist/ directory
```

## Issue: NODIST_PREFIX Warning

### Problem
Build shows warning: "Please set the path to the nodist directory in the NODIST_PREFIX environment variable"

### Solution

This is a warning, not an error. It can be safely ignored if:
- You're using a standard Node.js installation (not nodist)
- The build completes successfully

If you're using nodist and want to suppress the warning:
```powershell
$env:NODIST_PREFIX = "C:\path\to\nodist"
```

## Issue: Deployment Script Fails on Windows

### Problem
Bash script (`deploy.sh`) doesn't work on Windows PowerShell.

### Solution: Use PowerShell Script

The project includes both bash and PowerShell deployment scripts:

**PowerShell (Windows):**
```powershell
pnpm --filter @trident/ui deploy:staging
# or
.\apps\ui\scripts\deploy.ps1 staging
```

**Bash (Linux/Mac):**
```bash
bash apps/ui/scripts/deploy.sh staging
```

## Best Practices

### 1. Always Build UI Independently for Deployment

```bash
# Recommended for deployment
pnpm --filter @trident/ui build
```

This avoids dependency issues and builds faster.

### 2. Use Deployment Scripts

The deployment scripts handle:
- Building the UI
- Config file management
- Error handling
- Clear next steps

### 3. Verify Build Output

After building, verify:
```powershell
# Check dist/ directory exists
Test-Path apps/ui/dist

# Check config.json exists (or config.json.example)
Test-Path apps/ui/dist/config.json
Test-Path apps/ui/dist/config.json.example
```

### 4. Test Health Check After Deployment

After deploying, verify the deployment:
```
https://your-domain.com/health
```

The health check page shows:
- System status
- Configuration values
- Version information
- Config source (runtime vs build-time)

## Quick Reference

### Build Commands

| Command | Description | When to Use |
|---------|-------------|-------------|
| `pnpm --filter @trident/ui build` | Build UI only | **Recommended for deployment** |
| `pnpm build` | Build entire monorepo | When you need all packages |
| `cd apps/ui && pnpm build` | Build from UI directory | Alternative to filter command |

### Deployment Commands

| Command | Description | Platform |
|---------|-------------|----------|
| `pnpm --filter @trident/ui deploy:staging` | Deploy to staging | Windows (PowerShell) |
| `pnpm --filter @trident/ui deploy:prod` | Deploy to production | Windows (PowerShell) |
| `bash apps/ui/scripts/deploy.sh staging` | Deploy to staging | Linux/Mac (Bash) |

### Config File Locations

| File | Location | Purpose |
|------|----------|---------|
| `config.json.example` | `apps/ui/public/` | Template (committed to repo) |
| `config.json` | `apps/ui/public/` | Development defaults (gitignored) |
| `config.json` | `apps/ui/dist/` | Runtime config (deployed with app) |
| `config.staging.json` | `apps/ui/` | Staging config (optional, gitignored) |
| `config.production.json` | `apps/ui/` | Production config (optional, gitignored) |

## Getting Help

If you encounter issues not covered here:

1. Check `apps/ui/BUILD.md` for build-specific guidance
2. Check `docs/DEPLOY_UI.md` for complete deployment documentation
3. Verify Node.js and pnpm versions are correct
4. Try building from a fresh clone to rule out local issues
