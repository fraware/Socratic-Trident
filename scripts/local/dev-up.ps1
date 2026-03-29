param(
  [int]$DbPort = 55432
)

$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
$dbName = "trident-local-postgres"
$dbUrl = "postgresql://trident:trident_prod@127.0.0.1:$DbPort/trident"

Write-Host "[dev-up] Repo root: $repoRoot"
Write-Host "[dev-up] Ensuring local Postgres container '$dbName' on port $DbPort..."

$existing = docker ps -a --filter "name=^/$dbName$" --format "{{.Names}}"
if (-not $existing) {
  docker run -d --name $dbName `
    -e POSTGRES_USER=trident `
    -e POSTGRES_PASSWORD=trident_prod `
    -e POSTGRES_DB=trident `
    -p "${DbPort}:5432" `
    postgres:16-alpine | Out-Null
} else {
  docker start $dbName | Out-Null
}

Write-Host "[dev-up] Waiting for Postgres TCP readiness..."
for ($i = 0; $i -lt 30; $i++) {
  $ready = Test-NetConnection -ComputerName 127.0.0.1 -Port $DbPort -WarningAction SilentlyContinue
  if ($ready.TcpTestSucceeded) { break }
  Start-Sleep -Seconds 1
}

$safePathCmd = '$env:PATH = (($env:PATH -split '';'' ) | Where-Object { $_ -notmatch ''Nodist\\bin'' }) -join '';'''
$migrateCmd = "$safePathCmd; `$env:DATABASE_URL='$dbUrl'; pnpm --filter @trident/db exec prisma db push"
# API requires DATABASE_URL at process start (env validation + Prisma); migrations alone do not set it for this shell.
$apiCmd = "$safePathCmd; `$env:DATABASE_URL='$dbUrl'; pnpm --filter @trident/api dev"
$ledgerCmd = "$safePathCmd; pnpm --filter @trident/ledger dev"
$uiCmd = "$safePathCmd; pnpm --filter @trident/ui dev"

Write-Host "[dev-up] Syncing Prisma schema to local DB..."
powershell -NoProfile -ExecutionPolicy Bypass -Command $migrateCmd

Write-Host "[dev-up] Launching API, Ledger, and UI terminals..."
Start-Process powershell -WorkingDirectory $repoRoot -ArgumentList @("-NoExit", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", $apiCmd)
Start-Process powershell -WorkingDirectory $repoRoot -ArgumentList @("-NoExit", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", $ledgerCmd)
Start-Process powershell -WorkingDirectory $repoRoot -ArgumentList @("-NoExit", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", $uiCmd)

Write-Host "[dev-up] Done. Services are starting in new terminals."
Write-Host "[dev-up] API:    http://localhost:4000/health"
Write-Host "[dev-up] Ledger: http://localhost:4001/health"
