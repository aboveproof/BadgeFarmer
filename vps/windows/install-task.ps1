param(
    [string]$TaskName = "BadgeFarmerVPS",
    [switch]$Uninstall
)

$ErrorActionPreference = "Stop"

if ($Uninstall) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "Removed scheduled task '$TaskName'."
    exit 0
}

$VpsDir = Split-Path -Parent $PSScriptRoot
$Entry = Join-Path $VpsDir "index.mjs"
$EnvFile = Join-Path $VpsDir ".env"

if (-not (Test-Path $EnvFile)) {
    Copy-Item (Join-Path $VpsDir ".env.example") $EnvFile
    Write-Host "Created $EnvFile. Edit it and set DISCORD_TOKEN before starting the task."
}

$node = (Get-Command node -ErrorAction Stop).Source
$major = [int](& $node -p 'process.versions.node.split(".")[0]')
if ($major -lt 22) {
    Write-Error "Node.js 22+ is required (found $(& $node -v))."
    exit 1
}

$action = New-ScheduledTaskAction -Execute $node -Argument "`"$Entry`"" -WorkingDirectory $VpsDir
$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -RestartCount 999 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -ExecutionTimeLimit ([TimeSpan]::Zero)

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null

Write-Host "Registered Windows Scheduled Task '$TaskName' (runs at logon with auto-restart)."
Write-Host "Start now:  Start-ScheduledTask -TaskName $TaskName"
Write-Host "Stop now:   Stop-ScheduledTask -TaskName $TaskName"
Write-Host "Remove:     .\windows\install-task.ps1 -Uninstall"
