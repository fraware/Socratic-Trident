# Test runner script to bypass path encoding issues
# Run this from the packages/spec directory

$ErrorActionPreference = "Stop"

Write-Host "Running compatibility matrix and contract tests..." -ForegroundColor Green

# Run tests
pnpm test

if ($LASTEXITCODE -eq 0) {
    Write-Host "`nAll tests passed!" -ForegroundColor Green
} else {
    Write-Host "`nSome tests failed. Exit code: $LASTEXITCODE" -ForegroundColor Red
    exit $LASTEXITCODE
}
