# Deployment script for Socratic Trident UI (PowerShell)
# 
# Usage:
#   .\scripts\deploy.ps1 staging
#   .\scripts\deploy.ps1 production
#
# This script builds the UI and prepares it for deployment with environment-specific config.

param(
    [Parameter(Mandatory=$false)]
    [ValidateSet("staging", "production")]
    [string]$Environment = "staging"
)

$ErrorActionPreference = "Stop"

Write-Host "Building UI for $Environment..." -ForegroundColor Cyan

# Build only the UI package (independent of other packages)
Write-Host "Building @trident/ui..." -ForegroundColor Yellow
pnpm --filter @trident/ui build

if ($LASTEXITCODE -ne 0) {
    Write-Host "Build failed!" -ForegroundColor Red
    exit 1
}

# Check if environment-specific config exists
$configFile = "config.$Environment.json"
$distConfigPath = "dist\config.json"

if (Test-Path $configFile) {
    Write-Host "Using environment-specific config: $configFile" -ForegroundColor Green
    Copy-Item $configFile $distConfigPath -Force
} else {
    Write-Host "Warning: $configFile not found" -ForegroundColor Yellow
    
    # Check if example config exists in dist
    $exampleConfig = "dist\config.json.example"
    if (Test-Path $exampleConfig) {
        Write-Host "Using config.json.example as template" -ForegroundColor Yellow
        Copy-Item $exampleConfig $distConfigPath -Force
        Write-Host "Please edit $distConfigPath with $Environment values before deploying" -ForegroundColor Yellow
    } else {
        Write-Host "Error: No config file found." -ForegroundColor Red
        Write-Host "Create $configFile or ensure config.json.example exists in dist/" -ForegroundColor Red
        exit 1
    }
}

Write-Host ""
Write-Host "Build complete! Output in dist/" -ForegroundColor Green
Write-Host ""
Write-Host "Next steps:" -ForegroundColor Cyan
Write-Host "1. Review $distConfigPath" -ForegroundColor White
Write-Host "2. Deploy dist/ directory to $Environment" -ForegroundColor White
Write-Host "3. Verify deployment at /health endpoint" -ForegroundColor White
