<#
.SYNOPSIS
    xiaowang 开发环境体检（只读）。
.DESCRIPTION
    检测操作系统、Node/npm、Git、仓库根目录的 Playwright 工具链、所选工程的依赖、Chrome、
    语音和素材工具、可选工具、Skills 一致性和代理设置。不联网、不安装、不启动游戏。
    状态含义：
      OK            找到且满足要求
      MISSING       没找到
      INCOMPATIBLE  找到了但版本不满足要求
      OPTIONAL      选装项没装（只提示）
      WARN          可用，但有需要注意的地方
    退出码：0 = 必须项全部 OK；1 = 有必须项 MISSING / INCOMPATIBLE；
            2 = 加了 -Strict 时“强烈推荐”项有 MISSING / INCOMPATIBLE。
.PARAMETER Project
    game（默认）| server | game-next | game-s1 | prototypes | all。
    all 只检测、不安装；冻结工程没装依赖不算失败。未知名字直接失败。
.PARAMETER Json
    只输出 JSON（供 Agent 解析）。
.PARAMETER Strict
    把“强烈推荐”项的 MISSING / INCOMPATIBLE 也当作失败。
.EXAMPLE
    pwsh -File scripts/check-env.ps1
    pwsh -File scripts/check-env.ps1 -Project all -Json
#>
[CmdletBinding()]
param(
    [string] $Project = 'game',
    [switch] $Json,
    [switch] $Strict
)

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }

$RepoRoot = Split-Path -Parent $PSScriptRoot
$DefaultProject = 'game'
$Known = @('game', 'server', 'game-next', 'game-s1', 'prototypes')
if ($Project -eq 'all') {
    $Targets = @($Known)
}
elseif ($Known -contains $Project) {
    $Targets = @($Project)
}
else {
    Write-Error "未知工程「$Project」。只支持：$($Known -join '、')、all。"
    exit 1
}

# 必须满足的最低版本（各工程 engines 的下限）
$NodeMin = New-Object Version 22, 12, 0
$PhaserPinned = '3.90.0'
# 已撤销的 Skill：副本里不应该再有（和 scripts/sync-skills.ps1 的受管清单一致）
$RevokedSkills = @('phaser-game-dev')

$script:results = New-Object System.Collections.ArrayList

function Add-Result {
    param(
        [string] $Id, [string] $Name, [string] $Priority, [string] $Status,
        [string] $Version, [string] $Detail, [string] $Requirement, [string] $Hint
    )
    $null = $script:results.Add([ordered]@{
        id = $Id; name = $Name; priority = $Priority; status = $Status
        version = $Version; detail = $Detail; requirement = $Requirement; hint = $Hint
    })
}

function Find-OnPath([string] $Name) {
    $cmd = Get-Command $Name -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd) { return [string]$cmd.Source }
    return $null
}

function Invoke-Cli([string] $Exe, [string[]] $CliArgs) {
    if (-not $Exe) { return $null }
    try {
        $out = & $Exe @CliArgs 2>$null | Out-String
        return $out.Trim()
    } catch {
        return $null
    }
}

# 从一段文本里取出第一个 x.y.z 版本号
function Get-Version([string] $Text) {
    if (-not $Text) { return $null }
    $m = [regex]::Match($Text, '(\d+)\.(\d+)\.(\d+)')
    if (-not $m.Success) { return $null }
    return New-Object Version ([int]$m.Groups[1].Value), ([int]$m.Groups[2].Value), ([int]$m.Groups[3].Value)
}

function Get-PackageVersion([string] $Manifest) {
    if (-not (Test-Path -LiteralPath $Manifest)) { return $null }
    try {
        $m = [regex]::Match((Get-Content -LiteralPath $Manifest -Raw), '"version"\s*:\s*"([^"]+)"')
        if ($m.Success) { return $m.Groups[1].Value }
    } catch { }
    return $null
}

function Get-PrereleaseCount([string] $LockText) {
    if (-not $LockText) { return 0 }
    return [regex]::Matches($LockText, '(?m)^\s*"version"\s*:\s*"\d+\.\d+\.\d+-[0-9A-Za-z.+-]+"').Count
}

# ───────────────────── 操作系统 ─────────────────────

$osVersion = [Environment]::OSVersion.Version
$osCaption = ''
try { $osCaption = [string](Get-CimInstance Win32_OperatingSystem -ErrorAction Stop).Caption } catch { }
$osStatus = 'OK'
$osHint = ''
if ($osVersion.Major -lt 10) { $osStatus = 'INCOMPATIBLE'; $osHint = '需要 Windows 10 或更高版本' }
Add-Result 'os' '操作系统' 'required' $osStatus $osVersion.ToString() $osCaption 'Windows 10+' $osHint

