<#
.SYNOPSIS
    打开《甜甜圈魔法屋》的 S1 画面预览（美术重制 R1-A，等 V1 确认）。
.DESCRIPTION
    检查依赖和 S1 素材 → 只在本机（127.0.0.1）启动开发服务器 → 自动打开浏览器（Chrome、Edge 或 Firefox）。
    关掉这个窗口，或者按 Ctrl+C，预览就停止。
    这只是画面和布局的小样：不发奖励、不写存档、不读孩子真实的存档，用的是「临时试玩」的内存角色。
    预览的是 game-s1 目录里的 S1 重制；原版 game 目录没有改动，照常可以玩（start-game.bat）。
    只监听本机：手机上看请把窗口拉窄，或者在真机上另外想办法（见 docs/15）。
.EXAMPLE
    .\start-game-s1.ps1
    浏览器自动打开 http://127.0.0.1:4192/preview/
.EXAMPLE
    .\start-game-s1.ps1 -NoOpen
    不自动打开浏览器（比如自己用无头浏览器截图的时候）
.EXAMPLE
    .\start-game-s1.ps1 -Port 4193
    换一个端口
#>
#requires -Version 5.1
param(
    # 不自动打开浏览器
    [switch]$NoOpen,

    # 端口。不写的话用 4192（只听本机的回环地址）。不用 4190：它在浏览器的「不安全端口」名单上
    [int]$Port = 0
)

$ErrorActionPreference = 'Stop'
$gameDir = Join-Path $PSScriptRoot 'game-s1'

# 在 PowerShell 7 里运行「powershell .\start-game-s1.ps1」时，5.1 会把 7 的模块目录排在前面，结果找不到自己的命令。
# 这里只调整当前这个进程的模块搜索顺序，把系统自带的目录放回最前面，不改任何设置
if ($PSVersionTable.PSVersion.Major -le 5) {
    $systemModules = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\Modules'
    $env:PSModulePath = (@($systemModules) + @($env:PSModulePath -split ';' | Where-Object { $_ -and $_ -ne $systemModules })) -join ';'
}

# 看服务器起来没有：只连一下本机的回环地址，不经过代理，也不发请求
function Test-GamePort {
    param([int]$Number)
    $client = New-Object System.Net.Sockets.TcpClient([System.Net.Sockets.AddressFamily]::InterNetwork)
    try {
        if ($client.ConnectAsync([System.Net.IPAddress]::Loopback, $Number).Wait(400) -and $client.Connected) {
            return $true
        }
    } catch {
        # 还没起来
    } finally {
        $client.Dispose()
    }
    return $false
}

# 监听这个端口的是不是我们自己启动的那个服务器（端口被别的程序占着时它也在应答，不能只看「端口通不通」）
function Test-OwnPort {
    param([int]$Number, [int]$OwnerId)
    $listener = Get-NetTCPConnection -State Listen -LocalPort $Number -ErrorAction SilentlyContinue | Select-Object -First 1
    return ($null -ne $listener -and $listener.OwningProcess -eq $OwnerId)
}

# 装了的现代浏览器：先查系统登记的安装位置，再看几个常见的安装目录
function Find-Browser {
    $known = @(
        @{ Exe = 'chrome.exe'; Name = 'Chrome'; Folders = @("$env:ProgramFiles\Google\Chrome\Application", "${env:ProgramFiles(x86)}\Google\Chrome\Application", "$env:LOCALAPPDATA\Google\Chrome\Application") },
        @{ Exe = 'msedge.exe'; Name = 'Edge'; Folders = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application", "$env:ProgramFiles\Microsoft\Edge\Application") },
        @{ Exe = 'firefox.exe'; Name = 'Firefox'; Folders = @("$env:ProgramFiles\Mozilla Firefox", "$env:LOCALAPPDATA\Mozilla Firefox") }
    )
    foreach ($browser in $known) {
        foreach ($root in 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths', 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths') {
            $registered = (Get-ItemProperty -Path (Join-Path $root $browser.Exe) -ErrorAction SilentlyContinue).'(default)'
            if ($registered) {
                $path = "$registered".Trim().Trim('"')
                if (Test-Path -LiteralPath $path -PathType Leaf) { return @{ Path = $path; Name = $browser.Name } }
            }
        }
        foreach ($folder in $browser.Folders) {
            if ($folder -and (Test-Path -LiteralPath (Join-Path $folder $browser.Exe) -PathType Leaf)) { return @{ Path = (Join-Path $folder $browser.Exe); Name = $browser.Name } }
        }
    }
    return $null
}

# 打开预览页面。
# 不直接依赖「系统默认浏览器」：有的电脑把网页地址登记给了 IE，登记项甚至可能是悬空的。
# 登记的是别的程序（Chrome、Firefox 等）就按系统默认方式打开；否则找装了的 Chrome、Edge、Firefox。
function Open-InBrowser {
    param([string]$Url)
    $handler = (Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice' -ErrorAction SilentlyContinue).ProgId
    if ($handler -and $handler -notlike 'IE.*') {
        try {
            Start-Process -FilePath $Url -ErrorAction Stop
            return
        } catch {
            # 按默认方式打不开（登记可能已经失效），换成直接找浏览器
        }
    }
    $browser = Find-Browser
    if (-not $browser) {
        Write-Host "没有找到 Chrome、Edge 或 Firefox。请用别的现代浏览器打开 $Url" -ForegroundColor Yellow
        return
    }
    if ($handler) {
        Write-Host "系统把网页地址的默认打开方式登记给了 IE。已改用 $($browser.Name) 打开。" -ForegroundColor Yellow
    } else {
        Write-Host "系统没有设置默认浏览器。已用 $($browser.Name) 打开。" -ForegroundColor Yellow
    }
    Start-Process -FilePath $browser.Path -ArgumentList $Url
}

function Stop-WithMessage {
    param([string]$Message)
    Write-Host ''
    Write-Host $Message -ForegroundColor Red
    exit 1
}

# ───────────────────── 1. 检查参数、目录、工具、依赖和素材 ─────────────────────
if ($Port -lt 0 -or $Port -gt 65535) {
    Stop-WithMessage "端口 $Port 不在 1 到 65535 之间。不写端口的话用 4192。"
}
if ($Port -eq 0) { $Port = 4192 }

if (-not (Test-Path (Join-Path $gameDir 'package.json') -PathType Leaf)) {
    Stop-WithMessage "找不到游戏目录：$gameDir"
}
foreach ($tool in 'node', 'npm') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        Stop-WithMessage "PATH 里找不到 $tool。请先安装 Node.js，再重新运行。"
    }
}
$node = (Get-Command node).Source

