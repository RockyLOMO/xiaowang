# 《苏小莓的梦幻小镇》Agent 开发环境与 Skills 准备指南

> 版本：v1.0（2026-11-30）
> 对应主规格：[9-Phaser技术架构与完整玩法实施方案.md](../game-next/9-Phaser技术架构与完整玩法实施方案.md)
> 目标：Windows 10 本机、Codex / Claude Code 等 Coding Agent、Phaser 3.90 + TypeScript + Vite、纯静态 Web。
> 本文是准备和实施指南，不是本机软件检测报告。命令需在实际机器验证；不默认安装全部可选工具，不要求云服务、Docker 或本地大模型。与游戏架构冲突时以 9 号文档为准。

> **现行入口（2026-12-04 起）**：公共工具链已经统一到仓库根目录——根 `package.json` / `package-lock.json`（只装 `@playwright/test` 1.65.1）、`tools/playwright/`、`.playwright/cli.config.json`、`scripts/setup.ps1`、`scripts/check-env.ps1 -Project`、`scripts/sync-skills.ps1`；方案和实测见 [26-全仓库公共工具链与Agent-Skills统一实施方案.md](26-全仓库公共工具链与Agent-Skills统一实施方案.md)。本文第 3.1 节的全局 `playwright-cli` 安装和第 9 节的初始化脚本是 2026-11-30 为 game-next 环境写的计划，不再是现行做法；其余内容作为环境准备的历史参考保留。

## 1. 核心目标

让 Agent 能独立完成「读取规格 → 编码 → 生成/加工素材 → 启动游戏 → 真实浏览器试玩 → 看截图和日志 → 修复 → 重测 → Git 提交」。优先提高真实游戏质量，而不是堆积 Skill 或 MCP。游戏运行仍然纯前端；以下美术、测试、AI 工具只在开发阶段使用，不进入玩家运行环境。

环境分三层：

- 机器级：Node、Git、浏览器、Python/uv、FFmpeg、图片工具。
- 项目级：锁定 Phaser、TypeScript、Vite、Vitest、Playwright、内容与素材工具；提交 lockfile。
- Agent 级：AGENTS.md、可复用 Skills、浏览器 CLI/MCP、可选图像生成能力。任何 Agent 都可以执行相同命令与验收标准。

## 2. 预装工具清单

| 优先级 | 工具 | 建议与用途 | 检测命令 |
|---|---|---|---|
| 必须 | Node.js 22 LTS | 选择满足 Vite 最低要求的 22.12+ 补丁版本；实际锁定已验证版本 | node -v |
| 必须 | npm | 随 Node 安装；依赖锁定、npm ci | npm -v |
| 必须 | Git | 提交、分支、回滚 | git --version |
| 必须 | Chrome 或可用 Chromium 浏览器 | 手工和自动试玩 | Chrome 关于页面 / 程序路径 |
| 强烈推荐 | Python 3.12 | 素材处理、脚本；固定解释器版本 | py -3.12 --version |
| 强烈推荐 | uv | 便携 Python 依赖/工具管理 | uv --version |
| 强烈推荐 | FFmpeg | 语音/音效编码、归一化、剪辑 | ffmpeg -version |
| 强烈推荐 | ImageMagick 7 | 图片缩放、透明通道、格式转换、拼图 | magick -version |
| 推荐 | Git LFS | 仅需要大型原始美术资源时启用 | git lfs version |
| 可选 | Inkscape | 矢量素材编辑、SVG 导出 | inkscape --version |
| 可选 | GIMP | 透明边缘、手工修图 | 图形界面 |
| 可选 | GitHub CLI | PR 和仓库操作；已有 GitHub connector 时不必装 | gh --version |
| 可选 | VS Code | 人工查看代码、调试 | code --version |

下载优先使用官方网站或可信包管理器，核对发布者。Win10 已退出常规支持，浏览器和开发工具后续可能停止兼容；不能假定最新版本必然可用。先以当前 Chrome 和锁定工具链做烟雾测试，遇到实际阻断再用受支持的 Windows 版本或 Linux/WSL2 测试环境。WSL2 是否适用取决于 Windows 版本、虚拟化和浏览器运行方式，不能当作无条件解决方案。

