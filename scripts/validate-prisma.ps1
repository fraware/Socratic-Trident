# Validation script for Prisma setup (PowerShell version)
# Checks that Prisma is correctly configured for both local development and Docker

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$SchemaFile = Join-Path $RepoRoot "packages\db\prisma\schema.prisma"

Write-Host "=== Prisma Setup Validation ===" -ForegroundColor Cyan
Write-Host ""

$Errors = 0

# Check 1: Schema file exists
Write-Host "1. Checking Prisma schema file..." -ForegroundColor Yellow
if (Test-Path $SchemaFile) {
    Write-Host "  ✓ Schema file found" -ForegroundColor Green
} else {
    Write-Host "  ❌ ERROR: Schema file not found at $SchemaFile" -ForegroundColor Red
    $Errors++
}

# Check 2: Schema has binaryTargets configured
Write-Host ""
Write-Host "2. Checking binaryTargets configuration..." -ForegroundColor Yellow
if (Test-Path $SchemaFile) {
    $schemaContent = Get-Content $SchemaFile -Raw
    if ($schemaContent -match "binaryTargets.*linux-musl") {
        Write-Host "  ✓ binaryTargets includes linux-musl" -ForegroundColor Green
        $schemaContent -split "`n" | Where-Object { $_ -match "binaryTargets" } | ForEach-Object { Write-Host "    $_" }
    } else {
        Write-Host "  ❌ ERROR: Schema missing linux-musl binaryTargets" -ForegroundColor Red
        Write-Host "    Add: binaryTargets = [""native"", ""linux-musl""] to generator client"
        $Errors++
    }
}

# Check 3: @prisma/client is resolvable
Write-Host ""
Write-Host "3. Checking @prisma/client resolution..." -ForegroundColor Yellow
Set-Location $RepoRoot
try {
    $clientPath = node -e "console.log(require.resolve('@prisma/client'))" 2>&1
    if ($LASTEXITCODE -eq 0) {
        Write-Host "  ✓ @prisma/client is resolvable" -ForegroundColor Green
        Write-Host "    Path: $clientPath"
    } else {
        Write-Host "  ⚠️  WARN: @prisma/client cannot be resolved" -ForegroundColor Yellow
        Write-Host "    Run: pnpm install"
    }
} catch {
    Write-Host "  ⚠️  WARN: @prisma/client cannot be resolved" -ForegroundColor Yellow
    Write-Host "    Run: pnpm install"
}

# Check 4: Generated Prisma client exists
Write-Host ""
Write-Host "4. Checking generated Prisma client..." -ForegroundColor Yellow
$clientDir = Join-Path $RepoRoot "node_modules\.prisma\client"
$clientIndex = Join-Path $clientDir "index.js"
if ((Test-Path $clientDir) -and (Test-Path $clientIndex)) {
    Write-Host "  ✓ Generated Prisma client found" -ForegroundColor Green
    Write-Host "    Path: $clientDir"
} else {
    Write-Host "  ⚠️  WARN: Generated Prisma client not found" -ForegroundColor Yellow
    Write-Host "    Run: pnpm db:generate"
}

# Check 5: Prisma CLI is available
Write-Host ""
Write-Host "5. Checking Prisma CLI..." -ForegroundColor Yellow
if (Get-Command pnpm -ErrorAction SilentlyContinue) {
    try {
        $version = pnpm exec prisma --version 2>&1 | Select-Object -First 1
        if ($LASTEXITCODE -eq 0) {
            Write-Host "  ✓ Prisma CLI is available" -ForegroundColor Green
            Write-Host "    $version"
        } else {
            Write-Host "  ⚠️  WARN: Prisma CLI not found via pnpm exec" -ForegroundColor Yellow
            Write-Host "    Run: pnpm install"
        }
    } catch {
        Write-Host "  ⚠️  WARN: Prisma CLI not found via pnpm exec" -ForegroundColor Yellow
        Write-Host "    Run: pnpm install"
    }
} else {
    Write-Host "  ⚠️  WARN: pnpm not found in PATH" -ForegroundColor Yellow
}

# Check 6: Package.json scripts
Write-Host ""
Write-Host "6. Checking package.json scripts..." -ForegroundColor Yellow
$dbPackageJson = Join-Path $RepoRoot "packages\db\package.json"
if (Test-Path $dbPackageJson) {
    Set-Location (Join-Path $RepoRoot "packages\db")
    $packageContent = Get-Content $dbPackageJson -Raw
    if ($packageContent -match '"db:generate".*--schema') {
        Write-Host "  ✓ db:generate script uses --schema flag" -ForegroundColor Green
    } else {
        Write-Host "  ❌ ERROR: db:generate script missing --schema flag" -ForegroundColor Red
        $Errors++
    }
}

# Summary
Write-Host ""
Write-Host "=== Validation Summary ===" -ForegroundColor Cyan
if ($Errors -eq 0) {
    Write-Host "✓ All critical checks passed" -ForegroundColor Green
    Write-Host ""
    Write-Host "To ensure everything is set up correctly:"
    Write-Host "  1. Run: pnpm install"
    Write-Host "  2. Run: pnpm db:generate"
    Write-Host "  3. Run: pnpm db:migrate (if database is available)"
    exit 0
} else {
    Write-Host "❌ Found $Errors error(s). Please fix them before proceeding." -ForegroundColor Red
    exit 1
}
