# Helpdesk screen prototype: a small local server for the Halo SANDBOX.
#
# Runs on this laptop only (http://localhost:8090). It logs into Halo with the
# sandbox API application, runs the two screen reports, and gives the page
# just the rows. The client secret stays in this script's memory and is never
# sent to the browser. Nothing is hosted anywhere and nothing is written to
# disk apart from what PowerShell itself does.
#
# Settings come from .env.local at the root of the repo (never committed):
#   HALO_URL                 e.g. https://linneysandbox.haloitsm.com
#   HALO_CLIENT_ID
#   HALO_CLIENT_SECRET
#   HALO_SUMMARY_REPORT_ID   "Screen - helpdesk summary"
#   HALO_TICKETS_REPORT_ID   "Screen - open tickets"
#   HALO_SCOPE               optional, defaults to "all"
#
# Start it with start.cmd (or: powershell -ExecutionPolicy Bypass -File serve.ps1)
# and stop it with Ctrl+C or by closing the window.

param(
  [int]$Port = 8090,
  [int]$CacheSeconds = 120,
  [switch]$Open
)

$ErrorActionPreference = 'Stop'
# Windows PowerShell 5.1 may not offer TLS 1.2 by default; Halo needs it.
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$envFile = Join-Path $here '..\..\.env.local'

