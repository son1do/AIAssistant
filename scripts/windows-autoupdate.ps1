param(
  [switch]$Install,
  [switch]$Uninstall,
  [switch]$Status,
  [switch]$RunOnce,
  [int]$IntervalMinutes = 3,
  [string]$Branch = "main"
)

$ErrorActionPreference = "Stop"
$UpdateTaskName = "DiscordGeminiBotAutoUpdate"
$BotTaskName = "DiscordGeminiBot"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ScriptPath = Join-Path $PSScriptRoot "windows-autoupdate.ps1"
$LogDir = Join-Path $ProjectRoot "logs"
$LogFile = Join-Path $LogDir "autoupdate.log"
$LockFile = Join-Path $ProjectRoot "data\autoupdate.lock"
$BotLockFile = Join-Path $ProjectRoot "data\bot.lock"
$DistEntry = Join-Path $ProjectRoot "dist\index.js"

function Write-UpdateLog {
  param(
    [string]$Level,
    [string]$Message
  )
  if (-not (Test-Path $LogDir)) {
    New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
  }
  $ts = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
  $line = "[$ts] [$Level] $Message"
  Add-Content -Path $LogFile -Value $line -Encoding UTF8
  Write-Host $line
}

function Test-BotProcessRunning {
  if (Test-Path $BotLockFile) {
    try {
      $lockJson = Get-Content -Path $BotLockFile -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($lockJson.pid) {
        $proc = Get-Process -Id ([int]$lockJson.pid) -ErrorAction SilentlyContinue
        if ($proc) {
          return $true
        }
      }
    } catch {
      # Ignore lock read failure
    }
  }
  try {
    $escaped = [Regex]::Escape($DistEntry)
    $matched = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
      Where-Object { $_.CommandLine -and $_.CommandLine -match $escaped }
    if ($matched) {
      return $true
    }
  } catch {
    # Ignore CIM failure
  }
  return $false
}

function Stop-RunningBotProcess {
  $botTask = Get-ScheduledTask -TaskName $BotTaskName -ErrorAction SilentlyContinue
  if ($botTask) {
    Stop-ScheduledTask -TaskName $BotTaskName -ErrorAction SilentlyContinue
  }

  $stoppedAny = $false
  if (Test-Path $BotLockFile) {
    try {
      $lockJson = Get-Content -Path $BotLockFile -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($lockJson.pid) {
        $proc = Get-Process -Id ([int]$lockJson.pid) -ErrorAction SilentlyContinue
        if ($proc) {
          Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
          $stoppedAny = $true
        }
      }
    } catch {
      # Ignore lock read failure
    }
    Remove-Item -Path $BotLockFile -Force -ErrorAction SilentlyContinue
  }

  try {
    $escaped = [Regex]::Escape($DistEntry)
    $leftovers = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
      Where-Object { $_.CommandLine -and $_.CommandLine -match $escaped }
    foreach ($p in $leftovers) {
      Stop-Process -Id ([int]$p.ProcessId) -Force -ErrorAction SilentlyContinue
      $stoppedAny = $true
    }
  } catch {
    # Ignore CIM failure
  }

  if ($stoppedAny) {
    Start-Sleep -Seconds 2
  }
}

