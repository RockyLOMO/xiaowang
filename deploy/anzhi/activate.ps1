param(
    [Parameter(Mandatory)][string]$Root,
    [Parameter(Mandatory)][string]$Stage,
    [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{40}$')][string]$Version,
    [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$ArchiveHash,
    [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$NodeHash
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$taskName = 'xiaowang-game'
$port = 4180
$envFile = Join-Path $Root 'production.env'
$base = "http://127.0.0.1:$port/xiaowang"
$archive = Join-Path $Stage 'game.tar.gz'
$runtime = Join-Path $Root "runtime/$NodeHash"
$node = Join-Path $runtime 'node.exe'
$release = Join-Path $Root "releases/$Version-$(Split-Path -Leaf $Stage)"
$lock = [IO.File]::Open((Join-Path $Root 'deploy.lock'), 'OpenOrCreate', 'ReadWrite', 'None')

function Assert-Hash($Path, $Expected) {
    if ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ne $Expected) {
        throw "SHA256 mismatch for $(Split-Path -Leaf $Path)"
    }
}

function Wait-ForRelease([string]$Expected) {
    for ($i = 0; $i -lt 20; $i++) {
        try {
            $health = Invoke-RestMethod -Uri "$base/api/v1/healthz" -TimeoutSec 2
            $identity = Invoke-RestMethod -Uri "$base/release.json" -TimeoutSec 2
            if ($health.ok -eq $true -and $identity.version -eq $Expected) { return }
        } catch { }
        Start-Sleep -Seconds 1
    }
    $result = Get-ScheduledTaskInfo -TaskName $taskName
    throw "Version $Expected did not become healthy. Task result: $($result.LastTaskResult)"
}

function Wait-FreePort {
    for ($i = 0; $i -lt 15; $i++) {
        if (!(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)) { return }
        Start-Sleep -Seconds 1
    }
    throw "Port $port is already in use."
}

try {
    $oldTask = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    Assert-Hash $archive $ArchiveHash
    if (!(Test-Path -LiteralPath $node)) {
        $candidate = Join-Path $Stage 'node.exe'
        Assert-Hash $candidate $NodeHash
        New-Item -ItemType Directory -Path $runtime -Force | Out-Null
        Move-Item -LiteralPath $candidate -Destination $node
    }
    Assert-Hash $node $NodeHash

    New-Item -ItemType Directory -Path $release | Out-Null
    & tar.exe -xzf $archive -C $release
    if ($LASTEXITCODE -ne 0) { throw 'Release extraction failed.' }
    $server = Join-Path $release 'server'
    $entry = Join-Path $server 'dist/server/src/main.js'
    $identity = Get-Content -LiteralPath (Join-Path $release 'game/dist/release.json') -Raw | ConvertFrom-Json
    if ($identity.version -ne $Version -or !(Test-Path -LiteralPath $entry -PathType Leaf)) {
        throw 'Release contents do not match the requested version.'
    }

    if (!(Test-Path -LiteralPath $envFile)) {
        $invite = Get-Content -LiteralPath (Join-Path $Stage 'invite.txt') -Raw
        if ($invite -cnotmatch '^[a-zA-Z0-9_-]{16,128}$') { throw 'Invalid registration invite.' }
        @(
            'NODE_ENV=production'
            'HOST=127.0.0.1'
            "PORT=$port"
            'BASE_PATH=/xiaowang'
            ('DATA_DIR=' + (Join-Path $Root 'data'))
            'TRUST_PROXY=loopback'
            'COOKIE_SECURE=true'
            'ALLOW_OPEN_REGISTER=0'
            "INVITE_CODE=$invite"
        ) | Set-Content -LiteralPath $envFile -Encoding ASCII
    }
    $action = New-ScheduledTaskAction -Execute $node -Argument ('--env-file="{0}" "{1}"' -f $envFile, $entry) -WorkingDirectory $server
    $oldVersion = $null
    if ($oldTask) {
        $oldServer = $oldTask.Actions[0].WorkingDirectory
        if (!$oldServer -or !$oldServer.Replace('\','/').StartsWith("$Root/releases/", [StringComparison]::OrdinalIgnoreCase)) {
            throw 'Existing scheduled task points outside the deployment directory.'
        }
        $oldIdentity = Join-Path (Split-Path -Parent $oldServer) 'game/dist/release.json'
        $oldVersion = (Get-Content -LiteralPath $oldIdentity -Raw | ConvertFrom-Json).version
    }
    $startedChange = $false
    try {
        if ($oldTask) { Stop-ScheduledTask -TaskName $taskName }
        $startedChange = $true
        Wait-FreePort
        if ($oldTask) {
            Set-ScheduledTask -TaskName $taskName -Action $action | Out-Null
        } else {
            $principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType S4U -RunLevel Limited
            $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
            Register-ScheduledTask -TaskName $taskName -Principal $principal -Action $action -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $settings | Out-Null
        }
        Start-ScheduledTask -TaskName $taskName
        Wait-ForRelease $Version
        Write-Output "Deployment healthy: $Version"
    } catch {
        if ($startedChange -and (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue)) {
            Stop-ScheduledTask -TaskName $taskName
            if ($oldTask) {
                Wait-FreePort
                Set-ScheduledTask -TaskName $taskName -Action $oldTask.Actions | Out-Null
                Start-ScheduledTask -TaskName $taskName
                Wait-ForRelease $oldVersion
                Write-Output "Previous release restored: $oldVersion"
            } else {
                Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
            }
        }
        throw
    }
} finally {
    $lock.Dispose()
}
