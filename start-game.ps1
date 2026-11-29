<#
.SYNOPSIS
    启动《苏小莓的梦幻小镇》。
.DESCRIPTION
    默认是「玩」：检查依赖 → 构建 game/dist → 在本机启动游戏 → 自动打开浏览器。
    关掉这个窗口，或者按 Ctrl+C，游戏就停止。
    开发时用 -Dev：改了代码，浏览器会自动刷新。
    用 -Lan 可以让同一个 Wi-Fi 下的手机、平板也打开。
.EXAMPLE
    .\start-game.ps1
    在这台电脑上玩，浏览器自动打开 http://localhost:4173/
.EXAMPLE
    .\start-game.ps1 -Lan
    在这台电脑上玩，同时让手机 / 平板也能打开
.EXAMPLE
    .\start-game.ps1 -Dev
    开发模式：http://localhost:5173/，改代码自动刷新
#>
#requires -Version 5.1
param(
    # 开发模式：改了代码后浏览器自动刷新（不构建，直接用开发服务器）
    [switch]$Dev,

    # 允许同一个局域网（Wi-Fi）里的手机、平板打开。第一次用时 Windows 防火墙会问是否放行，选允许
    [switch]$Lan,

    # 不自动打开浏览器
    [switch]$NoOpen,

    # 端口。不写的话，「玩」用 4173，「开发」用 5173
    [int]$Port = 0
)

$ErrorActionPreference = 'Stop'
$gameDir = Join-Path $PSScriptRoot 'game'

# 在 PowerShell 7 里运行「powershell .\start-game.ps1」时，5.1 会把 7 的模块目录排在前面，结果找不到自己的命令（例如 Get-FileHash）。
# 这里只调整当前这个进程的模块搜索顺序，把系统自带的目录放回最前面，不改任何设置
if ($PSVersionTable.PSVersion.Major -le 5) {
    $systemModules = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\Modules'
    $env:PSModulePath = (@($systemModules) + @($env:PSModulePath -split ';' | Where-Object { $_ -and $_ -ne $systemModules })) -join ';'
}

# 看服务器起来没有：只连一下本机端口，不经过代理，也不发请求。
# 浏览器打开 http://localhost 时会依次尝试本机的两种回环地址（IPv4 的 127.0.0.1、IPv6 的 ::1），服务器可能只监听其中一种，这里也一样都试
function Test-GamePort {
    param([int]$Number)
    foreach ($address in [System.Net.Dns]::GetHostAddresses('localhost')) {
        if ($address.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork -and $address.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetworkV6) {
            continue
        }
        $client = New-Object System.Net.Sockets.TcpClient($address.AddressFamily)
        try {
            if ($client.ConnectAsync($address, $Number).Wait(400) -and $client.Connected) {
                return $true
            }
        } catch {
            # 这个地址连不上，换下一个
        } finally {
            $client.Dispose()
        }
    }
    return $false
}

function Stop-WithMessage {
    param([string]$Message)
    Write-Host ''
    Write-Host $Message -ForegroundColor Red
    exit 1
}

# ───────────────────── 1. 检查目录和工具 ─────────────────────
if (-not (Test-Path (Join-Path $gameDir 'package.json') -PathType Leaf)) {
    Stop-WithMessage "找不到游戏目录：$gameDir"
}
foreach ($tool in 'node', 'npm') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        Stop-WithMessage "PATH 里找不到 $tool。请先安装 Node.js（20.19 或 22.12 以上的版本），再重新运行。"
    }
}
$node = (Get-Command node).Source
$nodeVersion = ((& node --version) | Select-Object -First 1).TrimStart('v').Split('.')
if (-not (([int]$nodeVersion[0] -eq 20 -and [int]$nodeVersion[1] -ge 19) -or ([int]$nodeVersion[0] -eq 22 -and [int]$nodeVersion[1] -ge 12) -or [int]$nodeVersion[0] -gt 22)) {
    Write-Host "注意：本机的 Node.js 是 $($nodeVersion[0]).$($nodeVersion[1]) 版，游戏需要 20.19 或 22.12 以上，可能跑不起来。" -ForegroundColor Yellow
}