# ───────────────────── 必须项：Node / npm / Git ─────────────────────

$nodeExe = Find-OnPath 'node'
$nodeText = Invoke-Cli $nodeExe @('-v')
$nodeVersion = Get-Version $nodeText
$baselineNode = $null
$baselineFile = Join-Path $RepoRoot '.node-version'
if (Test-Path -LiteralPath $baselineFile) { $baselineNode = (Get-Content -LiteralPath $baselineFile -Raw).Trim() }
$nodeStatus = 'OK'
$nodeHint = ''
$nodeNeed = ">= 22.12.0（仓库根 .node-version 推荐 $baselineNode）"
if (-not $nodeExe) { $nodeStatus = 'MISSING'; $nodeHint = "安装 Node.js 22.12 或更新的 LTS；推荐版本见仓库根 .node-version" }
elseif (-not $nodeVersion) { $nodeStatus = 'MISSING'; $nodeHint = 'node -v 没有返回版本号' }
elseif ($nodeVersion -lt $NodeMin) { $nodeStatus = 'INCOMPATIBLE'; $nodeHint = "Node 需要 >= 22.12.0，当前 $($nodeVersion.ToString())" }
elseif ($baselineNode) {
    $pinned = Get-Version $baselineNode
    if ($pinned -and $nodeVersion.Major -ne $pinned.Major) {
        $nodeStatus = 'WARN'; $nodeHint = "与推荐基线的大版本（$baselineNode）不同"
    }
    elseif ($nodeVersion.ToString() -ne $baselineNode) {
        $nodeHint = "小版本与推荐的 $baselineNode 不同；没有验证过这个组合"
    }
}
Add-Result 'node' 'Node.js' 'required' $nodeStatus ([string]$nodeVersion) ([string]$nodeExe) $nodeNeed $nodeHint

# server/ 需要 Node 24.22.2 以上：node:sqlite（DatabaseSync / backup）和直接运行 .ts
if ($Targets -contains 'server') {
    $serverNodeMin = New-Object Version 24, 22, 2
    $sStatus = 'OK'; $sHint = ''
    if (-not $nodeVersion) { $sStatus = 'MISSING'; $sHint = '先安装 Node.js' }
    elseif ($nodeVersion -lt $serverNodeMin) { $sStatus = 'INCOMPATIBLE'; $sHint = "server/ 需要 Node >= 24.22.2，当前 $($nodeVersion.ToString())" }
    else {
        $probe = Invoke-Cli $nodeExe @('-e', "const s=require('node:sqlite');process.stdout.write(typeof s.DatabaseSync+':'+typeof s.backup)")
        if ($probe -ne 'function:function') { $sStatus = 'INCOMPATIBLE'; $sHint = "这个 Node 的 node:sqlite 不可用（$probe）" }
    }
    Add-Result 'server-node' 'Node.js（server/）' 'required' $sStatus ([string]$nodeVersion) ([string]$nodeExe) '>= 24.22.2，带 node:sqlite' $sHint
}

$npmExe = Find-OnPath 'npm.cmd'
if (-not $npmExe) { $npmExe = Find-OnPath 'npm' }
$npmVersion = (Invoke-Cli $npmExe @('-v'))
$npmStatus = 'OK'; $npmHint = ''
if (-not $npmExe) { $npmStatus = 'MISSING'; $npmHint = 'npm 随 Node 一起安装' }
elseif (-not $npmVersion) { $npmStatus = 'MISSING'; $npmHint = 'npm -v 没有返回版本号；PowerShell 若拦截 npm.ps1，改用 npm.cmd' }
Add-Result 'npm' 'npm' 'required' $npmStatus $npmVersion ([string]$npmExe) '随 Node 安装' $npmHint

$gitExe = Find-OnPath 'git'
$gitVersion = Get-Version (Invoke-Cli $gitExe @('--version'))
$gitStatus = 'OK'; $gitHint = ''
if (-not $gitExe) { $gitStatus = 'MISSING'; $gitHint = '安装 Git' }
Add-Result 'git' 'Git' 'required' $gitStatus ([string]$gitVersion) ([string]$gitExe) '任意近期版本' $gitHint

# ───────────────────── 根目录的 Playwright 工具链 ─────────────────────

