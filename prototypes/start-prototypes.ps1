<#
.SYNOPSIS
    启动《苏小莓的梦幻小镇》的美术方向小样（prototypes/，docs/13 的 E0 / E1，现在停在 G1 等你确认方向）。
.DESCRIPTION
    检查依赖 → 构建成静态页面 → 只在本机启动 → 自动打开浏览器（Chrome、Edge 或 Firefox）。
    关掉这个窗口，或者按 Ctrl+C，服务就停止。
    只监听本机回环地址 http://127.0.0.1:4180/，不对局域网开放（这台电脑的防火墙没有开）。
    手机和小屏的画面在页面里按真实尺寸看，不需要用真机连进来。
    这是实验目录：不读写正式游戏的存档，也不改动 game/ 和 game-next/。
.EXAMPLE
    .\start-prototypes.ps1
    浏览器自动打开 http://127.0.0.1:4180/
.EXAMPLE
    .\start-prototypes.ps1 -Dev
    开发模式：不构建，改了代码浏览器自动刷新
.EXAMPLE
    .\start-prototypes.ps1 -Port 4181 -NoOpen
    换一个端口，并且不自动打开浏览器
#>
#requires -Version 5.1
param(
    # 开发模式：改了代码后浏览器自动刷新（不构建，直接用开发服务器）
    [switch]$Dev,

    # 不自动打开浏览器
    [switch]$NoOpen,

    # 端口，默认 4180（docs/13 §5.3）
    [int]$Port = 4180
)

$ErrorActionPreference = 'Stop'
$appDir = $PSScriptRoot

# 在 PowerShell 7 里运行「powershell .\start-prototypes.ps1」时，5.1 会把 7 的模块目录排在前面，结果找不到自己的命令（例如 Get-FileHash）。
# 这里只调整当前这个进程的模块搜索顺序，把系统自带的目录放回最前面，不改任何设置
if ($PSVersionTable.PSVersion.Major -le 5) {
    $systemModules = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\Modules'
    $env:PSModulePath = (@($systemModules) + @($env:PSModulePath -split ';' | Where-Object { $_ -and $_ -ne $systemModules })) -join ';'
}

# 只连一下本机的回环地址，不经过代理，也不发请求
function Test-AppPort {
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
# 只看「端口通不通」不够：端口被别的程序占着时它也在应答，会误报「已经启动」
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

# 打开页面。这台电脑把网页地址的默认打开方式登记给了没装的 IE（悬空的），
# 所以不靠「系统默认浏览器」，直接找到装了的 Chrome、Edge 或 Firefox 再打开
function Open-InBrowser {
    param([string]$Url)
    $browser = Find-Browser
    if (-not $browser) {
        Write-Host "没有找到 Chrome、Edge 或 Firefox。请用别的现代浏览器打开 $Url" -ForegroundColor Yellow
        return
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
if ($Port -lt 1 -or $Port -gt 65535) {
    Stop-WithMessage "端口 $Port 不在 1 到 65535 之间。不写的话用 4180。"
}
if (-not (Test-Path (Join-Path $appDir 'package.json') -PathType Leaf)) {
    Stop-WithMessage "找不到 prototypes 目录：$appDir"
}
foreach ($tool in 'node', 'npm') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        Stop-WithMessage "PATH 里找不到 $tool。请先安装 Node.js（22.12 或更新的版本），再重新运行。"
    }
}
$node = (Get-Command node).Source
$nodeVersion = ((& node --version) | Select-Object -First 1).TrimStart('v').Split('.')
if (-not (([int]$nodeVersion[0] -gt 22) -or ([int]$nodeVersion[0] -eq 22 -and [int]$nodeVersion[1] -ge 12))) {
    Write-Host "注意：本机的 Node.js 是 $($nodeVersion[0]).$($nodeVersion[1]) 版，小样需要 22.12 或更新的版本，可能跑不起来。" -ForegroundColor Yellow
}

# 素材是素材流水线（npm run assets:build）的产物，页面的构建不会重新生成；缺了页面打不开
$manifest = Join-Path $appDir 'public\assets\manifest.json'
if (-not (Test-Path $manifest -PathType Leaf)) {
    Stop-WithMessage "找不到素材：$manifest 。先在 $appDir 里运行一次「npm run assets:build」（需要系统 Chrome），再启动。"
}

# ───────────────────── 2. 依赖 ─────────────────────
# 没装过依赖，或者 package-lock.json 和上次安装时不一样了，才重新安装
$lockFile = Join-Path $appDir 'package-lock.json'
$viteBin = Join-Path $appDir 'node_modules\vite\bin\vite.js'
$stampFile = Join-Path $appDir 'node_modules\.prototypes-deps'
$lockHash = (Get-FileHash $lockFile -Algorithm SHA256).Hash
$installed = (Test-Path $viteBin -PathType Leaf) -and (Test-Path $stampFile -PathType Leaf) -and ((Get-Content $stampFile -Raw).Trim() -eq $lockHash)
if (-not $installed) {
    Write-Host '正在安装依赖（npm ci）。第一次大约一两分钟，之后除非依赖变了，不会再装……' -ForegroundColor Yellow
    # npm 的提醒是写到错误输出流的。Windows PowerShell 5.1 会把原生命令的错误输出当成错误，
    # 所以这一段先不让它中断脚本，只看退出码
    $npmExit = 1
    $ErrorActionPreference = 'Continue'
    Push-Location $appDir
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
        Stop-WithMessage '依赖装完了，但还是找不到 vite。在 prototypes 目录里运行一次「npm ci」看看报错。'
    }
}

