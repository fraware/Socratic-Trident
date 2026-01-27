# Fix Prisma Docker Container Issues (PowerShell version)
# This script helps diagnose and fix Prisma issues in the Docker container

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$ComposeDir = Join-Path $RepoRoot "infra\compose"
$SchemaFile = Join-Path $RepoRoot "packages\db\prisma\schema.prisma"

Write-Host "=== Prisma Docker Fix Script ===" -ForegroundColor Cyan
Write-Host ""

# Step 1: Verify schema has binaryTargets
Write-Host "Step 1: Checking Prisma schema configuration..." -ForegroundColor Yellow
if (Test-Path $SchemaFile) {
    $schemaContent = Get-Content $SchemaFile -Raw
    if ($schemaContent -match "binaryTargets.*linux-musl") {
        Write-Host "✓ Schema has linux-musl binaryTargets configured" -ForegroundColor Green
        $schemaContent -split "`n" | Where-Object { $_ -match "binaryTargets" } | ForEach-Object { Write-Host "  $_" }
    } else {
        Write-Host "ERROR: Schema missing linux-musl binaryTargets!" -ForegroundColor Red
        Write-Host "Please add: binaryTargets = [""native"", ""linux-musl""] to generator client"
        exit 1
    }
} else {
    Write-Host "ERROR: Schema file not found at $SchemaFile" -ForegroundColor Red
    exit 1
}

# Step 2: Regenerate Prisma locally first
Write-Host ""
Write-Host "Step 2: Regenerating Prisma Client locally (with binaryTargets)..." -ForegroundColor Yellow
Set-Location $RepoRoot
pnpm db:generate
if ($LASTEXITCODE -ne 0) {
    Write-Host "ERROR: Failed to generate Prisma Client" -ForegroundColor Red
    exit 1
}

# Step 3: Rebuild Docker container
Write-Host ""
Write-Host "Step 3: Rebuilding Docker container..." -ForegroundColor Yellow
Set-Location $ComposeDir
Write-Host "Running: docker compose -f docker-compose.pilot.yml --env-file .env build api --no-cache" -ForegroundColor Gray
docker compose -f docker-compose.pilot.yml --env-file .env build api --no-cache
if ($LASTEXITCODE -ne 0) {
    Write-Host "ERROR: Docker build failed" -ForegroundColor Red
    exit 1
}

# Step 4: Restart container
Write-Host ""
Write-Host "Step 4: Restarting API container..." -ForegroundColor Yellow
docker compose -f docker-compose.pilot.yml --env-file .env up -d api
if ($LASTEXITCODE -ne 0) {
    Write-Host "ERROR: Failed to restart container" -ForegroundColor Red
    exit 1
}

# Step 5: Wait and check logs
Write-Host ""
Write-Host "Step 5: Waiting 5 seconds for container to start..." -ForegroundColor Yellow
Start-Sleep -Seconds 5

Write-Host ""
Write-Host "Step 6: Checking container logs..." -ForegroundColor Yellow
Write-Host "=== Last 50 lines of API container logs ===" -ForegroundColor Cyan
docker logs trident-pilot-api --tail 50

Write-Host ""
Write-Host "=== Fix Script Complete ===" -ForegroundColor Green
Write-Host ""
Write-Host "If you still see errors, check:" -ForegroundColor Yellow
Write-Host "1. OpenSSL is installed: docker exec trident-pilot-api apk list | grep openssl"
Write-Host "2. Prisma engines exist: docker exec trident-pilot-api ls -la /app/node_modules/@prisma/client/ | grep engine"
Write-Host "3. Container environment: docker exec trident-pilot-api printenv | grep DATABASE_URL"
