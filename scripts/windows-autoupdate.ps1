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

function Stop-RunningBotProcess {
  $botTask = Get-ScheduledTask -TaskName $BotTaskName -ErrorAction SilentlyContinue
  if ($botTask) {
    Stop-ScheduledTask -TaskName $BotTaskName -ErrorAction SilentlyContinue
  }

  if (Test-Path $BotLockFile) {
    try {
      $lockJson = Get-Content -Path $BotLockFile -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($lockJson.pid) {
        $proc = Get-Process -Id ([int]$lockJson.pid) -ErrorAction SilentlyContinue
        if ($proc) {
          Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
          Start-Sleep -Seconds 2
        }
      }
    } catch {
      # ロック読み取り失敗は無視
    }
    Remove-Item -Path $BotLockFile -Force -ErrorAction SilentlyContinue
  }
}

function Start-BotProcess {
  $botTask = Get-ScheduledTask -TaskName $BotTaskName -ErrorAction SilentlyContinue
  if ($botTask) {
    Start-ScheduledTask -TaskName $BotTaskName
    Write-UpdateLog "INFO" "タスク '$BotTaskName' を再起動しました。"
    return
  }

  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  if (-not $nodeCmd) {
    throw "node コマンドが見つかりません。"
  }
  Start-Process -FilePath $nodeCmd.Source -ArgumentList "`"$DistEntry`"" -WorkingDirectory $ProjectRoot -WindowStyle Hidden
  Write-UpdateLog "INFO" "Bot プロセスをバックグラウンドで再起動しました。"
}

if ($Uninstall) {
  $existing = Get-ScheduledTask -TaskName $UpdateTaskName -ErrorAction SilentlyContinue
  if ($existing) {
    Stop-ScheduledTask -TaskName $UpdateTaskName -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $UpdateTaskName -Confirm:$false
    Write-Host "[STOP] 自動更新タスク '$UpdateTaskName' を解除しました。"
  } else {
    Write-Host "タスク '$UpdateTaskName' は登録されていません。"
  }
  exit 0
}

if ($Status) {
  $existing = Get-ScheduledTask -TaskName $UpdateTaskName -ErrorAction SilentlyContinue
  if (-not $existing) {
    Write-Host "未登録: タスク '$UpdateTaskName' は登録されていません。"
  } else {
    $info = Get-ScheduledTaskInfo -TaskName $UpdateTaskName
    Write-Host "タスク名: $UpdateTaskName"
    Write-Host "状態: $($existing.State)"
    Write-Host "最終実行: $($info.LastRunTime)"
    Write-Host "次回実行: $($info.NextRunTime)"
    Write-Host "最終結果コード: $($info.LastTaskResult)"
  }
  if (Test-Path $LogFile) {
    Write-Host ""
    Write-Host "--- 最新ログ ($LogFile) ---"
    Get-Content -Path $LogFile -Tail 10 -Encoding UTF8
  }
  exit 0
}

if ($Install) {
  if ($IntervalMinutes -lt 1 -or $IntervalMinutes -gt 1440) {
    throw "IntervalMinutes は 1〜1440 の範囲で指定してください。"
  }

  $psExe = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
  $args = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$ScriptPath`" -RunOnce -Branch `"$Branch`""

  $action = New-ScheduledTaskAction `
    -Execute $psExe `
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
    -Description "GitHub ($Branch) の新しいコミットを定期検知し、自動 pull・ビルド・Bot 再起動を行います" `
    -Force | Out-Null

  Write-Host "[OK] 自動更新タスク '$UpdateTaskName' を登録しました（$IntervalMinutes 分おきに origin/$Branch を確認）。"
  Write-Host "今すぐ1回テスト実行する場合: .\scripts\windows-autoupdate.ps1 -RunOnce"
  exit 0
}

if ($RunOnce) {
  $dataDir = Split-Path -Parent $LockFile
  if (-not (Test-Path $dataDir)) {
    New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
  }

  # 多重実行ガード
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
      Write-UpdateLog "ERROR" "git fetch origin $Branch に失敗しました。"
      exit 1
    }

    $localHead = (git rev-parse HEAD).Trim()
    $remoteHead = (git rev-parse "origin/$Branch").Trim()
    if ($localHead -eq $remoteHead) {
      exit 0
    }

    $shortOld = $localHead.Substring(0, [Math]::Min(7, $localHead.Length))
    $shortNew = $remoteHead.Substring(0, [Math]::Min(7, $remoteHead.Length))
    Write-UpdateLog "INFO" "新しいコミットを検知しました ($shortOld -> $shortNew)。更新を開始します..."

    $changedFiles = git diff --name-only $localHead $remoteHead
    $needsNpmInstall = ($changedFiles -contains "package-lock.json") -or ($changedFiles -contains "package.json")

    git pull --ff-only origin $Branch
    if ($LASTEXITCODE -ne 0) {
      Write-UpdateLog "ERROR" "git pull --ff-only に失敗しました（ローカル未コミット変更の可能性があります）。"
      exit 1
    }

    if ($needsNpmInstall) {
      Write-UpdateLog "INFO" "package.json / package-lock.json の変更を検知したため npm ci を実行します..."
      npm ci
      if ($LASTEXITCODE -ne 0) {
        Write-UpdateLog "ERROR" "npm ci に失敗したため再起動を中止しました。"
        exit 1
      }
    }

    Write-UpdateLog "INFO" "npm run build を実行します..."
    npm run build
    if ($LASTEXITCODE -ne 0) {
      Write-UpdateLog "ERROR" "npm run build に失敗したため再起動を中止しました。"
      exit 1
    }

    Stop-RunningBotProcess
    Start-BotProcess
    Write-UpdateLog "INFO" "更新完了 ($shortNew)！"
  } finally {
    Pop-Location
    Remove-Item -Path $LockFile -Force -ErrorAction SilentlyContinue
  }
  exit 0
}

Write-Host "使い方:"
Write-Host "  登録: .\scripts\windows-autoupdate.ps1 -Install [-IntervalMinutes 3]"
Write-Host "  確認: .\scripts\windows-autoupdate.ps1 -Status"
Write-Host "  手動1回実行: .\scripts\windows-autoupdate.ps1 -RunOnce"
Write-Host "  解除: .\scripts\windows-autoupdate.ps1 -Uninstall"
