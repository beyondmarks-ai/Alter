param([Parameter(Mandatory = $true)][string]$ProjectPath)
$ErrorActionPreference = 'Stop'
$terminalScript = Join-Path $PSScriptRoot 'run-codex-handover.ps1'
$arguments = '-NoExit -NoProfile -ExecutionPolicy Bypass -File "' + $terminalScript.Replace('"', '') + '" -ProjectPath "' + $ProjectPath.Replace('"', '') + '"'
# This visible terminal is the user-requested Codex handover.
$start = New-Object System.Diagnostics.ProcessStartInfo
$start.FileName = 'powershell.exe'
$start.Arguments = $arguments
$start.WorkingDirectory = $ProjectPath
$start.WindowStyle = 'Normal'
# Shell execution gives Codex a real console instead of the web server's piped stdin.
$start.UseShellExecute = $true
$terminal = [System.Diagnostics.Process]::Start($start)
@{ pid = $terminal.Id } | ConvertTo-Json -Compress