### 2.1 Windows 安装（PowerShell 示例）

先检查 winget --version。如果不可用，走官方安装包，不为安装 winget 而修改系统安全策略。以下为常用包 ID 示例；先用 winget search --id <ID> -e 核对发布者、版本和来源。安装前确认缺失，不重复安装；Node 选择 22.x 具体版本，不能盲装当前默认 LTS。

~~~powershell
winget --version
winget search --id OpenJS.NodeJS.LTS -e
winget show --id OpenJS.NodeJS.LTS -e --versions
# 替换实际查到的 22.x 补丁版本；不要照抄占位符。
winget install --id OpenJS.NodeJS.LTS -e --version <22.x.y>
winget install --id Git.Git -e
winget install --id Google.Chrome -e
winget install --id Python.Python.3.12 -e
winget install --id astral-sh.uv -e
winget install --id Gyan.FFmpeg -e
winget install --id ImageMagick.ImageMagick -e
# 需要时再装：
# winget install --id GitHub.GitLFS -e
# winget install --id GitHub.cli -e
# winget install --id Inkscape.Inkscape -e
# winget install --id GIMP.GIMP.3 -e
# winget install --id Microsoft.VisualStudioCode -e
~~~

包 ID/版本可能随软件仓库变化；失败时核查而非批量尝试未知安装脚本。安装完重新打开终端确认 PATH。不要全局安装 Phaser、TypeScript、Vite、Vitest；全部由项目管理。避免在 PowerShell 中执行来源不明的远程脚本、关闭防护或永久设置 ExecutionPolicy Bypass。

### 2.2 最小验收

~~~powershell
node --version
npm --version
git --version
py -3.12 --version
uv --version
ffmpeg -version
magick -version
git lfs version
Get-Command node,npm,git,uv,ffmpeg,magick -ErrorAction SilentlyContinue
~~~

若 PowerShell 的 npm.ps1 被策略阻止，优先使用 npm.cmd，遵守机器现有策略；不要为了 npm 全局关闭安全策略。Chrome 可用路径通过实际安装位置检测（常见 Program Files、Program Files (x86)、LocalAppData）；不要把某个硬编码路径当作唯一有效安装。

## 3. Agent 专用工具和 Skills（外部）

### 3.1 Playwright CLI + Skill：首选

CLI 是 Agent 的快速交互式试玩工具，项目 @playwright/test 是可重复自动回归测试；两者互补而不是替代。Phaser Canvas 内部 sprite 不在普通 DOM 树上，必须支持截图、坐标、拖拽和键盘，并核对逻辑状态。

官方：https://github.com/microsoft/playwright-cli

~~~powershell
npm install -g @playwright/cli@latest
playwright-cli --help
playwright-cli install --help

# Codex / agents 目录（以本机 help 支持的参数为准）
playwright-cli install --skills=agents -g

# 若使用 Claude Code，也可按其目录安装；不是必须同时安装两份
playwright-cli install --skills=claude -g

playwright-cli --version
~~~

上面命令沿用当前讨论中的官方 CLI 用法；CLI 版本变化时先以 README/help 为准，成功后记录版本，不在每次运行时自动更新。新版本 Playwright 官方 Windows 支持基线可能已是 Win11+；Win10 必须实际验证。优先复用机器上可运行的 Chrome；如果浏览器驱动不兼容，锁定经过验证的 Playwright 版本或在受支持环境执行正式 E2E。不要把 unsupported 平台测试结果当成官方支持承诺。

交互示例（运行前检查 help）：

~~~powershell
# 先在另一终端启动游戏
# npm run dev -- --host 127.0.0.1
playwright-cli open http://127.0.0.1:5173/
playwright-cli snapshot
playwright-cli screenshot
playwright-cli --help
~~~

默认用独立、临时测试浏览器 profile，避免误操作孩子真实存档或个人浏览器账号。不访问无关网页、不上传截图或备份。工具生成的临时结果进入 gitignore，只有明确筛选的测试基线图入库。

