# Dream Town server: one-click local start (127.0.0.1:4180).
# Usage: pwsh -NoLogo -NoProfile -File start-server.ps1 [-Port 4180] [-NoOpen]
[CmdletBinding()]
param(
    [int] $Port = 4180,
    [switch] $NoOpen
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }

$RepoRoot = Split-Path -Parent $PSCommandPath
$ServerDir = Join-Path $RepoRoot 'server'
$GameDir = Join-Path $RepoRoot 'game'

$node = Get-Command node -ErrorAction SilentlyContinue | Select-Object -First 1
$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $npm) { $npm = Get-Command npm -ErrorAction SilentlyContinue | Select-Object -First 1 }
if (-not $node -or -not $npm) {
    Write-Error 'node / npm not found. Install Node.js 24.22.2 or newer first.'
    exit 1
}
$nodeVersion = ([string](& $node.Source -v)).Trim()
if ([version]($nodeVersion.TrimStart('v')) -lt [version]'24.22.2') {
    Write-Error "server/ needs Node 24.22.2 or newer (node:sqlite), found $nodeVersion."
    exit 1
}

function Invoke-Npm([string] $Directory, [string[]] $NpmArgs) {
    Push-Location $Directory
    try {
        & $npm.Source @NpmArgs
        if ($LASTEXITCODE -ne 0) { throw "npm $($NpmArgs -join ' ') failed with exit code $LASTEXITCODE" }
    }
    finally {
        Pop-Location
    }
}

# 1) dependencies (only when missing)
if (-not (Test-Path -LiteralPath (Join-Path $ServerDir 'node_modules'))) {
    'Installing server dependencies (npm ci)...'
    Invoke-Npm $ServerDir @('ci', '--no-audit', '--no-fund')
}

# 2) game static files (only when missing)
if (-not (Test-Path -LiteralPath (Join-Path $GameDir 'dist\index.html'))) {
    if (-not (Test-Path -LiteralPath (Join-Path $GameDir 'node_modules'))) {
        'Installing game dependencies (npm ci)...'
        Invoke-Npm $GameDir @('ci', '--no-audit', '--no-fund')
    }
    'Building the game (npm run build)...'
    Invoke-Npm $GameDir @('run', 'build')
}

# 3) server build (only when missing)
$entry = Join-Path $ServerDir 'dist\server\src\main.js'
if (-not (Test-Path -LiteralPath $entry)) {
    'Building the server (npm run build)...'
    Invoke-Npm $ServerDir @('run', 'build')
}

# 4) environment: server/.env (KEY=VALUE lines), then defaults that never override what is already set
$envFile = Join-Path $ServerDir '.env'
if (Test-Path -LiteralPath $envFile) {
    foreach ($line in Get-Content -LiteralPath $envFile) {
        $trimmed = $line.Trim()
        if (-not $trimmed -or $trimmed.StartsWith('#')) { continue }
        $eq = $trimmed.IndexOf('=')
        if ($eq -lt 1) { continue }
        $name = $trimmed.Substring(0, $eq).Trim()
        $value = $trimmed.Substring($eq + 1).Trim()
        if (-not [Environment]::GetEnvironmentVariable($name, 'Process')) { Set-Item -Path "Env:$name" -Value $value }
    }
}
if (-not $env:PORT) { $env:PORT = "$Port" }
if (-not $env:HOST) { $env:HOST = '127.0.0.1' }
if (-not $env:STATIC_DIR) { $env:STATIC_DIR = Join-Path $GameDir 'dist' }
if (-not $env:DATA_DIR) { $env:DATA_DIR = Join-Path $ServerDir 'data' }
if (-not $env:BASE_PATH) { $env:BASE_PATH = '/xiaowang' }
# Node must not send loopback requests through a proxy
$env:NO_PROXY = '127.0.0.1,localhost'
$env:no_proxy = '127.0.0.1,localhost'

$basePath = $env:BASE_PATH
if ($basePath -eq '/' ) { $basePath = '' }
$url = "http://127.0.0.1:$($env:PORT)$basePath/"
if (-not $env:INVITE_CODE -and $env:ALLOW_OPEN_REGISTER -ne '1') {
    'NOTE: INVITE_CODE is not set and open registration is off: nobody can register until you set INVITE_CODE.'
}
"Starting the Dream Town server on $url  (Ctrl+C to stop)"
if (-not $NoOpen) {
    # The http:// protocol handler is not registered on this machine; open a real browser instead
    $browser = @(
        (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe')
    ) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if ($browser) { Start-Process -FilePath $browser -ArgumentList $url }
    else { 'No Chrome / Edge found: open the address above in a browser yourself.' }
}

Push-Location $ServerDir
try {
    & $node.Source $entry
}
finally {
    Pop-Location
}
