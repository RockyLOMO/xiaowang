<#
.SYNOPSIS
    xiaowang 开发环境体检（只读）。
.DESCRIPTION
    检测操作系统、Node/npm、Git、Chrome、Python、uv、FFmpeg、ImageMagick、Playwright CLI 入口、
    可选工具、项目 lockfile 与 Skills。不联网、不安装、不修改任何设置。
    状态含义：
      OK            找到且满足要求
      MISSING       没找到
      INCOMPATIBLE  找到了但版本不满足要求
      OPTIONAL      选装项没装（只提示）
      WARN          可用，但有需要注意的地方
    退出码：0 = 必须项全部 OK；1 = 有必须项 MISSING / INCOMPATIBLE；
            2 = 加了 -Strict 时“强烈推荐”项有 MISSING / INCOMPATIBLE。
.PARAMETER Json
    只输出 JSON（供 Agent 解析）。
.PARAMETER Strict
    把“强烈推荐”项的 MISSING / INCOMPATIBLE 也当作失败。
.EXAMPLE
    pwsh -File scripts/check-env.ps1
    pwsh -File scripts/check-env.ps1 -Json
#>
[CmdletBinding()]
param(
    [switch] $Json,
    [switch] $Strict
)

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }

$RepoRoot = Split-Path -Parent $PSScriptRoot
$Project = Join-Path $RepoRoot 'game-next'
$ToolsDir = Join-Path $Project 'tools'

# 必须满足的最低版本（docs/10 §2）
$NodeMin = New-Object Version 22, 12, 0
$PhaserPinned = '3.90.0'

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

function Get-PinnedVersion([string] $File) {
    if (Test-Path -LiteralPath $File) { return (Get-Content -LiteralPath $File -Raw).Trim() }
    return $null
}

# ───────────────────── 操作系统 ─────────────────────

$osVersion = [Environment]::OSVersion.Version
$osCaption = ''
try { $osCaption = [string](Get-CimInstance Win32_OperatingSystem -ErrorAction Stop).Caption } catch { }
$osStatus = 'OK'
$osHint = ''
if ($osVersion.Major -lt 10) { $osStatus = 'INCOMPATIBLE'; $osHint = '需要 Windows 10 或更高版本' }
Add-Result 'os' '操作系统' 'required' $osStatus $osVersion.ToString() $osCaption 'Windows 10+' $osHint

# ───────────────────── 必须项 ─────────────────────

# Node
$nodeExe = Find-OnPath 'node'
$nodeText = Invoke-Cli $nodeExe @('-v')
$nodeVersion = Get-Version $nodeText
$pinnedNode = Get-PinnedVersion (Join-Path $Project '.node-version')
$nodeStatus = 'OK'
$nodeHint = ''
$nodeNeed = '>= 22.12.0'
if ($pinnedNode) { $nodeNeed = "$nodeNeed（game-next/.node-version 锁定 $pinnedNode）" }
if (-not $nodeExe) { $nodeStatus = 'MISSING'; $nodeHint = '安装 Node.js 22.12 或更新的 LTS；版本见 game-next/.node-version' }
elseif (-not $nodeVersion) { $nodeStatus = 'MISSING'; $nodeHint = 'node -v 没有返回版本号' }
elseif ($nodeVersion -lt $NodeMin) { $nodeStatus = 'INCOMPATIBLE'; $nodeHint = "Node 需要 >= 22.12.0，当前 $($nodeVersion.ToString())" }
elseif ($pinnedNode) {
    $pinned = Get-Version $pinnedNode
    if ($pinned -and $nodeVersion.Major -ne $pinned.Major) {
        $nodeStatus = 'WARN'; $nodeHint = "与 game-next/.node-version 锁定的大版本（$pinnedNode）不同"
    }
    elseif ($nodeVersion.ToString() -ne $pinnedNode) {
        $nodeHint = "小版本与锁定的 $pinnedNode 不同；没有验证过这个组合"
    }
}
Add-Result 'node' 'Node.js' 'required' $nodeStatus ([string]$nodeVersion) ([string]$nodeExe) $nodeNeed $nodeHint

