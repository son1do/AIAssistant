param(
  [switch]$Install,
  [switch]$Uninstall,
  [switch]$Status,
  [switch]$AtStartup
)

$ErrorActionPreference = "Stop"
$TaskName = "DiscordGeminiBot"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$DistEntry = Join-Path $ProjectRoot "dist\index.js"

function Resolve-NodePath {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if (-not $cmd) {
    throw "node command not found. Please install Node.js."
  }
  return $cmd.Source
}

if ($Uninstall) {
  $existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if ($existing) {
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction Stop
    Write-Host "[STOP] Unregistered scheduled task '$TaskName'."
  } else {
    Write-Host "[INFO] Scheduled task '$TaskName' is not registered."
  }
  exit 0
}

if ($Status) {
  $existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if (-not $existing) {
    Write-Host "[INFO] Scheduled task '$TaskName' is not registered."
    exit 0
  }
  $info = Get-ScheduledTaskInfo -TaskName $TaskName
  Write-Host "TaskName: $TaskName"
  Write-Host "State: $($existing.State)"
  Write-Host "LastRunTime: $($info.LastRunTime)"
  Write-Host "LastTaskResult: $($info.LastTaskResult)"
  exit 0
}

if ($Install) {
  $nodePath = Resolve-NodePath

  Write-Host "[BUILD] Running npm run build..."
  Push-Location $ProjectRoot
  try {
    npm run build
    if ($LASTEXITCODE -ne 0) {
      throw "npm run build failed."
    }
  } finally {
    Pop-Location
  }

  if (-not (Test-Path $DistEntry)) {
    throw "Build output not found: $DistEntry"
  }

  $wscriptExe = Join-Path $env:SystemRoot "System32\wscript.exe"
  $hiddenLauncher = Join-Path $ProjectRoot "scripts\run-hidden.vbs"
  if (-not (Test-Path $hiddenLauncher)) {
    throw "Hidden launcher script not found: $hiddenLauncher"
  }

  $action = New-ScheduledTaskAction `
    -Execute $wscriptExe `
    -Argument "//B //Nologo `"$hiddenLauncher`" --wait `"$nodePath`" `"$DistEntry`"" `
    -WorkingDirectory $ProjectRoot

  $logonTrigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
  $triggers = @($logonTrigger)
  if ($AtStartup) {
    $triggers += New-ScheduledTaskTrigger -AtStartup
  }

  $settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -ExecutionTimeLimit ([TimeSpan]::Zero)

  Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $action `
    -Trigger $triggers `
    -Settings $settings `
    -Description "Auto-start Discord Gemini Bot on Windows logon/startup" `
    -Force `
    -ErrorAction Stop | Out-Null

  Write-Host "[OK] Registered scheduled task '$TaskName' (auto-start on logon$(if ($AtStartup) { ' + system startup' }) & restart on failure)."
  Write-Host "To start now: Start-ScheduledTask -TaskName $TaskName"
  exit 0
}

Write-Host "Usage:"
Write-Host "  Install:   .\scripts\windows-autostart.ps1 -Install [-AtStartup]"
Write-Host "  Status:    .\scripts\windows-autostart.ps1 -Status"
Write-Host "  Uninstall: .\scripts\windows-autostart.ps1 -Uninstall"