function Start-BotProcess {
  $botTask = Get-ScheduledTask -TaskName $BotTaskName -ErrorAction SilentlyContinue
  if ($botTask) {
    Start-ScheduledTask -TaskName $BotTaskName
    Write-UpdateLog "INFO" "Restarted scheduled task '$BotTaskName'."
    return
  }

  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  if (-not $nodeCmd) {
    throw "node command not found."
  }
  $wscriptExe = Join-Path $env:SystemRoot "System32\wscript.exe"
  $hiddenLauncher = Join-Path $ProjectRoot "scripts\run-hidden.vbs"
  if (Test-Path $hiddenLauncher) {
    Start-Process -FilePath $wscriptExe -ArgumentList "//B //Nologo `"$hiddenLauncher`" --nowait `"$($nodeCmd.Source)`" `"$DistEntry`"" -WorkingDirectory $ProjectRoot
  } else {
    Start-Process -FilePath $nodeCmd.Source -ArgumentList "`"$DistEntry`"" -WorkingDirectory $ProjectRoot -WindowStyle Hidden
  }
  Write-UpdateLog "INFO" "Restarted Bot process in background."
}

if ($Uninstall) {
  $existing = Get-ScheduledTask -TaskName $UpdateTaskName -ErrorAction SilentlyContinue
  if ($existing) {
    Stop-ScheduledTask -TaskName $UpdateTaskName -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $UpdateTaskName -Confirm:$false -ErrorAction Stop
    Write-Host "[STOP] Unregistered scheduled task '$UpdateTaskName'."
  } else {
    Write-Host "[INFO] Scheduled task '$UpdateTaskName' is not registered."
  }
  exit 0
}

if ($Status) {
  $existing = Get-ScheduledTask -TaskName $UpdateTaskName -ErrorAction SilentlyContinue
  if (-not $existing) {
    Write-Host "[INFO] Scheduled task '$UpdateTaskName' is not registered."
  } else {
    $info = Get-ScheduledTaskInfo -TaskName $UpdateTaskName
    Write-Host "TaskName: $UpdateTaskName"
    Write-Host "State: $($existing.State)"
    Write-Host "LastRunTime: $($info.LastRunTime)"
    Write-Host "NextRunTime: $($info.NextRunTime)"
    Write-Host "LastTaskResult: $($info.LastTaskResult)"
  }
  if (Test-Path $LogFile) {
    Write-Host ""
    Write-Host "--- Recent Log ($LogFile) ---"
    Get-Content -Path $LogFile -Tail 10 -Encoding UTF8
  }
  exit 0
}

if ($Install) {
  if ($IntervalMinutes -lt 1 -or $IntervalMinutes -gt 1440) {
    throw "IntervalMinutes must be between 1 and 1440."
  }

  $psExe = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
  $wscriptExe = Join-Path $env:SystemRoot "System32\wscript.exe"
  $hiddenLauncher = Join-Path $ProjectRoot "scripts\run-hidden.vbs"
  if (-not (Test-Path $hiddenLauncher)) {
    throw "Hidden launcher script not found: $hiddenLauncher"
  }
  $args = "//B //Nologo `"$hiddenLauncher`" --wait `"$psExe`" -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$ScriptPath`" -RunOnce -Branch `"$Branch`""

  $action = New-ScheduledTaskAction `
    -Execute $wscriptExe `
    -Argument $args `
    -WorkingDirectory $ProjectRoot

  try {
    $trigger = New-ScheduledTaskTrigger `
      -Once `
      -At ((Get-Date).AddMinutes(1)) `
      -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes)
  } catch {
    $trigger = New-ScheduledTaskTrigger `
      -Once `
      -At ((Get-Date).AddMinutes(1)) `
      -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes) `
      -RepetitionDuration (New-TimeSpan -Days 3650)
  }

  $logonTrigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME

  $settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 10)

  Register-ScheduledTask `
    -TaskName $UpdateTaskName `
    -Action $action `
    -Trigger @($trigger, $logonTrigger) `
    -Settings $settings `
    -Description "Poll GitHub ($Branch) for new commits, pull, build, and restart Discord Gemini Bot" `
    -Force `
    -ErrorAction Stop | Out-Null

  Write-Host "[OK] Registered auto-update task '$UpdateTaskName' (checks origin/$Branch every $IntervalMinutes min)."
  Write-Host "To run once now: .\scripts\windows-autoupdate.ps1 -RunOnce"
  exit 0
}

if ($RunOnce) {
  $dataDir = Split-Path -Parent $LockFile
  if (-not (Test-Path $dataDir)) {
    New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
  }

  if (Test-Path $LockFile) {
    $lockAge = (Get-Date) - (Get-Item $LockFile).LastWriteTime
    if ($lockAge.TotalMinutes -lt 10) {
      exit 0
    }
    Remove-Item -Path $LockFile -Force -ErrorAction SilentlyContinue
  }

  Set-Content -Path $LockFile -Value $PID -Encoding ASCII
  Push-Location $ProjectRoot
  try {
    git fetch origin $Branch --quiet
    if ($LASTEXITCODE -ne 0) {
      Write-UpdateLog "ERROR" "git fetch origin $Branch failed."
      exit 1
    }

    $localHead = (git rev-parse HEAD).Trim()
    $remoteHead = (git rev-parse "origin/$Branch").Trim()
    if ($localHead -eq $remoteHead) {
      if (-not (Test-BotProcessRunning)) {
        Write-UpdateLog "WARN" "Bot process is not running. Starting automatically..."
        Start-BotProcess
      }
      exit 0
    }

    $shortOld = $localHead.Substring(0, [Math]::Min(7, $localHead.Length))
    $shortNew = $remoteHead.Substring(0, [Math]::Min(7, $remoteHead.Length))
    Write-UpdateLog "INFO" "New commit detected ($shortOld -> $shortNew). Updating..."

    $changedFiles = git diff --name-only $localHead $remoteHead
    $needsNpmInstall = ($changedFiles -contains "package-lock.json") -or ($changedFiles -contains "package.json")

    git pull --ff-only origin $Branch
    if ($LASTEXITCODE -ne 0) {
      Write-UpdateLog "ERROR" "git pull --ff-only failed (possible local uncommitted changes)."
      exit 1
    }

    $stoppedBeforeInstall = $false
    if ($needsNpmInstall) {
      # Windows では稼働中 node.exe がネイティブ .node ファイルをロックし npm ci が EPERM になるため先に停止する
      Write-UpdateLog "INFO" "package.json or package-lock.json changed. Stopping Bot before npm ci..."
      Stop-RunningBotProcess
      $stoppedBeforeInstall = $true
      npm ci
      if ($LASTEXITCODE -ne 0) {
        Write-UpdateLog "ERROR" "npm ci failed. Attempting to restart previous build..."
        Start-BotProcess
        exit 1
      }
    }

    Write-UpdateLog "INFO" "Running npm run build..."
    npm run build
    if ($LASTEXITCODE -ne 0) {
      Write-UpdateLog "ERROR" "npm run build failed. Aborting update."
      if ($stoppedBeforeInstall) {
        Start-BotProcess
      }
      exit 1
    }

    if (-not $stoppedBeforeInstall) {
      Stop-RunningBotProcess
    }
    Start-BotProcess
    Write-UpdateLog "INFO" "Update completed ($shortNew)."
  } finally {
    Pop-Location
    Remove-Item -Path $LockFile -Force -ErrorAction SilentlyContinue
  }
  exit 0
}

Write-Host "Usage:"
Write-Host "  Install:   .\scripts\windows-autoupdate.ps1 -Install [-IntervalMinutes 3]"
Write-Host "  Status:    .\scripts\windows-autoupdate.ps1 -Status"
Write-Host "  RunOnce:   .\scripts\windows-autoupdate.ps1 -RunOnce"
Write-Host "  Uninstall: .\scripts\windows-autoupdate.ps1 -Uninstall"
