<#
.SYNOPSIS
    启动《苏小莓的梦幻小镇》的新工程（game-next）。
.DESCRIPTION
    默认是「玩」：检查依赖 → 构建 game-next/dist → 在本机启动游戏 → 自动打开浏览器（Chrome、Edge 或 Firefox）。
    关掉这个窗口，或者按 Ctrl+C，游戏就停止。
    开发时用 -Dev：改了代码，浏览器会自动刷新。
    服务器监听所有网卡：同一个网络里的手机或平板也能直接打开，地址每次启动时都会列出来。
    只在可信的网络里用（docs/10：开放给局域网要明确需要、只在可信的网络里、用完就关）。
.EXAMPLE
    .\start-game-next.ps1
    浏览器自动打开 http://127.0.0.1:4176/，窗口里同时列出手机、平板可打开的地址
.EXAMPLE
    .\start-game-next.ps1 -Dev
    开发模式：http://127.0.0.1:5173/，改代码自动刷新
.EXAMPLE
    .\start-game-next.ps1 -Port 4175 -NoOpen
    换一个端口，并且不自动打开浏览器
#>
#requires -Version 5.1
param(
    # 开发模式：改了代码后浏览器自动刷新（不构建，直接用开发服务器）
    [switch]$Dev,

    # 不自动打开浏览器
    [switch]$NoOpen,

    # 端口。不写的话，「玩」用 4176，「开发」用 5173
    [int]$Port = 0
)

$ErrorActionPreference = 'Stop'
$gameDir = Join-Path $PSScriptRoot 'game-next'

# 在 PowerShell 7 里运行「powershell .\start-game-next.ps1」时，5.1 会把 7 的模块目录排在前面，结果找不到自己的命令（例如 Get-FileHash）。
# 这里只调整当前这个进程的模块搜索顺序，把系统自带的目录放回最前面，不改任何设置
if ($PSVersionTable.PSVersion.Major -le 5) {
    $systemModules = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\Modules'
    $env:PSModulePath = (@($systemModules) + @($env:PSModulePath -split ';' | Where-Object { $_ -and $_ -ne $systemModules })) -join ';'
}

# 看服务器起来没有：只连一下本机的回环地址，不经过代理，也不发请求。
# 服务器无论只监听本机还是对局域网开放，都能从 127.0.0.1 连上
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

# 监听这个端口的是不是我们自己启动的那个服务器。
# 只看「端口通不通」不够：端口被别的程序占着时它也在应答，而我们的服务器要过一会儿才因为端口被占而退出，
# 这中间会误报「游戏已经启动」（旧工程的启动脚本就有这个问题）
function Test-OwnPort {
    param([int]$Number, [int]$OwnerId)
    $listener = Get-NetTCPConnection -State Listen -LocalPort $Number -ErrorAction SilentlyContinue | Select-Object -First 1
    return ($null -ne $listener -and $listener.OwningProcess -eq $OwnerId)
}

# 这台电脑在局域网里的 IPv4 地址：去掉回环地址和 169.254.* 这类自动分配的私有地址
function Get-LanAddress {
    Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -ne '127.0.0.1' -and $_.IPAddress -notlike '169.254.*' -and $_.AddressState -eq 'Preferred' } |
        ForEach-Object { $_.IPAddress } |
        Sort-Object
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

# 打开游戏页面。
# 不直接依赖「系统默认浏览器」：有的电脑把网页地址登记给了 IE（这个游戏在 IE 里打不开），登记项甚至可能是悬空的。
# 登记的是别的程序（Chrome、Firefox 等现代浏览器）就按系统默认方式打开；否则找装了的 Chrome、Edge、Firefox。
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
        Write-Host "系统把网页地址的默认打开方式登记给了 IE，这个游戏在 IE 里打不开。已改用 $($browser.Name) 打开。" -ForegroundColor Yellow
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