### 3.2 ImageGen Skill：有图像生成能力才启用

用于原创人物模板、服装分层、宠物、家具、建筑、甜品、图标和背景。

官方 Skill 参考：https://github.com/openai/skills/tree/main/skills/.system/imagegen

- 若 Codex 已提供 ImageGen Skill 和图像生成工具，不重复安装。
- 若其他 Agent 只有 Skill 文本、没有图像模型或 API，则不能实际出图；可以先生成 SVG 占位、素材清单与制作任务。
- 外部图像生成 API 只在用户授权、明确预算和用途时接入；密钥置于本机安全环境变量，不进 Git，不放进浏览器运行包。
- 不使用儿童个人照片、未许可 IP、未授权第三方素材。保留源图、提示、版本、来源和许可。
- 不把网上图片直接视为可分发素材；生成后必须检查形象一致、透明边缘、锚点、裁切、角色遮挡和许可。
- 图像生成失败不应阻断基础架构开发；采用明确标注的占位图，后续按素材验收替换。

### 3.3 Chrome DevTools MCP：性能排查时启用

官方：https://github.com/ChromeDevTools/chrome-devtools-mcp

~~~powershell
codex mcp add chrome-devtools -- npx -y chrome-devtools-mcp@latest --isolated --no-usage-statistics
codex mcp list
~~~

命令以当前 Codex 和 MCP help 为准。验证后建议固定 MCP npm 版本，避免每次启动自动下载不确定代码。隔离 profile，不连接正在使用的私人浏览器；仅访问本地开发站点。MCP 可用于控制台、网络、CPU/帧率、性能 trace、内存与纹理资源问题；Playwright 做普通操作和回归。平时不要求两个工具始终运行，以免增加上下文消耗和资源占用。未经授权不启用远程调试端口对外监听。

### 3.4 Skill Creator：项目专用 Skill 创建与维护

官方参考：https://github.com/openai/skills/tree/main/skills/.system/skill-creator

使用 Agent 内置 Skill Creator（若有），把反复使用的工作流程整理成项目级 SKILL.md、references/、scripts/。不必下载整个网上 Skill 仓库，不自动信任第三方 Skill 中的 shell 命令。审查所有脚本，确认依赖、网络访问、写入目录和许可；Skill 不拥有额外权限。

### 3.5 Agent 环境差异

Codex：项目规范 AGENTS.md，项目 Skills 优先 .agents/skills/；Claude Code：CLAUDE.md、.claude/skills/。具体发现路径与功能随版本变化，以各 Agent 官方文档和本机工具为准。共享流程、参考文档、脚本只维护一份，可用短入口或生成同步副本；Windows 不依赖符号链接权限。不能假设普通聊天窗口自动访问本机文件、终端、图像工具或浏览器。需要由本机 Coding Agent 在已授权仓库目录中执行。

## 4. 项目自定义 Skills 建设

以下为计划建设的 xiaowang 专用 Skills，不是已有的第三方安装包。先做 P0 六项，再按需要拆分，避免重复规范。

| Skill | 优先级 | 适用触发条件 | 核心内容与验收 |
|---|---|---|---|
| phaser-game-dev | P0 | 新场景、交互、动画 | SceneScope、统一坐标、资源加载、生命周期清理；真机触摸与 WebGL/Canvas |
| game-playtest | P0 | 每次可见功能变更 | 启动、实际点击拖拽、截图、控制台、只读状态、复测 |
| game-asset-pipeline | P0 | 新素材、图集、图片变更 | 源图、透明、锚点、WebP/PNG、manifest、许可、截图验收 |
| paper-doll-system | P0 | 角色、衣饰、表情 | rig/layer/anchor/coverTags；组合截图与裁切检查 |
| educational-content | P0 | 英语、数学、难度 | D1–D5、可解性、语法、seed、证据、提示与课程范围 |
| game-ui-design | P0 | UI、布局、可访问交互 | 绘本风统一、48px 触控、横竖屏、焦点、减少动态 |
| game-economy | P1 | 钱包、XP、奖励、商店 | 固定奖励报价、单次结算、购买、经济模拟 |
| game-audio | P1 | 音效、英语朗读 | 语音审核、音量、播放 token、无音频回退 |
| game-save-storage | P1 | 存档、迁移、恢复 | IndexedDB 事务、幂等、水位、跨标签、备份 |
| game-performance | P1 | 渲染优化、设备问题 | 纹理预算、帧率、切换泄漏、低端设备 |
| game-static-deploy | P2 | 部署、PWA、APK | 相对路径、缓存版本、离线、静态发布 |

