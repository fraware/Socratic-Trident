param(
  [int]$DbPort = 55432
)

$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$dbName = "trident-local-postgres"
$dbUrl = "postgresql://trident:trident_prod@127.0.0.1:$DbPort/trident"

function Wait-ForHttp200 {
  param(
    [Parameter(Mandatory = $true)][string]$Url,
    [Parameter(Mandatory = $true)][int]$TimeoutSeconds
  )

  for ($i = 0; $i -lt $TimeoutSeconds; $i++) {
    try {
      $resp = Invoke-WebRequest -Method GET -Uri $Url -UseBasicParsing -TimeoutSec 2
      if ($resp.StatusCode -eq 200) { return }
    } catch {
      # Keep waiting
    }
    Start-Sleep -Seconds 1
  }

  throw "Timed out waiting for HTTP 200 from $Url"
}

Write-Host "[verify:local] Repo root: $repoRoot"

# Ensure local Postgres container is running (same conventions as dev-up.ps1)
Write-Host "[verify:local] Ensuring local Postgres container '$dbName' on port $DbPort..."
$dockerOk = $false
try {
  docker info *> $null
} catch {
  $dockerOk = $false
}

if ($LASTEXITCODE -eq 0) { $dockerOk = $true }

if (-not $dockerOk) {
  Write-Host "Docker is not reachable. Start Docker Desktop (Linux engine) and retry. (Could not contact Docker API.)"
  exit 1
}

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

Write-Host "[verify:local] Waiting for Postgres TCP readiness..."
$ready = $null
for ($i = 0; $i -lt 30; $i++) {
  $ready = Test-NetConnection -ComputerName 127.0.0.1 -Port $DbPort -WarningAction SilentlyContinue
  if ($ready.TcpTestSucceeded) { break }
  Start-Sleep -Seconds 1
}

if ($null -eq $ready -or -not $ready.TcpTestSucceeded) {
  throw "Postgres TCP readiness failed for 127.0.0.1:$DbPort"
}

$safePathCmd = '$env:PATH = (($env:PATH -split '';'') | Where-Object { $_ -notmatch ''Nodist\\bin'' }) -join '';'''

Write-Host "[verify:local] Running DB migrate deploy..."
powershell -NoProfile -ExecutionPolicy Bypass -Command "$safePathCmd; `$env:DATABASE_URL='$dbUrl'; pnpm --filter @trident/db db:migrate:deploy"

Write-Host "[verify:local] Starting API..."
$apiProcess = Start-Process powershell `
  -WorkingDirectory $repoRoot `
  -PassThru `
  -WindowStyle Hidden `
  -ArgumentList @(
    "-NoExit",
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-Command",
    "$safePathCmd; `$env:DATABASE_URL='$dbUrl'; `$env:PORT='4000'; pnpm --filter @trident/api dev"
  )

try {
  Write-Host "[verify:local] Waiting for API health..."
  Wait-ForHttp200 -Url "http://localhost:4000/health" -TimeoutSeconds 60

  Write-Host "[verify:local] Posting one session..."
  $sessionResp = Invoke-RestMethod `
    -Method Post `
    -Uri "http://localhost:4000/v1/sessions" `
    -ContentType "application/json" `
    -Body (ConvertTo-Json @{ query = "verify:local - $(Get-Date -Format o)" })

  if (-not $sessionResp.session_id) {
    throw "POST /v1/sessions succeeded but response missing session_id"
  }
  if (-not $sessionResp.created_at) {
    throw "POST /v1/sessions succeeded but response missing created_at"
  }

  Write-Host "[verify:local] SUCCESS - session_id=$($sessionResp.session_id)"
} finally {
  # Best-effort shutdown (keeps the one-command workflow clean)
  if ($null -ne $apiProcess -and -not $apiProcess.HasExited) {
    try { Stop-Process -Id $apiProcess.Id -Force } catch { }
  }
}

