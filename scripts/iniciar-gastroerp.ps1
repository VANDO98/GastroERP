param(
  [switch]$NoBrowser,
  [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$LogsDir = Join-Path $ProjectRoot 'logs'
$PidsFile = Join-Path $LogsDir 'gastroerp.pids.json'
$EnvFile = Join-Path $ProjectRoot '.env'

function Read-GastroEnvPorts {
  param([string]$Path)

  $frontend = 5180
  $api = 3080

  if (Test-Path -LiteralPath $Path) {
    foreach ($rawLine in Get-Content -LiteralPath $Path) {
      $line = $rawLine.Trim()
      if (-not $line -or $line.StartsWith('#')) { continue }
      $eqIndex = $line.IndexOf('=')
      if ($eqIndex -lt 1) { continue }
      $key = $line.Substring(0, $eqIndex).Trim()
      $val = $line.Substring($eqIndex + 1).Trim().Trim('"').Trim("'")
      $parsed = 0
      if ($key -eq 'VITE_PORT' -and [int]::TryParse($val, [ref]$parsed)) {
        $frontend = $parsed
      } elseif (($key -eq 'PORT' -or $key -eq 'VITE_API_PORT') -and [int]::TryParse($val, [ref]$parsed)) {
        $api = $parsed
      }
    }
  }

  return @{
    FrontendPort = $frontend
    ApiPort      = $api
  }
}

function Test-TcpPortOpen {
  param(
    [string]$HostName = '127.0.0.1',
    [int]$Port,
    [int]$TimeoutMs = 300
  )

  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $asyncResult = $client.BeginConnect($HostName, $Port, $null, $null)
    if ($asyncResult.AsyncWaitHandle.WaitOne($TimeoutMs, $false)) {
      $client.EndConnect($asyncResult)
      return $true
    }
    return $false
  } catch {
    return $false
  } finally {
    $client.Dispose()
  }
}

function Invoke-DirectLocalHttpGet {
  param(
    [string]$Url,
    [int]$TimeoutMs = 2000
  )

  $request = [System.Net.WebRequest]::Create($Url)
  $request.Method = 'GET'
  $request.Proxy = $null
  $request.Timeout = $TimeoutMs

  $response = $request.GetResponse()
  try {
    $status = [int]([System.Net.HttpWebResponse]$response).StatusCode
    $reader = New-Object System.IO.StreamReader($response.GetResponseStream())
    try {
      $body = $reader.ReadToEnd()
    } finally {
      $reader.Dispose()
    }
    return @{
      StatusCode = $status
      Content    = $body
    }
  } finally {
    $response.Dispose()
  }
}

function Test-GastroBackendReady {
  param([int]$Port)

  try {
    $resp = Invoke-DirectLocalHttpGet -Url "http://127.0.0.1:$Port/api/vault/status"
    if ($resp.StatusCode -ne 200) { return $false }
    $json = $resp.Content | ConvertFrom-Json
    return ($null -ne $json) -and ($json.PSObject.Properties.Name -contains 'unlocked')
  } catch {
    return $false
  }
}

function Test-HttpFrontendReady {
  param([int]$Port)

  try {
    $resp = Invoke-DirectLocalHttpGet -Url "http://127.0.0.1:$Port/"
    return ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 400)
  } catch {
    return $false
  }
}

function Get-PortOwnerInfo {
  param([int]$Port)

  try {
    $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($conn) {
      $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
      $name = if ($proc) { $proc.ProcessName } else { 'desconocido' }
      return "PID $($conn.OwningProcess) ($name)"
    }
  } catch {
    # Ignorar si NetTCPIP no esta disponible
  }
  return 'otro proceso'
}

function Get-PrimaryLanIp {
  try {
    $ipObj = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
      Where-Object {
        $_.IPAddress -notlike '127.*' -and
        $_.IPAddress -notlike '169.254.*' -and
        $_.PrefixOrigin -ne 'WellKnown'
      } |
      Sort-Object -Property InterfaceMetric |
      Select-Object -First 1
    if ($ipObj) { return $ipObj.IPAddress }
  } catch {
    # Fallback silencioso
  }
  return $null
}

function Stop-ProcessTreeByPid {
  param([int]$TargetPid)

  if ($TargetPid -le 0) { return }
  try {
    $exists = Get-Process -Id $TargetPid -ErrorAction SilentlyContinue
    if ($exists) {
      & taskkill.exe /PID $TargetPid /T /F *> $null
    }
  } catch {
    # Ignorar si ya finalizo
  }
}