# ───────────────────── 3. 构建 ─────────────────────
# 直接用 vite 构建，跳过类型检查：类型错误不影响产物，少等几秒。要完整检查用 npm run build
Push-Location $appDir
try {
    if (-not $Dev) {
        Write-Host '正在构建静态页面，几秒钟……' -ForegroundColor Yellow
        $ErrorActionPreference = 'Continue'
        $buildOutput = (& node $viteBin build 2>&1 | Out-String)
        $buildExit = $LASTEXITCODE
        $ErrorActionPreference = 'Stop'
        if ($buildExit -ne 0) {
            Write-Host ($buildOutput -replace '\x1b\[[0-9;]*m', '')
            Stop-WithMessage "构建没有成功（退出码 $buildExit）。上面是构建的输出，里面有原因。"
        }
        if (-not (Test-Path (Join-Path $appDir 'dist\index.html') -PathType Leaf)) {
            Stop-WithMessage '构建结束了，可是没有生成 dist\index.html。在 prototypes 目录里运行一次「npm run build」看看。'
        }
    }
} finally {
    Pop-Location
}

# ───────────────────── 4. 启动服务器（只监听本机回环地址） ─────────────────────
# 不监听 0.0.0.0：这台电脑的防火墙没有开，未经同意不对局域网开放。
# strictPort：端口被占用时直接报错退出，不悄悄换端口，也不去接管别人的服务（4173 / 4176 / 5200 是正式工程的）
$viteArgs = @("`"$viteBin`"")
if (-not $Dev) { $viteArgs += 'preview' }
$viteArgs += @('--port', "$Port", '--strictPort', '--host', '127.0.0.1', '--logLevel', 'error')
$server = Start-Process -FilePath $node -ArgumentList $viteArgs -WorkingDirectory $appDir -NoNewWindow -PassThru

$url = "http://127.0.0.1:$Port/"
$ready = $false
# 端口在应答，但应答的不是我们的服务器
$foreign = $false
$canTrace = [bool](Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue)
for ($attempt = 0; $attempt -lt 80; $attempt++) {
    if ($server.HasExited) { break }
    if (Test-AppPort -Number $Port) {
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
    # 建议换的端口不能就是现在这个
    $otherPort = 4181
    if ($Port -eq 4181) { $otherPort = 4180 }
    if ($server.HasExited) {
        $problem = "服务器一启动就退出了，多半是端口 $Port 已经被别的程序占用（上面是它的报错）。换一个端口再试，例如：.\start-prototypes.ps1 -Port $otherPort"
    } else {
        Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
        $problem = "等了 20 秒服务器还没有起来。上面是它的输出，里面可能有原因。"
    }
    if ($foreign) {
        $problem = "端口 $Port 已经被别的程序占用，现在应答的是那个程序（不去接管它）。换一个端口再试，例如：.\start-prototypes.ps1 -Port $otherPort"
    }
    Stop-WithMessage $problem
}

Write-Host ''
Write-Host "小样已经启动：$url" -ForegroundColor Green
if ($Dev) {
    Write-Host '开发模式：改了代码，浏览器会自动刷新。'
}
Write-Host '只在这台电脑上能打开（不对局域网开放）。关掉这个窗口或按 Ctrl+C，服务就停止。'
Write-Host ''
Write-Host '从哪开始看：'
Write-Host '    入口（两套风格、G1 确认表）   #/'
Write-Host '    关键画面（可切换风格和视口）   #/scene/s1/desktop'
Write-Host '    只有画面、按真实尺寸           #/embed/s1/phone'
Write-Host '    角色与表情                     #/characters'
Write-Host '    图标与按钮状态                 #/icons'
Write-Host '    历史版本对照                   #/compare/desktop'
Write-Host ''
Write-Host '这是实验，不保存正式金币/装备。现在停在 G1：要等你确认了方向，才会开始做三个玩法原型。' -ForegroundColor Yellow
if (-not $NoOpen) {
    Open-InBrowser -Url $url
}

# ───────────────────── 5. 等服务器退出 ─────────────────────
try {
    $server.WaitForExit()
    Write-Host ''
    Write-Host '服务已经停止。' -ForegroundColor Yellow
} finally {
    # 脚本因为别的原因结束时，不让服务器留在后台
    if (-not $server.HasExited) {
        Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
    }
}
