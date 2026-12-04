<#
.SYNOPSIS
    把 .agents/skills/（唯一源）同步成 .claude/skills/（Claude Code 读取的副本）。
.DESCRIPTION
    - 逐文件比较 SHA256，只复制有变化的文件；
    - 删除副本里“源中已经不存在”的文件——只限源里存在的 Skill 自己的目录内，其它目录不碰；
    - 清掉已撤销 Skill 的副本——只限下面 $Revoked 里列出的名字，不碰用户自定义的目录；
    - 不依赖符号链接权限。只改源（.agents/skills），不要直接改副本。
.PARAMETER Check
    只校验不写入；有缺失、不一致或已撤销 Skill 的副本还在时退出码 1。
.EXAMPLE
    pwsh -File scripts/sync-skills.ps1
    pwsh -File scripts/sync-skills.ps1 -Check
#>
[CmdletBinding()]
param(
    [switch] $Check
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$sourceRoot = Join-Path $repoRoot '.agents\skills'
$targetRoot = Join-Path $repoRoot '.claude\skills'

# 已撤销的 Skill：正文已经移进别的 Skill 的 references/（或指向既有文档），源里不再有目录。
# 副本里如果还留着同名目录，同步时清掉；这里是受管清单，只写本仓库明确拥有并撤销的名字。
$Revoked = @('phaser-game-dev')

if (-not (Test-Path -LiteralPath $sourceRoot)) {
    Write-Error "找不到源目录：$sourceRoot"
    exit 1
}

$skills = @(Get-ChildItem -LiteralPath $sourceRoot -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'SKILL.md') } | Sort-Object Name)
if ($skills.Count -eq 0) {
    Write-Error "源目录里没有 Skill（需要 <名称>/SKILL.md）：$sourceRoot"
    exit 1
}

function Get-RelativeFiles([string] $Root) {
    $map = @{}
    if (Test-Path -LiteralPath $Root) {
        foreach ($file in Get-ChildItem -LiteralPath $Root -Recurse -File) {
            $relative = $file.FullName.Substring($Root.Length + 1)
            $map[$relative] = $file.FullName
        }
    }
    return $map
}

function Test-SameFile([string] $From, [string] $To) {
    if (-not (Test-Path -LiteralPath $To)) { return $false }
    return (Get-FileHash -LiteralPath $From -Algorithm SHA256).Hash -eq (Get-FileHash -LiteralPath $To -Algorithm SHA256).Hash
}

$copied = 0
$removed = 0
$problems = New-Object System.Collections.ArrayList

foreach ($skill in $skills) {
    $sourceDir = $skill.FullName
    $targetDir = Join-Path $targetRoot $skill.Name
    $sourceFiles = Get-RelativeFiles $sourceDir
    $targetFiles = Get-RelativeFiles $targetDir

    foreach ($relative in $sourceFiles.Keys) {
        $from = $sourceFiles[$relative]
        $to = Join-Path $targetDir $relative
        if (Test-SameFile $from $to) { continue }
        $null = $problems.Add("需要同步：$($skill.Name)/$relative")
        if (-not $Check) {
            $parent = Split-Path -Parent $to
            if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
            Copy-Item -LiteralPath $from -Destination $to -Force
            $copied++
        }
    }

    foreach ($relative in @($targetFiles.Keys)) {
        if ($sourceFiles.ContainsKey($relative)) { continue }
        $full = [IO.Path]::GetFullPath($targetFiles[$relative])
        $prefix = $targetDir + [IO.Path]::DirectorySeparatorChar
        if (-not $full.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { continue }
        $null = $problems.Add("多余的副本：$($skill.Name)/$relative")
        if (-not $Check) {
            Remove-Item -LiteralPath $full -Force
            $removed++
        }
    }

    if (-not $Check) {
        # 清掉删除后留下的空目录（最深的一层先处理）
        $empties = @(Get-ChildItem -LiteralPath $targetDir -Recurse -Directory -ErrorAction SilentlyContinue | Sort-Object { $_.FullName.Length } -Descending)
        foreach ($dir in $empties) {
            if (@(Get-ChildItem -LiteralPath $dir.FullName -Force).Count -eq 0) { Remove-Item -LiteralPath $dir.FullName -Force }
        }
    }
}

# 已撤销的 Skill：副本里不应该再有
foreach ($name in $Revoked) {
    if ($skills.Name -contains $name) {
        Write-Error "受管清单里的「$name」在源里还有目录：先从源里删掉，再把它列进 $Revoked。"
        exit 1
    }
    $stale = Join-Path $targetRoot $name
    if (Test-Path -LiteralPath $stale) {
        $null = $problems.Add("已撤销的 Skill 副本还在：$name")
        if (-not $Check) {
            Remove-Item -LiteralPath $stale -Recurse -Force
            $removed++
        }
    }
}

if ($Check) {
    if ($problems.Count -gt 0) {
        $problems | ForEach-Object { Write-Host $_ }
        Write-Host "校验未通过：$($problems.Count) 处不一致。运行 pwsh -File scripts/sync-skills.ps1 同步。"
        exit 1
    }
    Write-Host "校验通过：$($skills.Count) 个 Skill 的副本与源一致，已撤销的 $($Revoked.Count) 个不在副本里。"
    exit 0
}

# 同步后立刻自检一次，确保结果确实一致
$leftover = New-Object System.Collections.ArrayList
foreach ($skill in $skills) {
    $targetDir = Join-Path $targetRoot $skill.Name
    foreach ($relative in (Get-RelativeFiles $skill.FullName).Keys) {
        if (-not (Test-SameFile (Join-Path $skill.FullName $relative) (Join-Path $targetDir $relative))) { $null = $leftover.Add("$($skill.Name)/$relative") }
    }
}
foreach ($name in $Revoked) {
    if (Test-Path -LiteralPath (Join-Path $targetRoot $name)) { $null = $leftover.Add("已撤销：$name") }
}
if ($leftover.Count -gt 0) {
    $leftover | ForEach-Object { Write-Host $_ }
    Write-Error "同步后仍有 $($leftover.Count) 处不一致"
    exit 1
}
Write-Host "已同步 $($skills.Count) 个 Skill：复制 $copied 个文件，删除 $removed 个文件或目录。"
exit 0