# npm
$npmExe = Find-OnPath 'npm.cmd'
if (-not $npmExe) { $npmExe = Find-OnPath 'npm' }
$npmVersion = (Invoke-Cli $npmExe @('-v'))
$npmStatus = 'OK'; $npmHint = ''
if (-not $npmExe) { $npmStatus = 'MISSING'; $npmHint = 'npm 随 Node 一起安装' }
elseif (-not $npmVersion) { $npmStatus = 'MISSING'; $npmHint = 'npm -v 没有返回版本号；PowerShell 若拦截 npm.ps1，改用 npm.cmd' }
Add-Result 'npm' 'npm' 'required' $npmStatus $npmVersion ([string]$npmExe) '随 Node 安装' $npmHint

# Git
$gitExe = Find-OnPath 'git'
$gitText = Invoke-Cli $gitExe @('--version')
$gitVersion = Get-Version $gitText
$gitStatus = 'OK'; $gitHint = ''
if (-not $gitExe) { $gitStatus = 'MISSING'; $gitHint = '安装 Git' }
Add-Result 'git' 'Git' 'required' $gitStatus ([string]$gitVersion) ([string]$gitExe) '任意近期版本' $gitHint

# Chrome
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
$chromeNeed = 'Chrome（端到端测试默认 channel = chrome）'
if ($chromePath) {
    $chromeVersion = [string](Get-Item -LiteralPath $chromePath).VersionInfo.ProductVersion
    $chromeStatus = 'OK'
}
else {
    $edgePath = Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'
    if (Test-Path -LiteralPath $edgePath) {
        $chromeHint = '没找到 Chrome；可临时用 Edge：E2E_CHANNEL=msedge'
    }
    else {
        $chromeHint = '安装 Chrome，或 npx playwright install chromium 后用 E2E_CHANNEL=bundled'
    }
}
Add-Result 'chrome' 'Chrome' 'required' $chromeStatus $chromeVersion ([string]$chromePath) $chromeNeed $chromeHint

# 项目 lockfile
$lockFile = Join-Path $Project 'package-lock.json'
$lockStatus = 'OK'; $lockHint = ''
if (-not (Test-Path -LiteralPath $lockFile)) { $lockStatus = 'MISSING'; $lockHint = 'game-next/package-lock.json 缺失' }
Add-Result 'lockfile' '项目 lockfile' 'required' $lockStatus '' $lockFile '存在且提交' $lockHint

$lockText = ''
if ($lockStatus -eq 'OK') { $lockText = Get-Content -LiteralPath $lockFile -Raw }
$phaserInLock = ''
if ($lockText) {
    $m = [regex]::Match($lockText, '"node_modules/phaser"\s*:\s*\{[^{]{0,300}?"version"\s*:\s*"([^"]+)"')
    if ($m.Success) { $phaserInLock = $m.Groups[1].Value }
}
$phaserStatus = 'OK'; $phaserHint = ''
if (-not $lockText) { $phaserStatus = 'MISSING'; $phaserHint = '见 lockfile' }
elseif ($phaserInLock -ne $PhaserPinned) { $phaserStatus = 'INCOMPATIBLE'; $phaserHint = "Phaser 必须是 $PhaserPinned（docs/9 §2.2），lockfile 里是 '$phaserInLock'" }
Add-Result 'phaser' 'Phaser 版本' 'required' $phaserStatus $phaserInLock 'game-next/package-lock.json' "精确 $PhaserPinned" $phaserHint

# ───────────────────── 强烈推荐 ─────────────────────

# Python 3.12
$pythonNeed = '3.12.x'
$pinnedPython = Get-PinnedVersion (Join-Path $ToolsDir '.python-version')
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
    $pythonHint = ''
    if ($pinnedPython -and $pythonVersion.ToString() -ne $pinnedPython) {
        $pythonHint = "与锁定的 $pinnedPython 不同；没有验证过这个组合"
    }
}
else {
    $anyPython = Find-OnPath 'python'
    $anyText = [string](Invoke-Cli $anyPython @('--version'))
    if ($anyText -match 'Python\s+(\d+)\.(\d+)') {
        $pythonVersionText = $anyText
        $pythonStatus = 'INCOMPATIBLE'
        $pythonHint = '需要 Python 3.12（素材工具环境用）'
    }
    else {
        $pythonVersionText = ''
        $pythonHint = '安装 Python 3.12'
    }
}
Add-Result 'python' 'Python 3.12' 'recommended' $pythonStatus $pythonVersionText ([string]$pythonPath) $pythonNeed $pythonHint

