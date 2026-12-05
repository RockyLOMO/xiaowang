<#
.SYNOPSIS
    把仓库单向同步到 Google Drive：只带项目文件，不带测试、依赖和构建产物。只读源目录，不会反过来改源。
.DESCRIPTION
    用 robocopy /MIR 做差异同步：目标里多的文件删掉，少的补上，没变的文件（大小和修改时间都相同）不动。
    目标里源已经没有的文件和目录会被删除，所以目标目录只能放这一份副本。
    不同步的内容，规则照搬仓库的 .gitignore（项目自己认定不是源码的东西），另外按需求去掉 .git 和测试代码：
    - 目录，按名字匹配任意层级：.git、node_modules、dist、dist-e2e、.build、.venv、__pycache__、.cache、.ai、
      test-results、playwright-report、.playwright-cli、tests
    - 文件，按名字通配：.env、.env.*、*.pem、*.key、*.p12、*.pfx、*.jks、*.keystore、keystore.properties、
      settings.local.json、*.log、.DS_Store、Thumbs.db、desktop.ini
    robocopy 不会清理这些被排除的内容在目标里的残留，所以每次同步前先显式删掉目标里的同名目录和文件。
    写入 Google Drive 之后，上传由 Google Drive 客户端在后台完成，本脚本不等上传。
.PARAMETER Source
    源目录。不写就是本脚本所在的仓库根目录。
.PARAMETER Dest
    目标目录。默认是 Google Drive 里的 projs\xiaowang。
.PARAMETER DryRun
    只预览不改动：列出将要复制和删除的文件，不复制也不删除。
.EXAMPLE
    pwsh -File scripts/sync-drive.ps1
    同步，完成后自检
.EXAMPLE
    pwsh -File scripts/sync-drive.ps1 -DryRun
    只看差异
.EXAMPLE
    scripts\sync-drive.bat -DryRun
    用 .bat 入口运行，参数原样转给本脚本