$rootModules = Join-Path $RepoRoot 'node_modules'
$rootLockFile = Join-Path $RepoRoot 'package-lock.json'
$rootLockText = ''
$rootLockStatus = 'OK'; $rootLockHint = ''
if (-not (Test-Path -LiteralPath (Join-Path $RepoRoot 'package.json'))) {
    $rootLockStatus = 'MISSING'; $rootLockHint = '仓库根目录没有 package.json：公共工具链还没有建立'
}
elseif (-not (Test-Path -LiteralPath $rootLockFile)) {
    $rootLockStatus = 'MISSING'; $rootLockHint = '仓库根目录没有 package-lock.json：在根目录执行 npm install 生成并提交'
}
else {
    $rootLockText = Get-Content -LiteralPath $rootLockFile -Raw
}
Add-Result 'root-lockfile' '根目录 package-lock' 'required' $rootLockStatus '' $rootLockFile '存在且提交' $rootLockHint

$pwVersions = [ordered]@{}
foreach ($name in '@playwright/test', 'playwright', 'playwright-core') {
    $pwVersions[$name] = Get-PackageVersion (Join-Path $rootModules "$name\package.json")
}
$pwPresent = @($pwVersions.Values | Where-Object { $_ }).Count
$pwDistinct = @($pwVersions.Values | Where-Object { $_ } | Sort-Object -Unique)
$pwStatus = 'OK'; $pwHint = ''; $pwVersion = ''
if ($pwPresent -lt 3) {
    $pwStatus = 'MISSING'; $pwHint = '在仓库根目录执行 npm ci（Playwright 只在根目录安装一份）'
}
elseif ($pwDistinct.Count -ne 1) {
    $pwStatus = 'INCOMPATIBLE'; $pwVersion = ($pwVersions.Values -join ' / '); $pwHint = '三个包的版本不一致：删掉根 node_modules 后重新 npm ci'
}
else {
    $pwVersion = $pwDistinct[0]
    $locked = $null
    if ($rootLockText) {
        $m = [regex]::Match($rootLockText, '"node_modules/@playwright/test"\s*:\s*\{[^{]{0,300}?"version"\s*:\s*"([^"]+)"')
        if ($m.Success) { $locked = $m.Groups[1].Value }
    }
    if ($locked -and $locked -ne $pwVersion) {
        $pwStatus = 'INCOMPATIBLE'; $pwHint = "安装的是 $pwVersion，lockfile 锁的是 $locked：在根目录执行 npm ci"
    }
}
Add-Result 'root-playwright' '根目录 Playwright' 'required' $pwStatus $pwVersion $rootModules '三个包同版本，且与根 lockfile 一致' $pwHint

$rootPre = Get-PrereleaseCount $rootLockText
if ($rootLockText) {
    if ($rootPre -gt 0) {
        Add-Result 'root-prerelease' '根依赖里的非正式版本' 'required' 'INCOMPATIBLE' ([string]$rootPre) $rootLockFile '依赖里不能有 alpha/beta/rc 等版本' '在根目录执行 npm ls 查出来源，换成正式版并重新锁定'
    }
    else {
        Add-Result 'root-prerelease' '根依赖里的非正式版本' 'required' 'OK' '0' $rootLockFile '依赖里不能有 alpha/beta/rc 等版本' ''
    }
}

# 本地 CLI：只读 help，确认入口存在且能应答（不联网、不开浏览器）
$pwCliEntry = Join-Path $rootModules 'playwright\cli.js'
$cliStatus = 'MISSING'; $cliHint = ''; $cliDetail = $pwCliEntry
if ((Test-Path -LiteralPath $pwCliEntry) -and $nodeExe) {
    $help = Invoke-Cli $nodeExe @($pwCliEntry, 'cli', '--help')
    if ($help -and $help -match 'open' -and $help -match 'close') { $cliStatus = 'OK' }
    else { $cliStatus = 'WARN'; $cliHint = 'CLI help 没有返回预期的命令列表' }
}
else {
    $cliHint = '先在仓库根目录执行 npm ci'
}
Add-Result 'playwright-cli' 'Playwright CLI 入口' 'recommended' $cliStatus $pwVersion $cliDetail '根目录 node_modules/playwright/cli.js 的 cli 子命令可用' $cliHint

$cliConfig = Join-Path $RepoRoot '.playwright\cli.config.json'
$cfgStatus = 'MISSING'; $cfgHint = ''
if (Test-Path -LiteralPath $cliConfig) {
    try {
        $cfg = Get-Content -LiteralPath $cliConfig -Raw | ConvertFrom-Json
        $origins = @($cfg.network.allowedOrigins)
        $outside = @($origins | Where-Object { $_ -notmatch '^https?://(127\.0\.0\.1|localhost)(:\*|:\d+)?/?$' })
        if ($outside.Count -gt 0) {
            $cfgStatus = 'INCOMPATIBLE'; $cfgHint = "allowedOrigins 里有非回环地址：$($outside -join '、')"
        }
        else { $cfgStatus = 'OK' }
    }
    catch {
        $cfgStatus = 'INCOMPATIBLE'; $cfgHint = '不是合法的 JSON'
    }
}
else {
    $cfgHint = '缺少根目录 .playwright/cli.config.json（系统 Chrome + 只允许本机地址）'
}
Add-Result 'playwright-config' 'Playwright CLI 配置' 'recommended' $cfgStatus '' $cliConfig '系统 Chrome + 只允许访问本机' $cfgHint