# ───────────────────── 1. 检查参数、目录、工具和素材 ─────────────────────
# 端口先定下来、先校验：传错了就不用白等装依赖和构建。0 表示用默认端口
if ($Port -lt 0 -or $Port -gt 65535) {
    Stop-WithMessage "端口 $Port 不在 1 到 65535 之间。不写端口的话，「玩」用 4176，「开发」用 5173。"
}
if ($Port -eq 0) {
    if ($Dev) { $Port = 5173 } else { $Port = 4176 }
}
if (-not (Test-Path (Join-Path $gameDir 'package.json') -PathType Leaf)) {
    Stop-WithMessage "找不到游戏目录：$gameDir"
}
foreach ($tool in 'node', 'npm') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        Stop-WithMessage "PATH 里找不到 $tool。请先安装 Node.js（22.12 或更新的版本），再重新运行。"
    }
}
$node = (Get-Command node).Source
$nodeVersion = ((& node --version) | Select-Object -First 1).TrimStart('v').Split('.')
if (-not (([int]$nodeVersion[0] -gt 22) -or ([int]$nodeVersion[0] -eq 22 -and [int]$nodeVersion[1] -ge 12))) {
    Write-Host "注意：本机的 Node.js 是 $($nodeVersion[0]).$($nodeVersion[1]) 版，游戏需要 22.12 或更新的版本，可能跑不起来。" -ForegroundColor Yellow
}

# 图集、音效和素材清单是素材流水线（npm run assets:build）的产物，游戏的正式构建不会重新生成它们；缺了游戏起不来
$manifest = Join-Path $gameDir 'public\assets\manifest.json'
if (-not (Test-Path $manifest -PathType Leaf)) {
    Stop-WithMessage "找不到素材：$manifest 。先在 $gameDir 里运行一次「npm run assets:build」（需要系统 Chrome、uv 和 ffmpeg），再启动。"
}

# ───────────────────── 2. 依赖 ─────────────────────
# 没装过依赖，或者 package-lock.json 和上次安装时不一样了，才重新安装
$lockFile = Join-Path $gameDir 'package-lock.json'
$viteBin = Join-Path $gameDir 'node_modules\vite\bin\vite.js'
$stampFile = Join-Path $gameDir 'node_modules\.game-next-deps'
$lockHash = (Get-FileHash $lockFile -Algorithm SHA256).Hash
$installed = (Test-Path $viteBin -PathType Leaf) -and (Test-Path $stampFile -PathType Leaf) -and ((Get-Content $stampFile -Raw).Trim() -eq $lockHash)
if (-not $installed) {
    Write-Host '正在安装依赖（npm ci）。第一次大约一两分钟，之后除非依赖变了，不会再装……' -ForegroundColor Yellow
    # npm 的提醒（例如「没有批准 esbuild 的安装脚本」）是写到错误输出流的。Windows PowerShell 5.1 会把原生命令的错误输出当成错误，
    # 所以这一段先不让它中断脚本，只看退出码
    $npmExit = 1
    $ErrorActionPreference = 'Continue'
    Push-Location $gameDir
    try {
        & npm ci
        $npmExit = $LASTEXITCODE
    } finally {
        Pop-Location
        $ErrorActionPreference = 'Stop'
    }
    if ($npmExit -ne 0) {
        Stop-WithMessage "npm ci 没有成功（退出码 $npmExit）。多半是网络问题，稍后再试一次；上面的输出里有原因。"
    }
    Set-Content -Path $stampFile -Value $lockHash -Encoding Ascii
    if (-not (Test-Path $viteBin -PathType Leaf)) {
        Stop-WithMessage '依赖装完了，但还是找不到 vite。在 game-next 目录里运行一次「npm ci」看看报错。'
    }
}

# ───────────────────── 3. 构建 ─────────────────────
# 直接用 vite 构建，和旧工程的启动脚本一样跳过类型检查：类型错误不影响产物，少等几秒。要完整检查用 npm run build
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
        if (-not (Test-Path (Join-Path $gameDir 'dist\index.html') -PathType Leaf)) {
            Stop-WithMessage '构建结束了，可是没有生成 dist\index.html。在 game-next 目录里运行一次「npm run build」看看。'
        }
    }
} finally {
    Pop-Location
}

