# AGENTS.md — xiaowang《苏小莓的梦幻小镇》

适用于本仓库的全部 Coding Agent（Codex、Claude Code 等）。动手前先读完本文件。

## 1. 先读什么

| 要做的事 | 读哪里 |
|---|---|
| 原版后续开发 | 先读 [docs/game 的状态表](docs/game/README.md) 和 [27 待实现事项与未验证清单](docs/game/27-待实现事项与未验证清单.md)。玩法规格见 [17 原版扩容](docs/game/17-P2原版玩法深化与内容扩容实施方案.md)，N0–N4 的实施记录见 [20](docs/game/20-N0至N4实现与验证.md)，PC 舞台见 [25 方案](docs/game/25-PC游戏舞台与沉浸式学习交互改造方案.md) 和 [26 验证](docs/game/26-PC游戏舞台与沉浸式交互实现与验证.md) |
| 原版玩法和验证基线 | [原版 README](game/README.md) 和 docs/01–04 |
| 环境、工具、Skills | docs/10、11 和第 5 节 |
| 全仓库编号索引 | [docs/README.md](docs/README.md) |

- 2026-12-03 恢复原版 game/ 的开发。保留白底卡片、鲜艳可爱的程序化 SVG、现有操作流程和全部 P0/P1 功能。按 17 号方案用实际可玩的内容扩充现有场景。
- S1 重制路线终止。game-s1/、game-next/、prototypes/ 和根目录旧 HTML 冻结保留。docs/9、12–16 为历史记录，S1 的 Q1–Q4 不再是开发关卡。历史验收状态以原记录为准。

## 2. 硬性约束