function Show-TailLogs {
  param(
    [string]$Label,
    [string]$OutPath,
    [string]$ErrPath,
    [int]$Lines = 20
  )

  Write-Host "`n--- Ultimas lineas ($Label) ---" -ForegroundColor Cyan
  if (Test-Path -LiteralPath $OutPath) {
    $outContent = Get-Content -LiteralPath $OutPath -Tail $Lines -ErrorAction SilentlyContinue
    if ($outContent) { $outContent | ForEach-Object { Write-Host "  $_" } }
  }
  if (Test-Path -LiteralPath $ErrPath) {
    $errContent = Get-Content -LiteralPath $ErrPath -Tail $Lines -ErrorAction SilentlyContinue
    if ($errContent) {
      Write-Host "  [stderr]:" -ForegroundColor Yellow
      $errContent | ForEach-Object { Write-Host "  $_" -ForegroundColor Yellow }
    }
  }
}

$ports = Read-GastroEnvPorts -Path $EnvFile
$FrontendPort = $ports.FrontendPort
$ApiPort = $ports.ApiPort

Write-Host '=======================================================' -ForegroundColor Cyan
Write-Host '  Lanzador Local de GastroERP' -ForegroundColor Cyan
Write-Host "  Proyecto : $ProjectRoot"
Write-Host "  Puertos  : Frontend=$FrontendPort | Backend API=$ApiPort"
Write-Host '=======================================================' -ForegroundColor Cyan

if (-not (Get-Command node -ErrorAction SilentlyContinue) -or -not (Get-Command npm -ErrorAction SilentlyContinue)) {
  Write-Host '[ERROR] No se encontro Node.js o npm en el PATH del sistema.' -ForegroundColor Red
  exit 1
}

if (-not (Test-Path -LiteralPath (Join-Path $ProjectRoot 'node_modules'))) {
  Write-Host '[INFO] Carpeta node_modules no encontrada. Ejecutando npm install...' -ForegroundColor Yellow
  Push-Location $ProjectRoot
  try {
    & npm install
    if ($LASTEXITCODE -ne 0) {
      Write-Host '[ERROR] Fallo npm install.' -ForegroundColor Red
      exit 1
    }
  } finally {
    Pop-Location
  }
}

New-Item -ItemType Directory -Path $LogsDir -Force | Out-Null
$BackendOut = Join-Path $LogsDir 'backend.out.log'
$BackendErr = Join-Path $LogsDir 'backend.err.log'
$FrontendOut = Join-Path $LogsDir 'frontend.out.log'
$FrontendErr = Join-Path $LogsDir 'frontend.err.log'

$apiBusy = Test-TcpPortOpen -Port $ApiPort
$frontBusy = Test-TcpPortOpen -Port $FrontendPort

if ($apiBusy -and $frontBusy -and (Test-GastroBackendReady -Port $ApiPort)) {
  $localUrl = "http://localhost:$FrontendPort"
  Write-Host "[OK] GastroERP ya se encuentra en ejecucion en $localUrl" -ForegroundColor Green
  if (-not $NoBrowser) {
    Start-Process $localUrl
  }
  exit 0
}

if ($apiBusy) {
  $owner = Get-PortOwnerInfo -Port $ApiPort
  Write-Host "[ERROR] El puerto backend $ApiPort ya esta ocupado por $owner." -ForegroundColor Red
  Write-Host 'Puedes cambiar PORT y VITE_API_PORT en .env, o ejecutar Detener-GastroERP.bat si es una instancia anterior.' -ForegroundColor Yellow
  exit 1
}

if ($frontBusy) {
  $owner = Get-PortOwnerInfo -Port $FrontendPort
  Write-Host "[ERROR] El puerto frontend $FrontendPort ya esta ocupado por $owner." -ForegroundColor Red
  Write-Host 'Puedes cambiar VITE_PORT en .env, o ejecutar Detener-GastroERP.bat si es una instancia anterior.' -ForegroundColor Yellow
  exit 1
}

$backendProc = $null
$frontendProc = $null