# ───────────────────── 4. 启动服务器 ─────────────────────
# 监听所有网卡：同一网络里的手机或平板也能直接打开。只在可信的网络里用。
$bindAddress = '0.0.0.0'
$viteArgs = @("`"$viteBin`"")
if (-not $Dev) { $viteArgs += 'preview' }
$viteArgs += @('--port', "$Port", '--strictPort', '--host', $bindAddress, '--logLevel', 'error')
# strictPort：端口被占用时直接报错，不悄悄换端口（进度是和「地址加端口」绑定的，换了端口就看不到原来的进度）。logLevel=error：地址由下面统一打印
$server = Start-Process -FilePath $node -ArgumentList $viteArgs -WorkingDirectory $gameDir -NoNewWindow -PassThru

$url = "http://127.0.0.1:$Port/"
$ready = $false
# 端口在应答，但应答的不是我们的服务器
$foreign = $false
# 能不能查「端口是哪个进程在监听」。查不了的系统上退回到只看端口通不通，并且多等一会儿
$canTrace = [bool](Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue)
for ($attempt = 0; $attempt -lt 80; $attempt++) {
    if ($server.HasExited) { break }
    if (Test-GamePort -Number $Port) {
        if ($canTrace -and -not (Test-OwnPort -Number $Port -OwnerId $server.Id)) {
            # 端口被别的程序占着。我们的服务器发现之后会自己退出，等它
            $foreign = $true
            Start-Sleep -Milliseconds 250
            continue
        }
        # 是我们自己的服务器在应答。再等一下，确认它没有紧跟着退出
        if ($canTrace) { Start-Sleep -Milliseconds 300 } else { Start-Sleep -Milliseconds 1500 }
        if (-not $server.HasExited) {
            $ready = $true
        }
        break
    }
    Start-Sleep -Milliseconds 250
}

if (-not $ready) {
    if ($server.HasExited) {
        $problem = "服务器一启动就退出了，多半是端口 $Port 已经被别的程序占用（上面是它的报错）。如果游戏已经开着，直接在浏览器里打开 $url 就行；不然换一个端口再试，例如：.\start-game-next.ps1 -Port 4175"
    } else {
        Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
        $problem = "等了 20 秒服务器还没有起来。上面是它的输出，里面可能有原因。"
        if ($foreign) {
            $problem = "端口 $Port 已经被别的程序占用，现在应答的是那个程序。如果那就是想打开的游戏，直接在浏览器里打开 $url 就行；不然换一个端口再试，例如：.\start-game-next.ps1 -Port 4175"
        }
    }
    Stop-WithMessage $problem
}

Write-Host ''
Write-Host "游戏已经启动：$url" -ForegroundColor Green
if ($Dev) {
    Write-Host '开发模式：改了代码，浏览器会自动刷新。'
}
Write-Host '关掉这个窗口或按 Ctrl+C，游戏就停止。'
Write-Host '进度保存在这个浏览器里，并且和这个地址绑定：换一个端口或换一台设备，看到的是另一份进度。换设备之前，在家长中心的「数据」里导出备份。'
$addresses = @(Get-LanAddress)
if ($addresses.Count -gt 0) {
    Write-Host ''
    Write-Host '同一个网络里的手机或平板可以打开：' -ForegroundColor Green
    foreach ($address in $addresses) {
        Write-Host "    http://${address}:$Port/"
    }
    Write-Host '这台电脑现在正对着这个网络开放游戏：只在可信的 Wi-Fi 下玩，玩完关掉这个窗口。' -ForegroundColor Yellow
    if ($Dev) {
        Write-Host '开发模式带着调试接口，只在完全可信的网络里用。' -ForegroundColor Yellow
    }
} else {
    Write-Host '没有找到局域网地址：这台电脑现在好像没有连网络，手机、平板打不开。' -ForegroundColor Yellow
}
if (-not $NoOpen) {
    Open-InBrowser -Url $url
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