# ───────────────────── 2. 依赖 ─────────────────────
# 没装过依赖，或者 package-lock.json 和上次安装时不一样了，才重新安装
$lockFile = Join-Path $gameDir 'package-lock.json'
$viteBin = Join-Path $gameDir 'node_modules\vite\bin\vite.js'
$stampFile = Join-Path $gameDir 'node_modules\.dreamtown-deps'
$lockHash = (Get-FileHash $lockFile -Algorithm SHA256).Hash
$installed = (Test-Path $viteBin -PathType Leaf) -and (Test-Path $stampFile -PathType Leaf) -and ((Get-Content $stampFile -Raw).Trim() -eq $lockHash)
if (-not $installed) {
    Write-Host '正在安装依赖（npm ci）。第一次大约一两分钟，之后除非依赖变了，不会再装……' -ForegroundColor Yellow
    $npmExit = 1
    Push-Location $gameDir
    try {
        & npm ci
        $npmExit = $LASTEXITCODE
    } finally {
        Pop-Location
    }
    if ($npmExit -ne 0) {
        Stop-WithMessage "npm ci 没有成功（退出码 $npmExit）。多半是网络问题，稍后再试一次；上面的输出里有原因。"
    }
    Set-Content -Path $stampFile -Value $lockHash -Encoding Ascii
    if (-not (Test-Path $viteBin -PathType Leaf)) {
        Stop-WithMessage '依赖装完了，但还是找不到 vite。在 game 目录里运行一次「npm ci」看看报错。'
    }
}

# ───────────────────── 3. 构建 ─────────────────────
Push-Location $gameDir
try {
    if (-not $Dev) {
        Write-Host '正在构建游戏，几秒钟……' -ForegroundColor Yellow
        # 构建成功就不用把它的一大串输出摆出来；失败时才原样显示。原生命令写到错误输出流的内容在 5.1 里会被当成错误，所以这一段先不让它中断脚本
        $ErrorActionPreference = 'Continue'
        $buildOutput = (& node $viteBin build 2>&1 | Out-String)
        $buildExit = $LASTEXITCODE
        $ErrorActionPreference = 'Stop'
        if ($buildExit -ne 0) {
            Write-Host ($buildOutput -replace '\x1b\[[0-9;]*m', '')
            Stop-WithMessage "构建没有成功（退出码 $buildExit）。上面是构建的输出，里面有原因。"
        }
    }
} finally {
    Pop-Location
}

# ───────────────────── 4. 启动服务器 ─────────────────────
if ($Port -le 0) {
    if ($Dev) { $Port = 5173 } else { $Port = 4173 }
}
$viteArgs = @("`"$viteBin`"")
if (-not $Dev) { $viteArgs += 'preview' }
$viteArgs += @('--port', "$Port", '--strictPort')
if ($Lan) { $viteArgs += '--host' }
# 服务器开在同一个窗口里，它打印的地址直接可见；strictPort：端口被占用时直接报错，不悄悄换端口
$server = Start-Process -FilePath $node -ArgumentList $viteArgs -WorkingDirectory $gameDir -NoNewWindow -PassThru

$url = "http://localhost:$Port/"
$ready = $false
for ($attempt = 0; $attempt -lt 80; $attempt++) {
    if ($server.HasExited) { break }
    if (Test-GamePort -Number $Port) {
        # 再确认一下服务器还活着：万一这个端口其实是别的程序在用
        Start-Sleep -Milliseconds 300
        if (-not $server.HasExited) {
            $ready = $true
        }
        break
    }
    Start-Sleep -Milliseconds 250
}

if (-not $ready) {
    if ($server.HasExited) {
        Stop-WithMessage "服务器一启动就退出了，多半是端口 $Port 已经被别的程序占用（上面是它的报错）。如果游戏已经开着，直接在浏览器里打开 $url 就行；不然换一个端口再试，例如：.\start-game.ps1 -Port 4180"
    }
    Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
    Stop-WithMessage "等了 20 秒服务器还没有起来。上面是它的输出，里面可能有原因。"
}

Write-Host ''
Write-Host "游戏已经启动：$url" -ForegroundColor Green
Write-Host '关掉这个窗口或按 Ctrl+C，游戏就停止。进度在每一步操作时都已保存。'
if ($Lan) {
    Write-Host '手机 / 平板（要和电脑在同一个 Wi-Fi 下）：打开上面「Network」那几行里的地址，挑一个和手机在同一网段的。'
    Write-Host '注意：手机上的存档和电脑上是分开的，因为地址不同。'
}
if (-not $NoOpen) {
    Start-Process $url
}

# ───────────────────── 5. 等服务器退出 ─────────────────────
try {
    $server.WaitForExit()
    Write-Host ''
    Write-Host '服务器已经停止。' -ForegroundColor Yellow
} finally {
    # 脚本因为别的原因结束时，不让服务器留在后台
    if (-not $server.HasExited) {
        Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
    }
}