$toolsDir = Join-Path $RepoRoot 'tools\playwright'
$toolFiles = @('shared-config.ts', 'projects.mjs', 'viewports.ts', 'browser.mjs', 'no-proxy.mjs')
$missingTools = @($toolFiles | Where-Object { -not (Test-Path -LiteralPath (Join-Path $toolsDir $_)) })
if ($missingTools.Count -gt 0) {
    Add-Result 'playwright-tools' '公共 Playwright 工具' 'recommended' 'MISSING' '' $toolsDir 'shared-config / projects / viewports / browser / no-proxy' "缺少：$($missingTools -join '、')"
}
else {
    Add-Result 'playwright-tools' '公共 Playwright 工具' 'recommended' 'OK' '' $toolsDir 'shared-config / projects / viewports / browser / no-proxy' ''
}

# ───────────────────── Chrome ─────────────────────

$chromeCandidates = @()
foreach ($key in 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe',
                 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe') {
    if (Test-Path -LiteralPath $key) {
        $value = [string](Get-ItemProperty -LiteralPath $key).'(default)'
        if ($value) { $chromeCandidates += $value }
    }
}
$chromeCandidates += (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe')
$chromeCandidates += (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe')
$chromeCandidates += (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
$chromePath = $null
foreach ($candidate in $chromeCandidates) {
    if ($candidate -and (Test-Path -LiteralPath $candidate)) { $chromePath = $candidate; break }
}
$chromeVersion = ''
$chromeStatus = 'MISSING'; $chromeHint = ''
if ($chromePath) {
    $chromeVersion = [string](Get-Item -LiteralPath $chromePath).VersionInfo.ProductVersion
    $chromeStatus = 'OK'
}
else {
    $edgePath = Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'
    $chromeHint = '端到端和 CLI 默认用系统 Chrome。没有 Chrome 时：在根目录 npx playwright install chromium 后设 E2E_CHANNEL=bundled；或临时用 Edge（E2E_CHANNEL=msedge）'
    if (-not (Test-Path -LiteralPath $edgePath)) { $chromeHint = '安装 Chrome；或 npx playwright install chromium 后设 E2E_CHANNEL=bundled' }
}
Add-Result 'chrome' 'Chrome' 'recommended' $chromeStatus $chromeVersion ([string]$chromePath) '端到端和 CLI 的默认浏览器' $chromeHint

# ───────────────────── 所选工程 ─────────────────────

# 端到端端口从公共注册表读（不在这里另写一份）；读不到就不做端口检查
$ports = @{}
if ($nodeExe) {
    try {
        $registry = Join-Path $RepoRoot 'tools\playwright\projects.mjs'
        $out = & $nodeExe -e "const { pathToFileURL } = require('node:url'); import(pathToFileURL(process.argv[1]).href).then((m) => { for (const [k, v] of Object.entries(m.PROJECTS)) console.log(k + ' ' + v.port); }).catch((e) => { console.error(e.message); process.exit(1); })" $registry 2>$null
        foreach ($line in @($out)) {
            if ($line -match '^(\S+)\s+(\d+)$') { $ports[$Matches[1]] = [int]$Matches[2] }
        }
    } catch { }
}

foreach ($name in $Targets) {
    $dir = Join-Path $RepoRoot $name
    $isDefault = $name -eq $DefaultProject -or $name -eq 'server'
    $lockFile = Join-Path $dir 'package-lock.json'
    $lockText = ''
    $lockStatus = 'OK'; $lockHint = ''
    if (Test-Path -LiteralPath $lockFile) { $lockText = Get-Content -LiteralPath $lockFile -Raw }
    else { $lockStatus = 'MISSING'; $lockHint = "$name/package-lock.json 缺失" }
    Add-Result "$name-lockfile" "$name lockfile" $(if ($isDefault) { 'required' } else { 'recommended' }) $lockStatus '' $lockFile '存在且提交' $lockHint

    $modules = Join-Path $dir 'node_modules'
    if (Test-Path -LiteralPath $modules) {
        Add-Result "$name-node_modules" "$name 依赖已安装" $(if ($isDefault) { 'recommended' } else { 'optional' }) 'OK' '' $modules 'npm ci 之后存在' ''
    }
    elseif ($isDefault) {
        Add-Result "$name-node_modules" "$name 依赖已安装" 'recommended' 'MISSING' '' $modules 'npm ci 之后存在' "在 $name/ 里执行 npm ci"
    }
    else {
        Add-Result "$name-node_modules" "$name 依赖已安装" 'optional' 'OPTIONAL' '' $modules '冻结工程：只在明确要动它时才装' "需要时在 $name/ 里执行 npm ci"
    }

    if ($lockText) {
        $pre = Get-PrereleaseCount $lockText
        $prePriority = if ($isDefault) { 'required' } else { 'recommended' }
        if ($pre -gt 0) {
            Add-Result "$name-prerelease" "$name 依赖里的非正式版本" $prePriority 'INCOMPATIBLE' ([string]$pre) $lockFile '依赖里不能有 alpha/beta/rc 等版本' "在 $name/ 里执行 npm ls 查出来源"
        }
        else {
            Add-Result "$name-prerelease" "$name 依赖里的非正式版本" $prePriority 'OK' '0' $lockFile '依赖里不能有 alpha/beta/rc 等版本' ''
        }
    }

    # 不能再各自装一份 Playwright：package.json 里不声明，node_modules 里也没有
    $pkgFile = Join-Path $dir 'package.json'
    $declared = $false
    if (Test-Path -LiteralPath $pkgFile) {
        $pkgText = Get-Content -LiteralPath $pkgFile -Raw
        $declared = $pkgText -match '"@playwright/test"\s*:'
    }
    $localCopy = (Test-Path -LiteralPath (Join-Path $modules 'playwright')) -or (Test-Path -LiteralPath (Join-Path $modules '@playwright\test'))
    if ($declared -or $localCopy) {
        $why = @()
        if ($declared) { $why += 'package.json 还声明着 @playwright/test' }
        if ($localCopy) { $why += 'node_modules 里还有自己的 Playwright' }
        Add-Result "$name-playwright" "$name 不自带 Playwright" 'recommended' 'WARN' '' $dir 'Playwright 只在仓库根目录安装一份' ($why -join '；') + '；迁移方法见 docs/env/26'
    }
    else {
        Add-Result "$name-playwright" "$name 不自带 Playwright" 'recommended' 'OK' '' $dir 'Playwright 只在仓库根目录安装一份' ''
    }

    if ($ports.ContainsKey($name)) {
        $port = $ports[$name]
        $listening = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
        if ($listening.Count -gt 0) {
            Add-Result "$name-port" "$name 端到端端口 $port" 'optional' 'WARN' '' "127.0.0.1:$port" '默认空闲；被占时端到端不会复用' '端口上有服务在监听。端到端默认不复用（E2E_REUSE_SERVER=1 才复用）：先确认它是什么，或用 E2E_PORT 换一个端口'
        }
        else {
            Add-Result "$name-port" "$name 端到端端口 $port" 'optional' 'OK' '' "127.0.0.1:$port" '默认空闲；被占时端到端不会复用' ''
        }
    }

    if ($name -eq 'game-next') {
        $phaserInLock = ''
        if ($lockText) {
            $m = [regex]::Match($lockText, '"node_modules/phaser"\s*:\s*\{[^{]{0,300}?"version"\s*:\s*"([^"]+)"')
            if ($m.Success) { $phaserInLock = $m.Groups[1].Value }
        }
        $phaserStatus = 'OK'; $phaserHint = ''
        if (-not $lockText) { $phaserStatus = 'MISSING'; $phaserHint = '见 lockfile' }
        elseif ($phaserInLock -ne $PhaserPinned) { $phaserStatus = 'INCOMPATIBLE'; $phaserHint = "Phaser 必须是 $PhaserPinned（docs/9 §2.2），lockfile 里是 '$phaserInLock'" }
        Add-Result 'phaser' 'Phaser 版本（game-next）' 'recommended' $phaserStatus $phaserInLock $lockFile "精确 $PhaserPinned" $phaserHint
    }
}

# ───────────────────── 语音和素材工具（按工程需要） ─────────────────────

$uvExe = Find-OnPath 'uv'
$uvVersion = [string](Get-Version (Invoke-Cli $uvExe @('--version')))
$ffmpegExe = Find-OnPath 'ffmpeg'
$ffmpegText = [string](Invoke-Cli $ffmpegExe @('-hide_banner', '-version'))
$ffmpegVersion = [string](Get-Version $ffmpegText)
$magickExe = Find-OnPath 'magick'
$magickText = [string](Invoke-Cli $magickExe @('-version'))
$magickVersion = [string](Get-Version $magickText)

if ($Targets -contains 'game') {
    # npm run voice 用 uvx 跑 Piper / edge-tts，用 ffmpeg / ffprobe 裁剪和统一响度
    $uvStatus = 'OK'; $uvHint = ''
    if (-not $uvExe) { $uvStatus = 'MISSING'; $uvHint = '补语音（npm run voice）需要 uv（命令 uvx）；不补语音可以不装' }
    Add-Result 'uv' 'uv' 'recommended' $uvStatus $uvVersion ([string]$uvExe) 'game 的 npm run voice 需要' $uvHint

    $ffmpegStatus = 'OK'; $ffmpegHint = ''
    if (-not $ffmpegExe) { $ffmpegStatus = 'MISSING'; $ffmpegHint = '补语音（npm run voice）需要 ffmpeg 和 ffprobe；不补语音可以不装' }
    elseif ($ffmpegText -match '-git') { $ffmpegStatus = 'WARN'; $ffmpegHint = '这是 git 快照构建，建议换成正式发布版的构建' }
    Add-Result 'ffmpeg' 'FFmpeg' 'recommended' $ffmpegStatus $ffmpegVersion ([string]$ffmpegExe) 'game 的 npm run voice 需要' $ffmpegHint

    $magickStatus = 'OK'; $magickHint = ''
    if (-not $magickExe) { $magickStatus = 'OPTIONAL'; $magickHint = 'game 的脚本不用 ImageMagick；需要时再装' }
    elseif ($magickVersion -and ([int]$magickVersion.Split('.')[0] -lt 7)) { $magickStatus = 'INCOMPATIBLE'; $magickHint = '需要 ImageMagick 7（命令是 magick）' }
    Add-Result 'imagemagick' 'ImageMagick' 'optional' $magickStatus $magickVersion ([string]$magickExe) 'game 不需要' $magickHint
}

if ($Targets -contains 'game-next') {
    $tools = Join-Path $RepoRoot 'game-next\tools'
    $pythonNeed = '3.12.x'
    $pinnedPython = $null
    $pythonPinFile = Join-Path $tools '.python-version'
    if (Test-Path -LiteralPath $pythonPinFile) { $pinnedPython = (Get-Content -LiteralPath $pythonPinFile -Raw).Trim() }
    if ($pinnedPython) { $pythonNeed = "3.12.x（game-next/tools/.python-version 锁定 $pinnedPython）" }
    $pythonStatus = 'MISSING'; $pythonVersionText = ''; $pythonPath = $null; $pythonHint = ''
    $pyLauncher = Find-OnPath 'py'
    if ($pyLauncher) { $pythonVersionText = [string](Invoke-Cli $pyLauncher @('-3.12', '--version')) }
    if (-not $pythonVersionText) {
        $pythonPath = Find-OnPath 'python3.12'
        $pythonVersionText = [string](Invoke-Cli $pythonPath @('--version'))
    }
    if ($pythonVersionText -match 'Python\s+(\d+\.\d+\.\d+)') {
        $pythonVersion = Get-Version $pythonVersionText
        $pythonStatus = 'OK'
        if ($pinnedPython -and $pythonVersion.ToString() -ne $pinnedPython) { $pythonHint = "与锁定的 $pinnedPython 不同；没有验证过这个组合" }
    }
    else {
        $anyPython = Find-OnPath 'python'
        $anyText = [string](Invoke-Cli $anyPython @('--version'))
        if ($anyText -match 'Python\s+(\d+)\.(\d+)') {
            $pythonVersionText = $anyText
            $pythonStatus = 'INCOMPATIBLE'
            $pythonHint = '需要 Python 3.12（game-next 的素材工具环境用）'
        }
        else {
            $pythonVersionText = ''
            $pythonHint = '安装 Python 3.12'
        }
    }
    Add-Result 'python' 'Python 3.12（game-next）' 'recommended' $pythonStatus $pythonVersionText ([string]$pythonPath) $pythonNeed $pythonHint

    $uvStatus = 'OK'; $uvHint = ''
    if (-not $uvExe) { $uvStatus = 'MISSING'; $uvHint = '安装 uv（astral-sh/uv）' }
    Add-Result 'uv' 'uv（game-next）' 'recommended' $uvStatus $uvVersion ([string]$uvExe) 'game-next 的素材工具需要' $uvHint

    $ffmpegStatus = 'OK'; $ffmpegHint = ''
    if (-not $ffmpegExe) { $ffmpegStatus = 'MISSING'; $ffmpegHint = '安装 FFmpeg 正式发布版构建' }
    elseif ($ffmpegText -match '-git') { $ffmpegStatus = 'WARN'; $ffmpegHint = '这是 git 快照构建，建议换成正式发布版的构建' }
    Add-Result 'ffmpeg' 'FFmpeg（game-next）' 'recommended' $ffmpegStatus $ffmpegVersion ([string]$ffmpegExe) '正式发布版构建' $ffmpegHint

    $magickStatus = 'OK'; $magickHint = ''
    if (-not $magickExe) { $magickStatus = 'MISSING'; $magickHint = '安装 ImageMagick 7' }
    elseif ($magickVersion -and ([int]$magickVersion.Split('.')[0] -lt 7)) { $magickStatus = 'INCOMPATIBLE'; $magickHint = '需要 ImageMagick 7（命令是 magick）' }
    Add-Result 'imagemagick' 'ImageMagick（game-next）' 'recommended' $magickStatus $magickVersion ([string]$magickExe) '>= 7' $magickHint

    $toolsLock = Join-Path $tools 'uv.lock'
    if (Test-Path -LiteralPath $toolsLock) { Add-Result 'tools-lock' 'game-next 素材工具 uv.lock' 'recommended' 'OK' '' $toolsLock '存在且提交' '' }
    else { Add-Result 'tools-lock' 'game-next 素材工具 uv.lock' 'recommended' 'MISSING' '' $toolsLock '存在且提交' '在 game-next/tools/ 里执行 uv lock' }

    $toolsVenv = Join-Path $tools '.venv'
    if (Test-Path -LiteralPath $toolsVenv) { Add-Result 'tools-venv' 'game-next 素材工具 Python 环境' 'recommended' 'OK' '' $toolsVenv 'uv sync --locked 之后存在' '' }
    else { Add-Result 'tools-venv' 'game-next 素材工具 Python 环境' 'recommended' 'MISSING' '' $toolsVenv 'uv sync --locked 之后存在' '在 game-next/tools/ 里执行 uv sync --locked' }
}

# ───────────────────── 可选项 ─────────────────────

foreach ($pair in @(@('gh', 'GitHub CLI'), @('codex', 'Codex CLI'), @('claude', 'Claude Code CLI'))) {
    $exe = Find-OnPath $pair[0]
    if ($exe) { Add-Result $pair[0] $pair[1] 'optional' 'OK' '' $exe '选装' '' }
    else { Add-Result $pair[0] $pair[1] 'optional' 'OPTIONAL' '' '' '选装' '' }
}

$gitLfsVersion = [string](Get-Version (Invoke-Cli $gitExe @('lfs', 'version')))
if ($gitLfsVersion) { Add-Result 'git-lfs' 'Git LFS' 'optional' 'OK' $gitLfsVersion '' '有大型原始素材时才需要' '' }
else { Add-Result 'git-lfs' 'Git LFS' 'optional' 'OPTIONAL' '' '' '有大型原始素材时才需要' '' }

# Chrome DevTools MCP：按需启用，平时不装
$codexConfig = Join-Path $env:USERPROFILE '.codex\config.toml'
$devtoolsConfigured = $false
if (Test-Path -LiteralPath $codexConfig) {
    try { $devtoolsConfigured = [bool](Select-String -LiteralPath $codexConfig -Pattern '^\s*\[mcp_servers\.chrome-devtools' -Quiet) } catch { }
}
if ($devtoolsConfigured) {
    Add-Result 'chrome-devtools-mcp' 'Chrome DevTools MCP' 'optional' 'OK' '' '' '性能排查时才启用' ''
}
else {
    Add-Result 'chrome-devtools-mcp' 'Chrome DevTools MCP' 'optional' 'OPTIONAL' '' '' '性能排查时才启用' '启用时固定 npm 版本并加 --isolated，见 docs/env/10'
}

$wingetExe = Find-OnPath 'winget'
if ($wingetExe) { Add-Result 'winget' 'winget' 'optional' 'OK' '' $wingetExe '选装' '' }
else { Add-Result 'winget' 'winget' 'optional' 'OPTIONAL' '' '' '选装' '本机用 Scoop；不要为了装 winget 修改系统安全策略' }

# ───────────────────── Skills：.agents/skills 是源，.claude/skills 是生成的副本 ─────────────────────

$skillsSource = Join-Path $RepoRoot '.agents\skills'
$skillsTarget = Join-Path $RepoRoot '.claude\skills'
$skillNames = @()
if (Test-Path -LiteralPath $skillsSource) {
    $skillNames = @(Get-ChildItem -LiteralPath $skillsSource -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'SKILL.md') } | ForEach-Object { $_.Name })
}
$skillsStatus = 'OK'; $skillsHint = ''; $skillsProblems = @()
if ($skillNames.Count -eq 0) {
    $skillsStatus = 'MISSING'; $skillsHint = '.agents/skills 下没有 Skill'
}
else {
    foreach ($skillName in $skillNames) {
        $sourceDir = Join-Path $skillsSource $skillName
        $targetDir = Join-Path $skillsTarget $skillName
        $sourceFiles = @(Get-ChildItem -LiteralPath $sourceDir -Recurse -File | ForEach-Object { $_.FullName.Substring($sourceDir.Length + 1) })
        foreach ($relative in $sourceFiles) {
            $targetFile = Join-Path $targetDir $relative
            if (-not (Test-Path -LiteralPath $targetFile)) { $skillsProblems += "$skillName/$relative 缺副本" }
            elseif ((Get-FileHash -LiteralPath (Join-Path $sourceDir $relative)).Hash -ne (Get-FileHash -LiteralPath $targetFile).Hash) { $skillsProblems += "$skillName/$relative 副本过期" }
        }
        if (Test-Path -LiteralPath $targetDir) {
            foreach ($file in Get-ChildItem -LiteralPath $targetDir -Recurse -File) {
                $relative = $file.FullName.Substring($targetDir.Length + 1)
                if ($sourceFiles -notcontains $relative) { $skillsProblems += "$skillName/$relative 是多余的副本" }
            }
        }
    }
    foreach ($revoked in $RevokedSkills) {
        if (Test-Path -LiteralPath (Join-Path $skillsTarget $revoked)) { $skillsProblems += "$revoked 已撤销，副本还在" }
    }
    if ($skillsProblems.Count -gt 0) {
        $skillsStatus = 'WARN'; $skillsHint = (($skillsProblems -join '；') + '；运行 pwsh -File scripts/sync-skills.ps1 同步')
    }
}
Add-Result 'skills' '项目 Skills' 'recommended' $skillsStatus ([string]$skillNames.Count) $skillsSource '.agents/skills 为源，.claude/skills 为副本' $skillsHint

# ───────────────────── 代理 ─────────────────────

$proxySet = $false
foreach ($name in 'HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy') {
    $value = [Environment]::GetEnvironmentVariable($name)
    if ($value) { $proxySet = $true }
}
if ($proxySet) {
    $noProxy = [string]([Environment]::GetEnvironmentVariable('NO_PROXY') + [Environment]::GetEnvironmentVariable('no_proxy'))
    if ($noProxy -match '127\.0\.0\.1|localhost') {
        Add-Result 'proxy' '代理设置' 'optional' 'OK' '' '' '回环地址已绕过代理' ''
    }
    else {
        Add-Result 'proxy' '代理设置' 'optional' 'WARN' '' '' '回环地址应绕过代理' '端到端测试由 tools/playwright/no-proxy.mjs 自动把 127.0.0.1,localhost 写进 NO_PROXY；自己写的脚本访问本机服务时要自己设'
    }
}

# ───────────────────── 汇总与输出 ─────────────────────

$items = @($script:results)
$requiredBad = @($items | Where-Object { $_.priority -eq 'required' -and ($_.status -eq 'MISSING' -or $_.status -eq 'INCOMPATIBLE') })
$recommendedBad = @($items | Where-Object { $_.priority -eq 'recommended' -and ($_.status -eq 'MISSING' -or $_.status -eq 'INCOMPATIBLE') })
$warnCount = @($items | Where-Object { $_.status -eq 'WARN' }).Count
$exitCode = 0
if ($requiredBad.Count -gt 0) { $exitCode = 1 }
elseif ($Strict -and $recommendedBad.Count -gt 0) { $exitCode = 2 }

$summary = [ordered]@{
    total = $items.Count
    ok = @($items | Where-Object { $_.status -eq 'OK' }).Count
    warn = $warnCount
    missing = @($items | Where-Object { $_.status -eq 'MISSING' }).Count
    incompatible = @($items | Where-Object { $_.status -eq 'INCOMPATIBLE' }).Count
    optional = @($items | Where-Object { $_.status -eq 'OPTIONAL' }).Count
    requiredProblems = $requiredBad.Count
    recommendedProblems = $recommendedBad.Count
    exitCode = $exitCode
}

if ($Json) {
    $report = [ordered]@{
        generatedAt = (Get-Date).ToString('o')
        repoRoot = $RepoRoot
        project = $Project
        targets = $Targets
        items = $items
        summary = $summary
    }
    $report | ConvertTo-Json -Depth 5
    exit $exitCode
}

"仓库：$RepoRoot"
"工程：$($Targets -join '、')"
foreach ($item in $items) {
    $line = '[{0}] {1,-13} {2}' -f $item.status, $item.priority, $item.name
    if ($item.version) { $line += "  $($item.version)" }
    if ($item.detail) { $line += "  $($item.detail)" }
    $line
    if ($item.hint) { "        -> $($item.hint)" }
}
''
"必须项问题：$($requiredBad.Count)   强烈推荐项问题：$($recommendedBad.Count)   需注意：$warnCount   退出码：$exitCode"
exit $exitCode