### 4.1 仓库组织（建议）

~~~text
xiaowang/
  AGENTS.md                         # 全仓库强制约束和命令
  CLAUDE.md                         # 可选短入口，链接共享规范
  .agents/skills/
    phaser-game-dev/SKILL.md
    game-playtest/SKILL.md
    game-playtest/scripts/
    game-asset-pipeline/SKILL.md
    game-asset-pipeline/references/
    game-asset-pipeline/scripts/
    paper-doll-system/SKILL.md
    educational-content/SKILL.md
    game-ui-design/SKILL.md
    ...                             # 后续 Skills
  .claude/skills/                   # 可选，由共享源生成短入口
  docs/
    9-Phaser技术架构与完整玩法实施方案.md
    10-Agent开发环境与Skills准备指南.md
  scripts/
    setup-agent.ps1                 # 计划：检测并按确认安装
    check-env.ps1                   # 计划：只读检测
    sync-skills.ps1                 # 可选：生成 Agent 专属入口
  game/                             # 旧工程保留
  game-next/                        # 新工程，按 9 号规格实施
~~~

Skill 定义最小结构：

~~~markdown
---
name: game-playtest
description: Run and visually verify xiaowang Phaser gameplay after UI, scene, input or asset changes.
---

# Workflow
1. Read docs/9 and AGENTS.md; inspect the affected game scene.
2. Start the local Vite server on loopback using the project's locked dependencies.
3. Exercise the actual gameplay, not just DOM presence or direct database edits.
4. Check screenshots, console errors, persistence and reward idempotency.
5. Fix regressions, rerun tests and report device/browser/renderer coverage.

# References
- references/playtest-checklist.md

# Completion
Report commands, real test results, screenshots and unverified items.
~~~

SKILL.md 保持短小，复杂规范放 references/，确定性工作放 scripts/。避免把完整 9 号文档重复粘贴到每个 Skill。Agent 按任务选择一至数个相关 Skill，不能因为有 Skill 就跳过实际测试。命令、版本和验收项由 AGENTS.md 统一约束。

### 4.2 AGENTS.md 应包含的约束

- 新架构主规格为 docs/9；本指南负责环境和工具。
- 不把旧 game/ 自动改成新框架；新 game-next/ 尚未建立时先做 P0-R。
- domain 禁止依赖 Phaser、DOM、IndexedDB；视图不得直接发金币或篡改学习记录。
- 游戏运行不依赖 AI API、远程 CDN、后端、分析追踪。
- 使用 package-lock.json 和 npm ci；版本变更有理由并通过测试。
- 每个玩法必须实际运行，验证触摸、截图、存档、难度和奖励；不能只过类型检查。
- 保护旧存档、素材源文件、用户工作树和其他分支；不 force push、不随意清理未跟踪文件。
- 提交前审查 git status、git diff、测试、许可和密钥；只提交本任务相关内容。未经要求不自动合并 main、部署或公开。
- 明确记录哪些已验证、哪些未验证、哪些仍为占位。

## 5. 项目本地依赖与命令

在新工程初始化后，按 9 号方案选择并锁定版本。已有 lockfile 时用 npm ci，不重新安装 latest。Phaser 固定 3.90.0；其他依赖先通过 Windows/Node 兼容性测试再锁定。

~~~powershell
# 此段只在 game-next/ 首次初始化时由 Agent 执行
# 不是当前仓库已经可运行的命令清单。
npm install --save-exact phaser@3.90.0
# 如选择轻量 IndexedDB 封装：
# npm install --save-exact idb
npm install -D --save-exact typescript vite vitest @playwright/test
# 先评估系统 Chrome 的可用性，再按需安装测试浏览器：
npx playwright install chromium
~~~