#>
#requires -Version 5.1
param(
    # 源目录。不写就是本脚本所在的仓库根目录
    [string]$Source = '',

    # 目标目录
    [string]$Dest = 'G:\My Drive\projs\xiaowang',

    # 只预览不改动
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

# 在 PowerShell 7 里运行「powershell .\sync-drive.ps1」时，5.1 会把 7 的模块目录排在前面，结果找不到自己的命令（例如 Get-FileHash）。
# 这里只调整当前这个进程的模块搜索顺序，把系统自带的目录放回最前面，不改任何设置
if ($PSVersionTable.PSVersion.Major -le 5) {
    $systemModules = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\Modules'
    $env:PSModulePath = (@($systemModules) + @($env:PSModulePath -split ';' | Where-Object { $_ -and $_ -ne $systemModules })) -join ';'
}

if (-not $Source) { $Source = Split-Path -Parent $PSScriptRoot }

# 不同步的目录（按名字，任意层级）。来源是仓库的 .gitignore，也就是项目自己认定不是源码的东西；
# 另外按需求去掉了 .git 和测试代码。改了 .gitignore 的话，这里要跟着改。
$ExcludeDirs = @(
    '.git'                                                  # 仓库历史在 GitHub 上
    'node_modules', 'dist', 'dist-e2e', '.build'            # 依赖与构建产物
    '.venv', '__pycache__'                                  # Python 虚拟环境和字节码缓存
    '.cache', '.ai'                                         # 工具缓存、Agent 的本地工作目录
    'test-results', 'playwright-report', '.playwright-cli'  # 测试与试玩产物
    'tests'                                                 # 测试代码
)
# 不同步的文件（按名字通配，任意层级）。同 .gitignore 里「永不入库」的那一段：本地密钥、个人配置、日志、系统文件
$ExcludeFiles = @(
    '.env', '.env.*', '*.pem', '*.key', '*.p12', '*.pfx', '*.jks', '*.keystore', 'keystore.properties',
    'settings.local.json', '*.log', '.DS_Store', 'Thumbs.db', 'desktop.ini'
)
$ignoreCase = [StringComparison]::OrdinalIgnoreCase

# 规整成绝对路径，去掉结尾的反斜杠（盘符根目录如 G:\ 保留）
function Resolve-Dir([string] $Path) {
    $full = [IO.Path]::GetFullPath($Path)
    if ($full.Length -gt 3) { $full = $full.TrimEnd('\') }
    return $full
}

# $Path 是否落在 $Dirs 里某个目录之下（不含目录自身）
function Test-UnderDir([string] $Path, [string[]] $Dirs) {
    foreach ($dir in $Dirs) {
        if ($Path.StartsWith($dir + '\', $ignoreCase)) { return $true }
    }
    return $false
}

# 目标里按规则不该有的目录（嵌套在别的排除目录里的只留最外层）和文件（落在这些目录里的不重复列）
function Find-ExcludedItems([string] $Root) {
    $dirs = @(Get-ChildItem -LiteralPath $Root -Recurse -Directory -Force -ErrorAction SilentlyContinue | Where-Object { $ExcludeDirs -contains $_.Name } | ForEach-Object { $_.FullName })
    $topDirs = @(
        foreach ($path in $dirs) {
            if (-not (Test-UnderDir $path @($dirs | Where-Object { $_ -ne $path }))) { $path }
        }
    )
    foreach ($path in $topDirs) { [pscustomobject]@{ IsDir = $true; Path = $path } }
    $files = @(Get-ChildItem -LiteralPath $Root -Recurse -File -Force -ErrorAction SilentlyContinue | Where-Object { $name = $_.Name; @($ExcludeFiles | Where-Object { $name -like $_ }).Count -gt 0 })
    foreach ($file in $files) {
        if (-not (Test-UnderDir $file.FullName $topDirs)) { [pscustomobject]@{ IsDir = $false; Path = $file.FullName } }
    }
}

if (-not (Test-Path -LiteralPath $Source -PathType Container)) {
    Write-Error "找不到源目录：$Source"
    exit 1
}
if (-not (Test-Path -LiteralPath $Dest -PathType Container)) {
    Write-Error "找不到目标目录（Google Drive 挂载了吗？）：$Dest"
    exit 1
}
$Source = Resolve-Dir $Source
$Dest = Resolve-Dir $Dest

# 这个脚本会在目标里删东西，所以源和目标不能是同一个目录，也不能互相包含
if ($Source -eq $Dest -or $Source.StartsWith($Dest + '\', $ignoreCase) -or $Dest.StartsWith($Source + '\', $ignoreCase)) {
    Write-Error "源目录和目标目录不能相同，也不能互相包含：$Source 和 $Dest"
    exit 1
}

$commonArgs = @($Source, $Dest, '/MIR', '/R:2', '/W:2', '/NP', '/XD') + $ExcludeDirs + @('/XF') + $ExcludeFiles

# ---- 1. 目标里残留的排除项 ----
Write-Host ''
Write-Host '[1/3] 目标里残留的排除项（目录和文件）'
$prefix = $Dest + '\'
# 先删目录，落在这些目录里的文件跟着一起没，不用单独删
$stale = @(Find-ExcludedItems $Dest | Sort-Object { -not $_.IsDir })
if ($stale.Count -eq 0) { Write-Host '  没有残留' }
foreach ($item in $stale) {
    $full = [IO.Path]::GetFullPath($item.Path)
    if (-not $full.StartsWith($prefix, $ignoreCase)) { throw "路径不在目标目录里，不删除：$full" }
    $shown = $full.Substring($prefix.Length)
    if ($DryRun) {
        Write-Host "  预览，将删除：$shown"
        continue
    }
    if (-not (Test-Path -LiteralPath $full)) { continue }
    if ($item.IsDir) {
        try {
            Remove-Item -LiteralPath $full -Recurse -Force -Confirm:$false -ErrorAction Stop
        } catch {
            # Google Drive 虚拟盘有时会报「目录非空」。先拿一个空目录把它镜像成空的，再删
            $empty = Join-Path ([IO.Path]::GetTempPath()) "sync-drive-empty-$PID"
            try {
                New-Item -ItemType Directory -Force -Path $empty | Out-Null
                robocopy $empty $full /MIR /R:2 /W:2 /NFL /NDL /NP /NJH /NJS | Out-Null
                Remove-Item -LiteralPath $full -Recurse -Force -Confirm:$false -ErrorAction Stop
            } finally {
                if (Test-Path -LiteralPath $empty) { Remove-Item -LiteralPath $empty -Force -ErrorAction SilentlyContinue }
            }
        }
    } else {
        Remove-Item -LiteralPath $full -Force -Confirm:$false -ErrorAction Stop
    }
    Write-Host "  已删除：$shown"
}

# ---- 2. robocopy 差异同步 ----
# /MIR：目标里源已经没有的文件和目录会被删掉；大小和修改时间都没变的文件不动
Write-Host ''
if ($DryRun) {
    # 预览时逐个列出会变的文件和会被删的多余项（/L：只列不做）
    Write-Host '[2/3] 预览差异（不复制、不删除）'
    $runArgs = $commonArgs + '/L' + '/NDL'
} else {
    # 真同步时只看汇总
    Write-Host '[2/3] 同步'
    $runArgs = $commonArgs + '/NFL' + '/NDL'
}
robocopy @runArgs
$rc = $LASTEXITCODE
# robocopy 的退出码按位叠加：1=复制了文件，2=目标有多余项，4=有不一致的文件。8 及以上才是出错
if ($rc -ge 8) {
    Write-Error "robocopy 出错，退出码 $rc"
    exit 1
}

if ($DryRun) {
    Write-Host ''
    Write-Host '预览结束，没有改动任何文件。'
    exit 0
}

# ---- 3. 自检 ----
Write-Host ''
Write-Host '[3/3] 自检'
# ① 目标里不能再有任何排除项
$left = @(Find-ExcludedItems $Dest)
if ($left.Count -gt 0) {
    $left | ForEach-Object { Write-Host "  还在：$($_.Path.Substring($prefix.Length))" }
    Write-Error "自检没通过：目标里还有 $($left.Count) 个排除项。"
    exit 1
}
# ② 按同样的规则再预览一遍，结果应当是 0 个要复制、0 个多余
$checkArgs = $commonArgs + '/L' + '/NDL' + '/NJH'
$summary = @(robocopy @checkArgs)
$rc = $LASTEXITCODE
if ($rc -ne 0) {
    $summary | Where-Object { "$_".Trim() } | ForEach-Object { Write-Host $_ }
    Write-Error "自检没通过（robocopy 退出码 $($rc)）。上面汇总里的 Copied、Extras、FAILED 都应当是 0：重跑一次，还有差异就对着列出来的文件查。"
    exit 1
}
Write-Host '  通过：目标与源一致'
exit 0
