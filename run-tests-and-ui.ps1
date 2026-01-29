# Combined test and UI launcher script
# Run this from the workspace root

$ErrorActionPreference = "Stop"

Write-Host "=== Running Tests ===" -ForegroundColor Cyan
Write-Host ""

# Get short path to avoid encoding issues
$fso = New-Object -ComObject Scripting.FileSystemObject
$workspacePath = "C:\Users\mateo\OneDrive\Documents\Documents Matéo\AFTER STANFORD\Cosmos Grant\Socratic-Trident"
$folder = $fso.GetFolder($workspacePath)
$shortPath = $folder.ShortPath

Write-Host "Workspace short path: $shortPath" -ForegroundColor Yellow
Write-Host ""

# Run tests
Push-Location $shortPath
try {
    Write-Host "Running spec tests..." -ForegroundColor Green
    pnpm --filter @trident/spec test
    
    if ($LASTEXITCODE -eq 0) {
        Write-Host "`n✓ All tests passed!" -ForegroundColor Green
    }
    else {
        Write-Host "`n✗ Some tests failed" -ForegroundColor Red
    }
    
    Write-Host "`n=== Starting UI Dev Server ===" -ForegroundColor Cyan
    Write-Host "UI will be available at http://localhost:8080" -ForegroundColor Yellow
    Write-Host "Press Ctrl+C to stop" -ForegroundColor Yellow
    Write-Host ""
    
    # Start UI
    pnpm --filter @trident/ui dev
}
finally {
    Pop-Location
}