建议 package.json 提供下列 scripts；按 9 号文档实现，而不是仅用空脚本占位。

| 命令 | 目标 |
|---|---|
| npm ci | 可复现安装 |
| npm run dev | 本地 Vite 服务 |
| npm run content:check | JSON schema、ID、资源引用、题目参数 |
| npm run assets:build | 素材图集、manifest、语音清单 |
| npm run typecheck | tsc --noEmit |
| npm test | Vitest 单测 |
| npm run build | 类型检查 + Vite 构建 |
| npm run test:e2e | 真实浏览器测试 |
| npm run test:all | 单测、构建与 E2E |

浏览器安装和 npm/Python 下载是开发阶段网络访问，正常玩家不需要。锁定 Node 版本（例如 .node-version）、package-lock.json、Python 项目 pyproject.toml/uv.lock（如使用）。CI 可采用受支持的操作系统与锁定版本，不以 CI 成功代替 Win10 真机验证。

## 6. 美术素材流水线

### 6.1 工具选型：按需最小化

| 工具 | 用途 | 安装方式建议 |
|---|---|---|
| Pillow | 批量缩放、裁剪、透明图合成 | uv 项目锁定 |
| rembg | 背景去除 | 单独素材工具环境，CPU 版优先；模型按需下载 |
| OpenCV | 复杂对齐、图像检测 | 可选；Pillow 足够时不装 |
| ImageMagick | CLI 批量转换、拼图、检查 | 本机级 |
| Sharp | Node 图片处理 | 可选，和 Pillow 部分重复 |
| free-tex-packer-core | 自动纹理图集 | 候选开发依赖，核查维护与兼容性 |
| SVGO | SVG 优化 | 项目开发依赖 |
| Inkscape/GIMP | 人工修图和矢量导出 | 可选桌面工具 |
| Piper TTS | 本地英语语音合成 | 独立 uv 环境；模型授权审核 |
| FFmpeg | 音频处理、必要视频/动画素材处理 | 本机级 |

建议先用 Pillow + ImageMagick + FFmpeg + 一个图集工具。只有出现明确需求再引入 rembg、OpenCV、Sharp，不在全局 Python 中混装。rembg/Piper 可能下载较大模型、消耗 CPU/磁盘；不要默认预装 CUDA/GPU 环境。

### 6.2 Python 素材工作区示例

~~~powershell
# 示例：在独立的素材工具工作目录创建 pyproject.toml
uv init --python 3.12
uv add pillow
# 有复杂图像检测需求再执行：
# uv add opencv-python-headless
# 需要去背景且确认兼容版本时：
# uv add "rembg[cpu]"
uv sync --locked
uv run python -c "from PIL import Image; print(Image.__version__)"
~~~

首次 uv add 会建立锁文件，后续只运行 uv sync --locked；提交 pyproject.toml 和 uv.lock，忽略 .venv、模型缓存、临时生成结果。Piper 可使用经审计的 piper-tts 版本和指定声音模型；以项目脚本调用，固定模型版本/校验值，不将未知许可的语音发布到静态网站。不要假定模型授权自动涵盖所有用途。

### 6.3 实际美术流程

~~~mermaid
flowchart TD
  A[原创或已授权参考 / ImageGen] --> B[保存源图及生成记录]
  B --> C[去背景与透明边缘检查]
  C --> D[模板锚点和角色遮挡对齐]
  D --> E[WebP/PNG/SVG 优化]
  E --> F[图集 + manifest + 许可]
  F --> G[Phaser 实际加载与截图]
  G --> H{画面及交互达标?}
  H -- 否 --> C
  H -- 是 --> I[素材、配置、测试入库]
~~~

源图放 art-src/，运行资源放 public/assets/；同一稳定 assetId 对应版本化文件。图集最大尺寸初始建议 2048×2048，保留裁切前 sourceSize、trim、anchor、padding，纸娃娃必须统一模板坐标。构建时检查 alpha 通道、文件尺寸、哈希、缺失资源、命名冲突、许可记录。不能把图片下载大小当作 GPU 内存：一张 2048² RGBA 解码约 16 MiB。