# 依赖装没装。这里不替你装：没有就提示在 game-s1 目录里运行一次 npm ci
$viteBin = Join-Path $gameDir 'node_modules\vite\bin\vite.js'
if (-not (Test-Path $viteBin -PathType Leaf)) {
    Stop-WithMessage "game-s1 目录还没有装依赖。请先在 $gameDir 里运行一次「npm ci」，再重新运行。"
}

# S1 素材是生成出来的，没有入库的成品会缺图：没有就提示生成一次
$s1List = Join-Path $gameDir 'src\renderers\s1\s1-assets.json'
if (-not (Test-Path $s1List -PathType Leaf)) {
    Stop-WithMessage "找不到 S1 素材的清单：$s1List。请先在 $gameDir 里运行一次「npm run s1:build」。"
}
$missing = 0
foreach ($line in (Get-Content $s1List -Encoding UTF8)) {
    if ($line -match '"file":\s*"assets/s1/([^"]+)"') {
        if (-not (Test-Path -LiteralPath (Join-Path $gameDir "public\assets\s1\$($Matches[1])") -PathType Leaf)) { $missing++ }
    }
}
if ($missing -gt 0) {
    Stop-WithMessage "有 $missing 个 S1 素材文件不在 public\assets\s1 里。请在 $gameDir 里运行一次「npm run s1:build」。"
}

# ───────────────────── 2. 启动服务器（只听本机的回环地址） ─────────────────────
$url = "http://127.0.0.1:$Port/preview/"
# strictPort：端口被占用时直接报错，不悄悄换端口。logLevel=error：不打印多余的信息
$viteArgs = @("`"$viteBin`"", '--port', "$Port", '--strictPort', '--host', '127.0.0.1', '--logLevel', 'error')
Write-Host ''
Write-Host '正在启动 S1 画面预览（只在本机 127.0.0.1 上监听）……' -ForegroundColor Yellow
$server = Start-Process -FilePath $node -ArgumentList $viteArgs -WorkingDirectory $gameDir -NoNewWindow -PassThru

$ready = $false
# 按实际经过的时间等 20 秒（查一次端口本身就要大半秒，按次数数会等得比 20 秒久得多）
$timer = [Diagnostics.Stopwatch]::StartNew()
while ($timer.Elapsed.TotalSeconds -lt 20) {
    if ($server.HasExited) { break }
    if (Test-OwnPort -Number $Port -OwnerId $server.Id) {
        $ready = $true
        break
    }
    Start-Sleep -Milliseconds 250
}

if (-not $ready) {
    if ($server.HasExited) {
        Stop-WithMessage "服务器一启动就退出了（上面是它的报错）。常见的两种情况：一是端口 $Port 已经被别的程序占用——预览已经开着的话，直接在浏览器里打开 $url 就行，不然换一个端口再试，例如：.\start-game-s1.ps1 -Port 4193；二是上面写着「Found another Vite dev process」——这个工程的开发服务器已经在跑，地址就在那一行里，直接打开它。"
    }
    Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
    Stop-WithMessage "等了 20 秒服务器还没有起来。上面是它的输出，里面可能有原因。"
}

Write-Host ''
Write-Host "S1 画面预览已经启动：$url" -ForegroundColor Green
Write-Host '这是画面和布局的小样（R1-A）：不发奖励、不存档、不读孩子真实的存档。'
Write-Host '左下角可以换示例订单；窗口拉窄到手机宽度，布局会跟着变。'
Write-Host '关掉这个窗口或按 Ctrl+C，预览就停止。'
if (-not $NoOpen) {
    Open-InBrowser -Url $url
}

# ───────────────────── 3. 等服务器退出 ─────────────────────
try {
    $server.WaitForExit()
    Write-Host ''
    Write-Host '预览服务器已经停止。' -ForegroundColor Yellow
} finally {
    # 脚本因为别的原因结束时，不让服务器留在后台
    if (-not $server.HasExited) {
        Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
    }
}
