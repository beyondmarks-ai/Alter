param([Parameter(Mandatory = $true)][string]$ProjectPath)
$ErrorActionPreference = 'Stop'
$manifest = Get-Content -LiteralPath (Join-Path $ProjectPath '.alter/launch.json') -Raw | ConvertFrom-Json
Set-Location -LiteralPath $ProjectPath
$env:CODEX_HOME = $manifest.runtime
$env:TEMP = $manifest.temporary
$env:TMP = $manifest.temporary
$Host.UI.RawUI.WindowTitle = 'Alter | Codex project'
Write-Host 'Starting Codex with full access. Chat context: .alter/CHAT.md' -ForegroundColor Cyan
Write-Host ('Project: ' + $ProjectPath)
$codexArguments = @('-C', $ProjectPath, '--model', $manifest.model, '--sandbox', 'danger-full-access', '--ask-for-approval', 'never', '--no-daemon', '--no-alt-screen', $manifest.prompt)
try {
    $ErrorActionPreference = 'Continue'
    & $manifest.launcher @codexArguments
    $code = $LASTEXITCODE
    if ($code) { Write-Host ('Codex exited with code ' + $code + '. The exported chat and uploads are still in .alter.') -ForegroundColor Yellow }
} finally {
    Remove-Item Env:ALTER_CODEX_AZURE_KEY -ErrorAction SilentlyContinue
}
