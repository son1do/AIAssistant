param(
  [switch]$Install,
  [switch]$Uninstall,
  [switch]$Status
)

$ErrorActionPreference = "Stop"
$TaskName = "DiscordGeminiBot"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$DistEntry = Join-Path $ProjectRoot "dist\index.js"

function Resolve-NodePath {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if (-not $cmd) {
    throw "node コマンドが見つかりません。Node.js をインストールしてください。"
  }
  return $cmd.Source
}

if ($Uninstall) {
  $existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if ($existing) {
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Host "[STOP] 自動起動タスク '$TaskName' を解除しました。"
  } else {
    Write-Host "タスク '$TaskName' は登録されていません。"
  }
  exit 0
}

if ($Status) {
  $existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if (-not $existing) {
    Write-Host "未登録: タスク '$TaskName' は登録されていません。"
    exit 0
  }
  $info = Get-ScheduledTaskInfo -TaskName $TaskName
  Write-Host "タスク名: $TaskName"
  Write-Host "状態: $($existing.State)"
  Write-Host "最終実行: $($info.LastRunTime)"
  Write-Host "最終結果コード: $($info.LastTaskResult)"
  exit 0
}

if ($Install) {
  $nodePath = Resolve-NodePath

  Write-Host "[BUILD] TypeScript をビルドしています..."
  Push-Location $ProjectRoot
  try {
    npm run build
    if ($LASTEXITCODE -ne 0) {
      throw "npm run build に失敗しました。"
    }
  } finally {
    Pop-Location
  }

  if (-not (Test-Path $DistEntry)) {
    throw "ビルド成果物が見つかりません: $DistEntry"
  }

  $action = New-ScheduledTaskAction `
    -Execute $nodePath `
    -Argument "`"$DistEntry`"" `
    -WorkingDirectory $ProjectRoot

  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME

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
    -Trigger $trigger `
    -Settings $settings `
    -Description "Discord Gemini Bot を Windows ログオン時に自動起動・常駐させます" `
    -Force | Out-Null

  Write-Host "[OK] 自動起動タスク '$TaskName' を登録しました（ログオン時に自動起動・異常終了時は自動再起動）。"
  Write-Host "今すぐ開始する場合: Start-ScheduledTask -TaskName $TaskName"
  exit 0
}

Write-Host "使い方:"
Write-Host "  登録: .\scripts\windows-autostart.ps1 -Install"
Write-Host "  確認: .\scripts\windows-autostart.ps1 -Status"
Write-Host "  解除: .\scripts\windows-autostart.ps1 -Uninstall"