try {
  Write-Host "[1/2] Iniciando servidor Backend + SQLite (puerto $ApiPort)..." -ForegroundColor White
  $backendProc = Start-Process -FilePath 'cmd.exe' `
    -ArgumentList '/c', 'npm', 'run', 'server' `
    -WorkingDirectory $ProjectRoot `
    -WindowStyle Hidden `
    -RedirectStandardOutput $BackendOut `
    -RedirectStandardError $BackendErr `
    -PassThru

  Write-Host "[2/2] Iniciando interfaz Frontend Vite (puerto $FrontendPort)..." -ForegroundColor White
  $frontendProc = Start-Process -FilePath 'cmd.exe' `
    -ArgumentList '/c', 'npm', 'run', 'dev' `
    -WorkingDirectory $ProjectRoot `
    -WindowStyle Hidden `
    -RedirectStandardOutput $FrontendOut `
    -RedirectStandardError $FrontendErr `
    -PassThru

  $pidPayload = @{
    backendPid   = $backendProc.Id
    frontendPid  = $frontendProc.Id
    apiPort      = $ApiPort
    frontendPort = $FrontendPort
    startedAt    = (Get-Date).ToString('o')
  } | ConvertTo-Json
  Set-Content -LiteralPath $PidsFile -Value $pidPayload -Encoding UTF8

  $maxWaitSec = 30
  $deadline = (Get-Date).AddSeconds($maxWaitSec)
  $backendReady = $false
  $frontendReady = $false

  Write-Host 'Esperando que los servicios respondan...' -ForegroundColor DarkGray
  while ((Get-Date) -lt $deadline) {
    if ($backendProc.HasExited) {
      Write-Host "[ERROR] El servidor backend se cerro inesperadamente (codigo $($backendProc.ExitCode))." -ForegroundColor Red
      Show-TailLogs -Label 'Backend' -OutPath $BackendOut -ErrPath $BackendErr
      exit 1
    }
    if ($frontendProc.HasExited) {
      Write-Host "[ERROR] El servidor frontend se cerro inesperadamente (codigo $($frontendProc.ExitCode))." -ForegroundColor Red
      Show-TailLogs -Label 'Frontend' -OutPath $FrontendOut -ErrPath $FrontendErr
      exit 1
    }

    if (-not $backendReady) {
      $backendReady = Test-GastroBackendReady -Port $ApiPort
    }
    if (-not $frontendReady) {
      $frontendReady = Test-HttpFrontendReady -Port $FrontendPort
    }

    if ($backendReady -and $frontendReady) { break }
    Start-Sleep -Milliseconds 500
  }

  if (-not ($backendReady -and $frontendReady)) {
    Write-Host "[ERROR] Tiempo de espera agotado (${maxWaitSec}s). Backend listo: $backendReady | Frontend listo: $frontendReady" -ForegroundColor Red
    Show-TailLogs -Label 'Backend' -OutPath $BackendOut -ErrPath $BackendErr
    Show-TailLogs -Label 'Frontend' -OutPath $FrontendOut -ErrPath $FrontendErr
    exit 1
  }

  $localUrl = "http://localhost:$FrontendPort"
  $lanIp = Get-PrimaryLanIp

  Write-Host ''
  Write-Host '=======================================================' -ForegroundColor Green
  Write-Host '  GastroERP activo y listo para operar' -ForegroundColor Green
  Write-Host "  PC Local : $localUrl" -ForegroundColor White
  if ($lanIp) {
    Write-Host "  Red LAN  : http://${lanIp}:$FrontendPort" -ForegroundColor White
  }
  Write-Host "  API/WS   : http://localhost:$ApiPort" -ForegroundColor DarkGray
  Write-Host "  Logs     : $LogsDir" -ForegroundColor DarkGray
  Write-Host '=======================================================' -ForegroundColor Green

  if (-not $NoBrowser) {
    Start-Process $localUrl
  }

  if ($CheckOnly) {
    Write-Host '[CHECK] Verificacion de arranque completada con exito. Deteniendo servidores de prueba...' -ForegroundColor Cyan
    exit 0
  }

  while ($true) {
    Write-Host ''
    Write-Host 'Opciones: [A] Abrir en navegador  |  [L] Ver logs recientes  |  [S] Detener y salir' -ForegroundColor Cyan
    $choice = (Read-Host 'Selecciona una opcion').Trim().ToUpperInvariant()

    switch ($choice) {
      'A' {
        Start-Process $localUrl
      }
      'L' {
        Show-TailLogs -Label 'Backend' -OutPath $BackendOut -ErrPath $BackendErr -Lines 15
        Show-TailLogs -Label 'Frontend' -OutPath $FrontendOut -ErrPath $FrontendErr -Lines 15
      }
      'S' {
        Write-Host 'Deteniendo GastroERP...' -ForegroundColor Yellow
        return
      }
      default {
        Write-Host 'Opcion no reconocida. Usa A, L o S.' -ForegroundColor DarkYellow
      }
    }
  }
} finally {
  if ($frontendProc) {
    Stop-ProcessTreeByPid -TargetPid $frontendProc.Id
  }
  if ($backendProc) {
    Stop-ProcessTreeByPid -TargetPid $backendProc.Id
  }
  if (Test-Path -LiteralPath $PidsFile) {
    Remove-Item -LiteralPath $PidsFile -Force -ErrorAction SilentlyContinue
  }
  Write-Host '[OK] Servidores de GastroERP detenidos limpiamente.' -ForegroundColor Green
}