小型命令示例（输入输出使用不同路径，避免覆盖原图）：

~~~powershell
magick identify -verbose input.png
magick input.png -resize "512x512>" -quality 90 output.webp
ffmpeg -i input.wav -codec:a libmp3lame -q:a 4 output.mp3
~~~

不要批量自动 trim 纸娃娃图层后丢失相对锚点；转换后检查 alpha 及边缘，声音转换后听检。所有游戏内素材必须同源静态可用，运行不请求图像生成 API。

## 7. 自动试玩与验收闭环

1. 读取 9 号规格、AGENTS.md 和相关 Skill；确定当前阶段及可验证任务。
2. 实现 pure domain 单测和 Phaser/DOM 交互，增加必要素材与数据。
3. 执行 content:check、typecheck、单测和构建。
4. 启动独立本地服务器与测试浏览器，创建测试角色，实际点击/触摸/拖动。
5. 截图核查实际画面；检查控制台、网络错误、资源路径、只读状态快照。
6. 执行刷新、场景切换、重试、背包/金币、存档恢复等验证；发现问题修复并重新测试。
7. 运行 E2E；只在用户要求或项目提交规则允许时 commit，汇报测试与未验证项。

### 7.1 Canvas 游戏的 Agent 测试策略

- 优先操作真实 UI。DOM 控件使用 role/label/test-id；Canvas sprite 使用截图、容器坐标与 camera 映射，禁止直接修改 IndexedDB 伪造任务完成。
- 为测试构建提供只读 debug state、稳定 seed、hit area 映射；生产构建移除 debug bridge，不开放发币/任意改档 API。
- 每次画面改动保存至少关键场景截图，检查文字溢出、遮挡、缩放、颜色、交互区域，而不是只检查元素存在。
- 每次奖励/存档修改验证重复点击、刷新、事务失败、取消、恢复；金币不得重复发放或负数。
- 以 9 号文档规定的横竖屏、WebGL/Canvas fallback、低端设备、重复场景切换、真实儿童试玩为发布门槛。自动截图和模拟触摸不等于真人/真机验收。
- 开发服务器默认 localhost/127.0.0.1；确需局域网真机测试时，明确授权、受信网络、临时开放，结束关闭；不把调试接口暴露公网。

### 7.2 建议首个完整测试用例

创建角色 → 小镇 → 美妆英语听选 → 甜品数学计数 → 结算星星币 → 精品店购买 → 小屋使用家具/衣服 → 刷新验证 → 重复结算失败 → 返回小镇。分别使用 D1 和已合法解锁的更高档验证奖励差异；关闭声音后切换阅读证据，不能把无声题当听力正确。记录实际浏览器版本、渲染器、视口、控制台与失败截图。

### 7.3 诊断与 Git 产物

建议 .gitignore 包含 node_modules、dist、.venv、.cache、模型缓存、playwright-report、test-results、临时截图、临时浏览器 profile、.env、凭据。可提交固定测试 fixture、审核后的基准截图和正式运行素材。不要误把所有 PNG/MP3 忽略掉。大型 art-src 原图必要时使用 Git LFS，发布产物必须包含真实文件，不能将 LFS 指针当图片。保留当前工作树已有修改，不擅自清理。

## 8. 暂时不需要准备的软件

| 软件/环境 | 决策 |
|---|---|
| Unity、Godot、Cocos Creator | 本方案不使用 |
| Phaser Editor | 可选，代码驱动开发不依赖 |
| Docker、MySQL、Redis | 无后端，暂不需要 |
| Blender | 2D 游戏不需要，除非后续确有素材生产用途 |
| ComfyUI、Stable Diffusion、本地大模型 | 暂不部署；有稳定图像生成能力时无需本地模型 |
| CUDA | 不为素材处理盲目安装；CPU 工具优先 |
| Android Studio/JDK/Android SDK | 仅进入 Capacitor APK 阶段再准备，届时按实际版本选型 |
| WSL2 | 可选兼容性备用环境，不要求首发安装 |