# uv
$uvExe = Find-OnPath 'uv'
$uvVersion = [string](Get-Version (Invoke-Cli $uvExe @('--version')))
$uvStatus = 'OK'; $uvHint = ''
if (-not $uvExe) { $uvStatus = 'MISSING'; $uvHint = '安装 uv（astral-sh/uv）' }
Add-Result 'uv' 'uv' 'recommended' $uvStatus $uvVersion ([string]$uvExe) '任意近期版本' $uvHint

# FFmpeg
$ffmpegExe = Find-OnPath 'ffmpeg'
$ffmpegText = [string](Invoke-Cli $ffmpegExe @('-hide_banner', '-version'))
$ffmpegVersion = [string](Get-Version $ffmpegText)
$ffmpegStatus = 'OK'; $ffmpegHint = ''
if (-not $ffmpegExe) { $ffmpegStatus = 'MISSING'; $ffmpegHint = '安装 FFmpeg 正式发布版构建' }
elseif ($ffmpegText -match '-git') { $ffmpegStatus = 'WARN'; $ffmpegHint = '这是 git 快照构建，建议换成正式发布版的构建' }
Add-Result 'ffmpeg' 'FFmpeg' 'recommended' $ffmpegStatus $ffmpegVersion ([string]$ffmpegExe) '正式发布版构建' $ffmpegHint

# ImageMagick 7
$magickExe = Find-OnPath 'magick'
$magickText = [string](Invoke-Cli $magickExe @('-version'))
$magickVersion = [string](Get-Version $magickText)
$magickStatus = 'OK'; $magickHint = ''
if (-not $magickExe) { $magickStatus = 'MISSING'; $magickHint = '安装 ImageMagick 7' }
elseif ($magickVersion -and ([int]$magickVersion.Split('.')[0] -lt 7)) { $magickStatus = 'INCOMPATIBLE'; $magickHint = '需要 ImageMagick 7（命令是 magick）' }
Add-Result 'imagemagick' 'ImageMagick' 'recommended' $magickStatus $magickVersion ([string]$magickExe) '>= 7' $magickHint

# Playwright CLI 入口（项目内的正式版 Playwright 自带）
$pwCoreManifest = Join-Path $Project 'node_modules\playwright-core\package.json'
$pwCliEntry = Join-Path $Project 'node_modules\playwright-core\lib\tools\cli-client\cli.js'
$pwStatus = 'MISSING'; $pwVersion = ''; $pwHint = ''
$pwNeed = 'game-next 里的 playwright-core 自带 npx playwright cli'
if ((Test-Path -LiteralPath $pwCoreManifest) -and (Test-Path -LiteralPath $pwCliEntry)) {
    $m = [regex]::Match((Get-Content -LiteralPath $pwCoreManifest -Raw), '"version"\s*:\s*"([^"]+)"')
    if ($m.Success) { $pwVersion = $m.Groups[1].Value }
    $pwStatus = 'OK'
    $pwHint = ''
}
else {
    $pwHint = '在 game-next/ 里执行 npm ci'
}
Add-Result 'playwright-cli' 'Playwright CLI 入口' 'recommended' $pwStatus $pwVersion (Join-Path $Project 'node_modules') $pwNeed $pwHint

# ───────────────────── 可选项 ─────────────────────

foreach ($pair in @(@('gh', 'GitHub CLI'), @('codex', 'Codex CLI'), @('claude', 'Claude Code CLI'))) {
    $exe = Find-OnPath $pair[0]
    if ($exe) { Add-Result $pair[0] $pair[1] 'optional' 'OK' '' $exe '选装' '' }
    else { Add-Result $pair[0] $pair[1] 'optional' 'OPTIONAL' '' '' '选装' '' }
}

$gitLfsExe = Find-OnPath 'git'
$gitLfsText = [string](Invoke-Cli $gitLfsExe @('lfs', 'version'))
$gitLfsVersion = [string](Get-Version $gitLfsText)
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
    Add-Result 'chrome-devtools-mcp' 'Chrome DevTools MCP' 'optional' 'OPTIONAL' '' '' '性能排查时才启用' '启用时固定 npm 版本并加 --isolated，见 docs/10 §3.3'
}

$wingetExe = Find-OnPath 'winget'
if ($wingetExe) { Add-Result 'winget' 'winget' 'optional' 'OK' '' $wingetExe '选装' '' }
else { Add-Result 'winget' 'winget' 'optional' 'OPTIONAL' '' '' '选装' '本机用 Scoop；不要为了装 winget 修改系统安全策略' }