function Read-EnvFile($path) {
  $vars = @{}
  if (-not (Test-Path -LiteralPath $path)) { return $vars }
  foreach ($line in [IO.File]::ReadAllLines((Resolve-Path -LiteralPath $path).Path)) {
    $t = $line.Trim()
    if (-not $t -or $t.StartsWith('#') -or -not $t.Contains('=')) { continue }
    $k, $v = $t -split '=', 2
    $v = $v.Trim()
    if (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'"))) { $v = $v.Substring(1, $v.Length - 2) }
    $vars[$k.Trim()] = $v
  }
  return $vars
}

$cfg = Read-EnvFile $envFile
$haloUrl = ([string]$cfg['HALO_URL']).TrimEnd('/')
$clientId = [string]$cfg['HALO_CLIENT_ID']
$clientSecret = [string]$cfg['HALO_CLIENT_SECRET']
$summaryId = [string]$cfg['HALO_SUMMARY_REPORT_ID']
$ticketsId = [string]$cfg['HALO_TICKETS_REPORT_ID']
$scope = if ($cfg['HALO_SCOPE']) { [string]$cfg['HALO_SCOPE'] } else { 'all' }

$missing = @()
foreach ($pair in @(@('HALO_URL', $haloUrl), @('HALO_CLIENT_ID', $clientId), @('HALO_CLIENT_SECRET', $clientSecret), @('HALO_SUMMARY_REPORT_ID', $summaryId), @('HALO_TICKETS_REPORT_ID', $ticketsId))) {
  if (-not $pair[1]) { $missing += $pair[0] }
}

# Prototype guard: the sandbox only, until the live setup is approved.
if ($haloUrl -and $haloUrl -notmatch 'sandbox') {
  Write-Host "HALO_URL doesn't look like the sandbox ($haloUrl). This prototype is for the sandbox only." -ForegroundColor Red
  exit 1
}

$token = $null
$tokenExpires = [DateTime]::MinValue
$cache = $null
$cacheAt = [DateTime]::MinValue

function Get-HaloToken {
  if ($script:token -and [DateTime]::UtcNow -lt $script:tokenExpires) { return $script:token }
  $body = @{ grant_type = 'client_credentials'; client_id = $clientId; client_secret = $clientSecret; scope = $scope }
  $r = Invoke-RestMethod -Method Post -Uri "$haloUrl/auth/token" -Body $body -ContentType 'application/x-www-form-urlencoded' -TimeoutSec 20
  if (-not $r.access_token) { throw 'Halo did not return an access token.' }
  $script:token = $r.access_token
  $life = if ($r.expires_in) { [int]$r.expires_in } else { 3600 }
  $script:tokenExpires = [DateTime]::UtcNow.AddSeconds([Math]::Max(60, $life - 60))
  return $script:token
}

# Runs a saved Halo report and returns its rows. Halo's reply has varied
# between versions, so the rows are looked for in the usual places.
function Get-ReportRows($reportId) {
  $t = Get-HaloToken
  $r = Invoke-RestMethod -Method Get -Uri "$haloUrl/api/Report/$($reportId)?loadreport=true" -Headers @{ Authorization = "Bearer $t" } -TimeoutSec 30
  if ($r.report -and $r.report.rows) { return @($r.report.rows) }
  if ($r.rows) { return @($r.rows) }
  if ($r.report -and $r.report.data) { return @($r.report.data) }
  if ($r -is [array]) { return @($r) }
  return @()
}

function Get-Data {
  if ($script:cache -and ([DateTime]::UtcNow - $script:cacheAt).TotalSeconds -lt $CacheSeconds) { return $script:cache }
  $result = [ordered]@{ updatedAt = [DateTime]::UtcNow.ToString('o'); summary = @(); tickets = @(); error = $null }
  try {
    if ($missing.Count) { throw ("Missing in .env.local: " + ($missing -join ', ')) }
    $result.summary = @(Get-ReportRows $summaryId)
    $result.tickets = @(Get-ReportRows $ticketsId)
    $script:cache = $result
    $script:cacheAt = [DateTime]::UtcNow
  } catch {
    $msg = $_.Exception.Message
    if ($_.Exception.Response) {
      try { $msg = "Halo returned $([int]$_.Exception.Response.StatusCode) $($_.Exception.Response.StatusDescription)" } catch {}
    }
    Write-Host "  Halo request failed: $msg" -ForegroundColor Yellow
    # Keep showing the last good data, flagged with the problem.
    if ($script:cache) {
      $stale = [ordered]@{}
      foreach ($k in $script:cache.Keys) { $stale[$k] = $script:cache[$k] }
      $stale.error = $msg
      return $stale
    }
    $result.error = $msg
  }
  return $result
}

function Send-Response($ctx, [int]$status, [string]$type, [byte[]]$bytes) {
  $res = $ctx.Response
  $res.StatusCode = $status
  $res.ContentType = $type
  $res.Headers['Cache-Control'] = 'no-store'
  $res.ContentLength64 = $bytes.Length
  $res.OutputStream.Write($bytes, 0, $bytes.Length)
  $res.OutputStream.Close()
}

$listener = New-Object Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
try { $listener.Start() } catch {
  Write-Host "Couldn't start on port $Port. Is it already running in another window?" -ForegroundColor Red
  exit 1
}

Write-Host ''
Write-Host "Helpdesk screen prototype running: http://localhost:$Port/" -ForegroundColor Green
Write-Host "  Sample data, no Halo needed:     http://localhost:$Port/?demo=1"
if ($missing.Count) { Write-Host ("  Not connected yet. Add to .env.local: " + ($missing -join ', ')) -ForegroundColor Yellow }
else { Write-Host "  Halo: $haloUrl (reports $summaryId and $ticketsId)" }
Write-Host '  Stop with Ctrl+C or close this window.'
Write-Host ''
if ($Open) { Start-Process "http://localhost:$Port/" }

$page = Join-Path $here 'helpdesk.html'
try {
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    try {
      $path = $ctx.Request.Url.AbsolutePath
      if ($path -eq '/' -or $path -eq '/helpdesk.html') {
        Send-Response $ctx 200 'text/html; charset=utf-8' ([IO.File]::ReadAllBytes($page))
      } elseif ($path -eq '/data') {
        $json = ConvertTo-Json -InputObject (Get-Data) -Depth 6 -Compress
        Send-Response $ctx 200 'application/json; charset=utf-8' ([Text.Encoding]::UTF8.GetBytes($json))
      } else {
        Send-Response $ctx 404 'text/plain' ([Text.Encoding]::UTF8.GetBytes('Not found'))
      }
    } catch {
      Write-Host "  Request error: $($_.Exception.Message)" -ForegroundColor Yellow
      try { Send-Response $ctx 500 'text/plain' ([Text.Encoding]::UTF8.GetBytes('Server error')) } catch {}
    }
  }
} finally {
  $listener.Stop()
}