## 9. 后续一键初始化脚本规格（尚未实现）

### 9.1 check-env.ps1

只读检测操作系统、Node/npm、Git、Chrome、Python、uv、FFmpeg、ImageMagick、可选 Git LFS、Agent CLI、Playwright CLI、Skill 目录与项目 lockfile。输出 OK/MISSING/INCOMPATIBLE/OPTIONAL，版本、路径、建议修复命令；关键项缺失返回非零，选装项缺失只提示。支持 JSON 输出供 Agent 使用。无联网、无安装、无写系统设置。注意 PowerShell 5.1 兼容、中文 UTF-8、含空格路径和错误处理。

### 9.2 setup-agent.ps1

默认先报告计划；支持 -WhatIf（使用 ShouldProcess）、-CheckOnly、-InstallCore、-InstallMedia、-InstallAgentTools 等明确选项；未授权不自动安装全套，不默认需要管理员。按已检测状态跳过已有工具，版本不符先提示。用可信包 ID 和已确认版本，显示许可证/费用/模型下载量，失败立即明确记录；不会关闭安全策略、泄漏密钥、下载来源不明脚本或运行项目以外的清理命令。完成后重新执行 check-env，提示重新打开终端；不宣称安装成功除非版本实际可检测。

### 9.3 建设顺序

- E0：AGENTS.md + check-env + 最小环境版本清单；Win10 Chrome 与 Node 真实烟雾测试。
- E1：Playwright CLI/Skill、项目 E2E、game-playtest 和 phaser-game-dev；跑通 P0-R。
- E2：素材模板、ImageGen 能力检查、Pillow/FFmpeg、game-asset-pipeline、paper-doll-system。
- E3：educational-content、game-ui-design、核心任务/存档测试。
- E4：按需完善经济、音频、存储、性能、静态部署 Skills；可选自动同步入口和安装脚本。

不要等所有 Skill 都写完才开始 P0-R；先做最小可验证闭环，再在实际开发中提炼可复用 Skill。

## 10. 环境准备清单

- [ ] Node.js 22 LTS（22.12+，记录实际版本）
- [ ] Git、Chrome
- [ ] Python 3.12、uv
- [ ] FFmpeg、ImageMagick
- [ ] Git LFS（有大型素材时）
- [ ] Playwright CLI + Skill（在本机真实验证）
- [ ] 项目 Playwright E2E（锁定依赖）
- [ ] ImageGen Skill 或其他已授权生成能力（没有则占位）
- [ ] Chrome DevTools MCP（性能排查时）
- [ ] AGENTS.md 与 P0 项目 Skills
- [ ] 素材源文件、许可、图集与 manifest 管线
- [ ] 真实游戏启动、截图、触控、保存/恢复、测试通过
- [ ] Win10 兼容性或受支持环境备用方案

## 11. 官方资料

- Node.js：https://nodejs.org/
- Vite：https://vite.dev/guide/
- Phaser：https://docs.phaser.io/
- Git：https://git-scm.com/
- Python：https://www.python.org/
- uv：https://docs.astral.sh/uv/
- FFmpeg：https://ffmpeg.org/
- ImageMagick：https://imagemagick.org/
- Playwright CLI：https://github.com/microsoft/playwright-cli
- Playwright 测试：https://playwright.dev/docs/intro
- Chrome DevTools MCP：https://github.com/ChromeDevTools/chrome-devtools-mcp
- Codex Skills：https://developers.openai.com/codex/skills/
- OpenAI Skills：https://github.com/openai/skills
- Git LFS：https://git-lfs.com/
- Piper：https://github.com/OHF-Voice/piper1-gpl

本次只整理指南；未访问本机、未安装工具、未创建 AGENTS.md/Skills/脚本，未运行项目测试。软件兼容性、包 ID、语音许可和具体命令需在安装/实施时复核。Windows 10、Node 22、独立 game-next/、最小依赖和 CLI 优先是基于前序项目方案选定的建议，不是用户机器现状。
