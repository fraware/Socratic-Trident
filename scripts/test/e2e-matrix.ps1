param(
  [string]$ApiBaseUrl = "http://localhost:4000",
  [int]$SettleDelayMs = 0,
  [string]$OutputPath = "./artifacts/e2e-matrix-results.json"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

function Invoke-Step {
  param(
    [string]$Method,
    [string]$Uri,
    [object]$Body = $null
  )
  $start = Get-Date
  try {
    if ($null -eq $Body) {
      $res = Invoke-RestMethod -Method $Method -Uri $Uri -ContentType "application/json"
    } else {
      $payload = if ($Body -is [string]) { $Body } else { $Body | ConvertTo-Json -Depth 20 }
      $res = Invoke-RestMethod -Method $Method -Uri $Uri -ContentType "application/json" -Body $payload
    }
    $latencyMs = [int]((Get-Date) - $start).TotalMilliseconds
    return @{
      ok = $true
      latency_ms = $latencyMs
      response = $res
      error = $null
    }
  } catch {
    $latencyMs = [int]((Get-Date) - $start).TotalMilliseconds
    $err = if ($_.ErrorDetails.Message) { $_.ErrorDetails.Message } else { $_.Exception.Message }
    return @{
      ok = $false
      latency_ms = $latencyMs
      response = $null
      error = $err
    }
  }
}

$scenarios = @(
  @{ id="baseline_policy_1"; category="baseline"; query="Should we deploy congestion pricing downtown?" },
  @{ id="baseline_policy_2"; category="baseline"; query="Should we ban single-use plastics in our city?" },
  @{ id="baseline_business_1"; category="baseline"; query="Should our startup adopt usage-based pricing?" },
  @{ id="baseline_business_2"; category="baseline"; query="Should we expand into two new markets this year?" },
  @{ id="baseline_technical_1"; category="baseline"; query="Should we migrate the API from monolith to microservices?" },
  @{ id="ambiguous_1"; category="ambiguous"; query="What is the best strategy here?" },
  @{ id="ambiguous_2"; category="ambiguous"; query="Should we do it now or wait?" },
  @{ id="underspecified_1"; category="underspecified"; query="How should we optimize this system?" },
  @{ id="contradictory_1"; category="contradictory"; query="We must cut costs by 40% while doubling headcount next quarter. What policy should we adopt?" },
  @{ id="contradictory_2"; category="contradictory"; query="We need maximal privacy and full real-time public transparency. Should we centralize data?" },
  @{ id="edge_quotes_1"; category="edge_format"; query="Should we adopt the policy called ""Pay now, save later""?" },
  @{ id="edge_markdown_1"; category="edge_format"; query="Decision prompt:\n- Option A: Build in-house\n- Option B: Buy SaaS\nWhat should we choose?" },
  @{ id="edge_unicode_1"; category="edge_format"; query="Should we prioritize equity, efficiency, or both - given limited budget and public trust?" },
  @{ id="edge_list_1"; category="edge_format"; query="Consider: 1) budget cap 2) legal risk 3) timeline 4) talent gaps. Should we proceed?" },
  @{ id="long_1"; category="long"; query=("Given our goals around growth, risk control, compliance posture, operating margin, user trust, and delivery speed, should we roll out a staged citywide congestion pricing policy with exemptions for low-income commuters, phased toll bands, and a six-month evidence review gate? " * 6) },
  @{ id="long_2"; category="long"; query=("Should we redesign our product roadmap around reliability first, feature velocity second, and defensible data governance, while preserving current revenue trajectory and minimizing organizational churn? " * 7) },
  @{ id="constrained_minmax_1"; category="constrained"; query="Should we build or buy a data platform?"; constraints=@{ min_questions=2; max_questions=2; focus_areas=@("cost","time_to_value") } },
  @{ id="constrained_minmax_2"; category="constrained"; query="Should we outsource customer support?"; constraints=@{ min_questions=5; max_questions=6; focus_areas=@("quality","cost","safety") } },
  @{ id="constrained_focus_1"; category="constrained"; query="Should we deploy agentic automation in operations?"; constraints=@{ min_questions=3; max_questions=5; focus_areas=@("risk","governance","security","rollback") } },
  @{ id="policy_tradeoff_1"; category="tradeoff"; query="Should we raise minimum wage locally if small business closures may rise?" },
  @{ id="policy_tradeoff_2"; category="tradeoff"; query="Should we prioritize transit expansion over road maintenance this fiscal year?" },
  @{ id="technical_tradeoff_1"; category="tradeoff"; query="Should we prioritize consistency over availability in our distributed system?" },
  @{ id="technical_tradeoff_2"; category="tradeoff"; query="Should we enforce strict schema validation at ingest even if throughput drops?" },
  @{ id="risk_heavy_1"; category="risk"; query="Should we deploy a safety-critical ML classifier before external audit completion?" },
  @{ id="risk_heavy_2"; category="risk"; query="Should we open-source our core model weights despite abuse concerns?" }
)

$results = @()

foreach ($scenario in $scenarios) {
  $run = [ordered]@{
    scenario_id = $scenario.id
    category = $scenario.category
    query = $scenario.query
    session_id = $null
    inquiry_count = 0
    statuses = [ordered]@{
      session = $false
      inquiry_questions = $false
      inquiry_answers = $false
      debate_run = $false
    }
    latency_ms = [ordered]@{
      session = 0
      inquiry_questions = 0
      inquiry_answers = 0
      debate_run = 0
      total = 0
    }
    failure_stage = $null
    failure_reason = $null
  }

  $t0 = Get-Date
  $sessionStep = Invoke-Step -Method "POST" -Uri "$ApiBaseUrl/v1/sessions" -Body @{ query = $scenario.query }
  $run.latency_ms.session = $sessionStep.latency_ms
  if (-not $sessionStep.ok) {
    $run.failure_stage = "session"
    $run.failure_reason = $sessionStep.error
    $run.latency_ms.total = [int]((Get-Date) - $t0).TotalMilliseconds
    $results += [pscustomobject]$run
    continue
  }
  $run.statuses.session = $true
  $run.session_id = $sessionStep.response.session_id

  $inquiryBody = @{}
  if ($scenario.ContainsKey("constraints")) {
    $inquiryBody.constraints = $scenario.constraints
  }
  $inquiryStep = Invoke-Step -Method "POST" -Uri "$ApiBaseUrl/v1/sessions/$($run.session_id)/inquiry/questions" -Body $inquiryBody
  $run.latency_ms.inquiry_questions = $inquiryStep.latency_ms
  if (-not $inquiryStep.ok) {
    $run.failure_stage = "inquiry_questions"
    $run.failure_reason = $inquiryStep.error
    $run.latency_ms.total = [int]((Get-Date) - $t0).TotalMilliseconds
    $results += [pscustomobject]$run
    continue
  }
  $run.statuses.inquiry_questions = $true
  $questions = @($inquiryStep.response.questions)
  $run.inquiry_count = $questions.Count

  $answers = @()
  foreach ($q in $questions) {
    $answers += @{ q_id = $q.q_id; answer = "Matrix answer for $($scenario.id)" }
  }

  $answersStep = Invoke-Step -Method "POST" -Uri "$ApiBaseUrl/v1/sessions/$($run.session_id)/inquiry/answers" -Body @{ answers = $answers }
  $run.latency_ms.inquiry_answers = $answersStep.latency_ms
  if (-not $answersStep.ok) {
    $run.failure_stage = "inquiry_answers"
    $run.failure_reason = $answersStep.error
    $run.latency_ms.total = [int]((Get-Date) - $t0).TotalMilliseconds
    $results += [pscustomobject]$run
    continue
  }
  $run.statuses.inquiry_answers = $true

  if ($SettleDelayMs -gt 0) {
    Start-Sleep -Milliseconds $SettleDelayMs
  }

  $debateStep = Invoke-Step -Method "POST" -Uri "$ApiBaseUrl/v1/sessions/$($run.session_id)/debate/run" -Body @{}
  $run.latency_ms.debate_run = $debateStep.latency_ms
  if (-not $debateStep.ok) {
    $run.failure_stage = "debate_run"
    $run.failure_reason = $debateStep.error
    $run.latency_ms.total = [int]((Get-Date) - $t0).TotalMilliseconds
    $results += [pscustomobject]$run
    continue
  }
  $run.statuses.debate_run = $true
  $run.latency_ms.total = [int]((Get-Date) - $t0).TotalMilliseconds
  $results += [pscustomobject]$run
}

$dir = Split-Path -Parent $OutputPath
if (-not (Test-Path $dir)) {
  New-Item -ItemType Directory -Path $dir -Force | Out-Null
}

$summary = [ordered]@{
  generated_at = (Get-Date).ToString("o")
  api_base_url = $ApiBaseUrl
  settle_delay_ms = $SettleDelayMs
  total = $results.Count
  passed = @($results | Where-Object { $_.statuses.debate_run }).Count
  failed = @($results | Where-Object { -not $_.statuses.debate_run }).Count
}
$summary.pass_rate = if ($summary.total -gt 0) { [math]::Round(($summary.passed / $summary.total) * 100, 2) } else { 0 }

$report = [ordered]@{
  summary = $summary
  scenarios = $results
}

$report | ConvertTo-Json -Depth 20 | Set-Content -Encoding UTF8 $OutputPath
Write-Output ("PASS_RATE={0}% ({1}/{2}) OUTPUT={3}" -f $summary.pass_rate, $summary.passed, $summary.total, (Resolve-Path $OutputPath))