# ───────────────────── 项目状态（只提示） ─────────────────────

if ($lockText) {
    $preCount = [regex]::Matches($lockText, '(?m)^\s*"version"\s*:\s*"\d+\.\d+\.\d+-[0-9A-Za-z.+-]+"').Count
    if ($preCount -gt 0) {
        Add-Result 'lockfile-prerelease' '依赖里的非正式版本' 'required' 'INCOMPATIBLE' ([string]$preCount) $lockFile '依赖里不能有 alpha/beta/rc 等版本' '在 game-next/ 里执行 npm ls 查出来源，换成正式版并重新锁定'
    }
    else {
        Add-Result 'lockfile-prerelease' '依赖里的非正式版本' 'required' 'OK' '0' $lockFile '依赖里不能有 alpha/beta/rc 等版本' ''
    }
}

if (Test-Path -LiteralPath (Join-Path $Project 'node_modules')) {
    Add-Result 'node_modules' 'game-next 依赖已安装' 'recommended' 'OK' '' (Join-Path $Project 'node_modules') 'npm ci 之后存在' ''
}
else {
    Add-Result 'node_modules' 'game-next 依赖已安装' 'recommended' 'MISSING' '' (Join-Path $Project 'node_modules') 'npm ci 之后存在' '在 game-next/ 里执行 npm ci'
}

$toolsLock = Join-Path $ToolsDir 'uv.lock'
if (Test-Path -LiteralPath $toolsLock) {
    Add-Result 'tools-lock' '素材工具 uv.lock' 'recommended' 'OK' '' $toolsLock '存在且提交' ''
}
else {
    Add-Result 'tools-lock' '素材工具 uv.lock' 'recommended' 'MISSING' '' $toolsLock '存在且提交' '在 game-next/tools/ 里执行 uv lock'
}

$toolsVenv = Join-Path $ToolsDir '.venv'
if (Test-Path -LiteralPath $toolsVenv) {
    Add-Result 'tools-venv' '素材工具 Python 环境' 'recommended' 'OK' '' $toolsVenv 'uv sync --locked 之后存在' ''
}
else {
    Add-Result 'tools-venv' '素材工具 Python 环境' 'recommended' 'MISSING' '' $toolsVenv 'uv sync --locked 之后存在' '在 game-next/tools/ 里执行 uv sync --locked'
}

# Skills：.agents/skills 是源，.claude/skills 是生成的副本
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
        $sourceFile = Join-Path $skillsSource "$skillName\SKILL.md"
        $targetFile = Join-Path $skillsTarget "$skillName\SKILL.md"
        if (-not (Test-Path -LiteralPath $targetFile)) { $skillsProblems += "$skillName 缺副本" }
        elseif ((Get-FileHash -LiteralPath $sourceFile).Hash -ne (Get-FileHash -LiteralPath $targetFile).Hash) { $skillsProblems += "$skillName 副本过期" }
    }
    if ($skillsProblems.Count -gt 0) {
        $skillsStatus = 'WARN'; $skillsHint = (($skillsProblems -join '；') + '；运行 scripts/sync-skills.ps1 同步')
    }
}
Add-Result 'skills' '项目 Skills' 'recommended' $skillsStatus ([string]$skillNames.Count) $skillsSource '.agents/skills 为源，.claude/skills 为副本' $skillsHint

$cliConfig = Join-Path $Project '.playwright\cli.config.json'
if (Test-Path -LiteralPath $cliConfig) {
    Add-Result 'playwright-config' 'Playwright CLI 配置' 'recommended' 'OK' '' $cliConfig '系统 Chrome + 只允许访问本机' ''
}
else {
    Add-Result 'playwright-config' 'Playwright CLI 配置' 'recommended' 'MISSING' '' $cliConfig '系统 Chrome + 只允许访问本机' ''
}

# 代理：本机若配置了 HTTP(S)_PROXY，Node 侧访问 127.0.0.1 需要绕过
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
        Add-Result 'proxy' '代理设置' 'optional' 'WARN' '' '' '回环地址应绕过代理' '测试进程访问 127.0.0.1 时把 NO_PROXY 设为包含 127.0.0.1,localhost（playwright.config.ts 已为端到端测试处理）'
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
        items = $items
        summary = $summary
    }
    $report | ConvertTo-Json -Depth 5
    exit $exitCode
}

"仓库：$RepoRoot"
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