1. **只开发 game/**。沿用 Vite + TypeScript + DOM / SVG / CSS、纯规则核心、IndexedDB v2 与锁定依赖。保持现有 UI、画风与存档；不引入 S1 素材。
2. **分层**。src/core/ 不依赖 DOM、浏览器存储或网络。视图读快照、提交命令，奖励和学习记录由规则核心处理。
3. **运行时纯静态**：游戏运行不依赖 AI API、远程 CDN、后端、分析追踪。不提交外链、密钥、个人信息、模型输出缓存。
4. **复用现有规则和控件**。沿用现有随机、存档、金币、技能、弹窗和坐标逻辑。
5. **实际运行验证**：每个玩法都要真实运行，验证触摸、截图、存档、难度和奖励；只过类型检查不算完成。
6. **奖励与存档**：同一实例不重复发币、发经验或记证据，金币不为负。视图和测试不得直接改 IndexedDB 伪造完成。
7. **安全**：文本用 `textContent` 或安全节点，不 `eval`；JSON 走 schema 白名单。
8. **素材**：同源、可追溯，每个 `assetId` 有来源和许可记录；不用未许可的 IP；儿童照片不用于训练或生成。
9. **保护现场**：不 force push，不随意清理未跟踪文件，不删改 `art-src/` 和用户的工作树。

## 3. 版本

依赖策略（用户 2026-11-30 定）：

- 只装**正式 release** 版本，不用 alpha / beta / rc / canary，要装的东西和它依赖的包都算。
- 如果某一项依赖更低版本的共享组件（Node、同一个库），把相关的一组一起对齐。
- 装之前先查本机已有的版本，把「要安装的 + 版本」列给用户确认，确认后再执行。

| 项目 | 当前基线 |
|---|---|
| Node / npm | 本机 Node 24.22.2 / npm 11.19.1 |
| TypeScript / Vite / Vitest | 7.0.2 / 8.4.0 / 5.1.2 |
| Playwright / fake-indexeddb / @types/node | 1.65.1 / 6.2.8 / 24.19.4 |

版本以 `game/package-lock.json` 为准，使用项目自带的 `npx playwright test`。冻结工程的依赖版本分别见其 lockfile 和历史文档。

版本变更要有理由，并通过 `npm run test:all`。之后的依赖升级先在临时目录解析整棵依赖树，确认没有非正式版本。

## 4. 命令

在 `game/` 执行开发和验证命令。使用系统 Chrome 时设 `E2E_CHANNEL=chrome`。E2E 默认回环端口 4179，可通过 `E2E_PORT` 错开。

| 命令 | 作用 |
|---|---|
| `npm ci` | 按 lockfile 可复现安装 |
| `npm run dev` | Vite 开发服务器 http://127.0.0.1:5173/（只监听回环地址） |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest 单测（`tests/unit/`） |
| `npm run manifest` | 重新生成素材清单 |
| `npm run voice -- --only-missing` | 补全缺少的语音 |
| `npm run build` | 类型检查及构建 |
| `npm run test:e2e` | 构建后运行真实浏览器端到端测试 |
| `npm run test:all` | 单测和端到端测试 |
| `npm run test:old-engine` | 本机旧内核冒烟 |

仓库根目录：`pwsh -File scripts/check-env.ps1` 做环境体检（加 `-Json` 供解析；加 `-Strict` 把强烈推荐项也当失败）。它只读，不安装。

冻结工程历史启动入口（仅用于对照）：

仓库根目录：`start-game-next.bat`（双击或运行）是给人用的启动入口：按需装依赖 → 构建 → 启动并打开浏览器 http://127.0.0.1:4176/，服务器监听所有网卡，窗口里同时列出手机、平板可打开的地址。`-Dev` 开发模式，`-Port <端口>`，`-NoOpen`。逻辑在 `start-game-next.ps1`。它给人玩用；Agent 验证改动还是走下面的命令和 game-playtest Skill。

仓库根目录：`start-game-s1.bat`（双击或运行）打开 S1 甜品店的画面预览：起 `game-s1/` 的开发服务器并打开浏览器 http://127.0.0.1:4192/preview/，服务器只监听回环地址，不发奖励、不存档。`-NoOpen`，`-Port <端口>`。逻辑在 `start-game-s1.ps1`。端口不要用 4190（在浏览器的「不安全端口」名单上）。它给人看画面用；Agent 验证改动还是走命令。

## 5. Skills

| Skill | 什么时候用 |
|---|---|
| `game-playtest` | 每次可见功能变更之后：起服务、真实点击拖拽、截图、控制台、复测 |
| `game-asset-pipeline` | 新素材、图集、manifest、图片或语音文件 |
| `paper-doll-system` | 角色、衣饰、表情 |
| `educational-content` | 英语、数学题目、难度、家长范围 |
| `game-ui-design` | UI、布局、弹窗、可访问交互 |

- 源只维护一份：`.agents/skills/<名称>/SKILL.md`。改完运行 `pwsh -File scripts/sync-skills.ps1` 生成 `.claude/skills/` 副本（Claude Code 读取）；加 `-Check` 只校验。不要直接改副本。
- 仓库旧 Skill 中的 Phaser、图集和调试桥说明留作历史参考。原版复用同样的检查原则，使用 game/ 现有 Playwright、SVG 和 manifest。
- 有 Skill 不等于验证过，不能跳过实际测试。

## 6. 原版试玩

- 使用 game/ 的 Playwright 测试和现有旧内核脚本驱动真实界面。验收覆盖购买、装备、合法制作、布置、触摸、刷新和旧档导入。
- 使用系统 Chrome、隔离测试 profile 和回环地址。禁止连接用户的真实存档、上传截图或写 IndexedDB 伪造完成。保存代表视口截图并实际检查。

## 7. 本机注意（Windows 10 LTSC）

- 配置了 HTTP(S)_PROXY：Node 进程访问 127.0.0.1 要绕过代理。端到端测试已在 `playwright.config.ts` 里处理；自己写访问本机服务的脚本时要设 `NO_PROXY`。
- 系统字体很旧：默认以文本呈现的 emoji 后面要补变体选择符（U+FE0F），部分新 emoji 没有字形。
- 没有 winget，工具用 Scoop 管理（用户级）。`docker`、`jq`、`tesseract` 未安装，用之前先查。
- 含中文的 `.ps1` 要存成带 BOM 的 UTF-8，否则 Windows PowerShell 5.1 会解析错。`.bat` 保持纯 ASCII、CRLF 换行（`goto` 标签在 LF 换行下会出错）。用脚本改写带 BOM 的文件时用 `[IO.File]::ReadAllText($f, [Text.Encoding]::UTF8)` 读（它会剥掉 BOM），写回时只加一个 BOM：写成两个 BOM 时整段说明会被当成命令执行、`param()` 失效。改完用 `[System.Management.Automation.Language.Parser]::ParseFile` 在 5.1 和 7 各解析一次。
- `game-s1/` 用的 Vite 8 一个工程目录同时只允许一个开发服务器（command lock）：预览开着的时候 `npm run dev` 会被拒绝，关掉一个再开另一个。
- **网页地址的默认打开方式是悬空的**：`http://` 登记给了 `IE.HTTP`，但 IE 没有安装。脚本里不要用 `Start-Process <网址>` 打开网页，那不会打开 Chrome；先从 `App Paths` 或常见安装目录找到 `chrome.exe` / `msedge.exe` 再打开（`start-game-next.ps1` 里的 `Open-InBrowser`）。
- **本机防火墙对专用网络和公用网络都没有启用**：任何监听 `0.0.0.0` 的服务都会立刻对所在网络开放。不要未经用户同意绑定所有网卡；要验证局域网功能，用只绑定回环地址的办法代替。

## 8. Git

- 提交前审查 `git status`、`git diff`、测试结果、许可和密钥；只提交本任务相关的内容。
- 用户没有要求时不 commit、不 push、不合并 main、不部署、不公开。
- 仓库目前是私有。公开或对外发布前，要复核语音等素材的分发许可。

## 9. 汇报

写明：做了什么、实际结果（命令和关键输出）、哪些已验证、哪些未验证、哪些仍是占位，以及覆盖到的浏览器、渲染器和视口。
