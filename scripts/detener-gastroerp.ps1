$ErrorActionPreference = 'SilentlyContinue'

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$LogsDir = Join-Path $ProjectRoot 'logs'
$PidsFile = Join-Path $LogsDir 'gastroerp.pids.json'
$EnvFile = Join-Path $ProjectRoot '.env'

$FrontendPort = 5180
$ApiPort = 3080

if (Test-Path -LiteralPath $EnvFile) {
  foreach ($rawLine in Get-Content -LiteralPath $EnvFile) {
    $line = $rawLine.Trim()
    if (-not $line -or $line.StartsWith('#')) { continue }
    $eqIndex = $line.IndexOf('=')
    if ($eqIndex -lt 1) { continue }
    $key = $line.Substring(0, $eqIndex).Trim()
    $val = $line.Substring($eqIndex + 1).Trim().Trim('"').Trim("'")
    $parsed = 0
    if ($key -eq 'VITE_PORT' -and [int]::TryParse($val, [ref]$parsed)) {
      $FrontendPort = $parsed
    } elseif (($key -eq 'PORT' -or $key -eq 'VITE_API_PORT') -and [int]::TryParse($val, [ref]$parsed)) {
      $ApiPort = $parsed
    }
  }
}

$stoppedCount = 0

function Stop-TargetPid {
  param([int]$TargetPid, [string]$Reason)

  if ($TargetPid -le 0) { return }
  $proc = Get-Process -Id $TargetPid -ErrorAction SilentlyContinue
  if ($proc) {
    & taskkill.exe /PID $TargetPid /T /F *> $null
    Write-Host "[OK] Proceso detenido ($Reason): PID $TargetPid ($($proc.ProcessName))" -ForegroundColor Green
    $script:stoppedCount++
  }
}

if (Test-Path -LiteralPath $PidsFile) {
  try {
    $data = Get-Content -LiteralPath $PidsFile -Raw | ConvertFrom-Json
    if ($data.frontendPid) { Stop-TargetPid -TargetPid ([int]$data.frontendPid) -Reason 'Frontend PID guardado' }
    if ($data.backendPid) { Stop-TargetPid -TargetPid ([int]$data.backendPid) -Reason 'Backend PID guardado' }
    if ($data.frontendPort) { $FrontendPort = [int]$data.frontendPort }
    if ($data.apiPort) { $ApiPort = [int]$data.apiPort }
  } catch {
    # Continuar con limpieza por puertos dedicados
  }
  Remove-Item -LiteralPath $PidsFile -Force -ErrorAction SilentlyContinue
}

# Limpiar unicamente procesos residuales de node/tsx/vite/cmd escuchando en los puertos de GastroERP
foreach ($port in @($ApiPort, $FrontendPort)) {
  $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  foreach ($conn in $conns) {
    $ownerPid = [int]$conn.OwningProcess
    $proc = Get-Process -Id $ownerPid -ErrorAction SilentlyContinue
    if ($proc -and ($proc.ProcessName -match '^(node|tsx|vite|cmd)$')) {
      Stop-TargetPid -TargetPid $ownerPid -Reason "Puerto GastroERP $port"
    }
  }
}

if ($stoppedCount -eq 0) {
  Write-Host "[INFO] No habia procesos de GastroERP activos en los puertos $ApiPort y $FrontendPort." -ForegroundColor Cyan
} else {
  Write-Host "[OK] GastroERP detenido ($stoppedCount proceso(s) cerrados). Tus demas apps locales no fueron tocadas." -ForegroundColor Green
}
