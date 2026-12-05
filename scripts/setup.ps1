<#
.SYNOPSIS
    xiaowang 显式初始化：按 lockfile 安装仓库根目录和所选工程的依赖。
.DESCRIPTION
    先打印只读计划（Node / npm 版本、根目录和工程要装什么、现在装到了什么程度），得到明确批准才执行。
    - 只用 npm ci（按 lockfile 可复现安装）；失败就退出，不会改用 npm install 或拉最新版本。
    - 默认只操作 game/；server/（账号与存档服务端）写 -Project server 才会装。冻结工程必须显式写 -Project game-next | game-s1 | prototypes；没有 all。
    - 幂等：依赖已经在位就跳过，加 -Force 才强制重装。
    - 不改 PATH、系统设置或全局 npm，不启动游戏，不联网以外的事都不做。
.PARAMETER Project
    game（默认）| server | game-next | game-s1 | prototypes。
.PARAMETER Plan
    只打印计划，不安装。
.PARAMETER Yes
    非交互执行（CI 用）：等于已经批准。
.PARAMETER Force
    即使依赖已在位也重新 npm ci。
.EXAMPLE
    pwsh -File scripts/setup.ps1
    pwsh -File scripts/setup.ps1 -Plan
    pwsh -File scripts/setup.ps1 -Project game-next -Yes
#>
[CmdletBinding()]
param(
    [string] $Project = 'game',
    [switch] $Plan,
    [switch] $Yes,
    [switch] $Force
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }

$RepoRoot = Split-Path -Parent $PSScriptRoot
$Known = @('game', 'server', 'game-next', 'game-s1', 'prototypes')
if ($Known -notcontains $Project) {
    Write-Error "未知工程「$Project」。只支持：$($Known -join '、')。历史工程要一个一个显式指定，没有 all。"
    exit 1
}

function Get-PackageVersion([string] $Manifest) {
    if (-not (Test-Path -LiteralPath $Manifest)) { return $null }
    $m = [regex]::Match((Get-Content -LiteralPath $Manifest -Raw), '"version"\s*:\s*"([^"]+)"')
    if ($m.Success) { return $m.Groups[1].Value }
    return $null
}

function Get-LockedVersion([string] $LockFile, [string] $Name) {
    if (-not (Test-Path -LiteralPath $LockFile)) { return $null }
    $text = Get-Content -LiteralPath $LockFile -Raw
    $m = [regex]::Match($text, '"node_modules/' + [regex]::Escape($Name) + '"\s*:\s*\{[^{]{0,300}?"version"\s*:\s*"([^"]+)"')
    if ($m.Success) { return $m.Groups[1].Value }
    return $null
}

$nodeExe = Get-Command node -ErrorAction SilentlyContinue | Select-Object -First 1
$npmExe = Get-Command npm.cmd -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $npmExe) { $npmExe = Get-Command npm -ErrorAction SilentlyContinue | Select-Object -First 1 }
if (-not $nodeExe -or -not $npmExe) {
    Write-Error '找不到 node 或 npm：先安装 Node.js 22.12 或更新的版本（推荐版本见仓库根 .node-version）。'
    exit 1
}
$nodeVersion = ([string](& $nodeExe.Source -v)).Trim()
$npmVersion = ([string](& $npmExe.Source -v)).Trim()
if ($Project -eq 'server' -and ([version]($nodeVersion.TrimStart('v')) -lt [version]'24.22.2')) {
    Write-Error "server/ 需要 Node 24.22.2 或更新的版本（node:sqlite 和直接运行 .ts），当前是 $nodeVersion。"
    exit 1
}

# ───────── 计划 ─────────

$rootLock = Join-Path $RepoRoot 'package-lock.json'
$rootModules = Join-Path $RepoRoot 'node_modules'
$rootLocked = Get-LockedVersion $rootLock '@playwright/test'
$rootInstalled = Get-PackageVersion (Join-Path $rootModules '@playwright\test\package.json')
$rootNeeds = $Force -or (-not (Test-Path -LiteralPath $rootLock)) -or (-not $rootInstalled) -or ($rootLocked -and $rootInstalled -ne $rootLocked)

$projectDir = Join-Path $RepoRoot $Project
$projectLock = Join-Path $projectDir 'package-lock.json'
$projectModules = Join-Path $projectDir 'node_modules'
$projectNeeds = $Force -or (-not (Test-Path -LiteralPath $projectLock)) -or (-not (Test-Path -LiteralPath $projectModules))

"仓库：$RepoRoot"
"Node $nodeVersion   npm $npmVersion"
''
'计划：'
if (-not (Test-Path -LiteralPath $rootLock)) {
    '  [根目录] 没有 package-lock.json：无法 npm ci。先在根目录执行 npm install 生成并提交 lockfile。'
}
elseif ($rootNeeds) {
    "  [根目录] npm ci   —— 安装 @playwright/test $rootLocked（现在：$(if ($rootInstalled) { $rootInstalled } else { '未安装' })）"
}
else {
    "  [根目录] 已安装 @playwright/test $rootInstalled，跳过"
}
if (-not (Test-Path -LiteralPath $projectLock)) {
    "  [$Project] 没有 package-lock.json：无法 npm ci。"
}
elseif ($projectNeeds) {
    "  [$Project] npm ci   —— 按 $Project/package-lock.json 安装（现在：$(if (Test-Path -LiteralPath $projectModules) { '已安装，加了 -Force 才重装' } else { '未安装' })）"
}
else {
    "  [$Project] 依赖已在位，跳过"
}
''
'说明：npm ci 会先清空对应目录的 node_modules 再按 lockfile 安装；被其他进程占用的文件会让它失败。'
'      脚本不会改 PATH、系统设置或全局 npm，也不会启动游戏。'

if (-not (Test-Path -LiteralPath $rootLock) -or -not (Test-Path -LiteralPath $projectLock)) { exit 1 }
if ($Plan) { exit 0 }
if (-not $rootNeeds -and -not $projectNeeds) {
    '没有需要安装的东西。'
    exit 0
}

# ───────── 批准 ─────────

if (-not $Yes) {
    $answer = Read-Host '输入 y 执行上面的安装，其他任何输入取消'
    if ($answer -ne 'y') {
        '已取消，没有安装任何东西。'
        exit 1
    }
}

# ───────── 执行 ─────────

function Invoke-NpmCi([string] $Directory) {
    Push-Location $Directory
    try {
        & $npmExe.Source ci --no-audit --no-fund
        return $LASTEXITCODE
    }
    finally {
        Pop-Location
    }
}

if ($rootNeeds) {
    "→ 根目录 npm ci"
    $code = Invoke-NpmCi $RepoRoot
    if ($code -ne 0) {
        Write-Error "根目录 npm ci 失败（退出码 $code）。不会改用 npm install；先看上面的报错。"
        exit $code
    }
}
if ($projectNeeds) {
    "→ $Project npm ci"
    $code = Invoke-NpmCi $projectDir
    if ($code -ne 0) {
        Write-Error "$Project npm ci 失败（退出码 $code）。不会改用 npm install；先看上面的报错。"
        exit $code
    }
}

''
'安装完成。下一步：'
'  npm run doctor        环境体检（只读）'
'  npm run test:game     game 的单测和端到端'
exit 0
