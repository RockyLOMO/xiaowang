# AGENTS.md — xiaowang《苏小莓的梦幻小镇》

适用于本仓库的全部 Coding Agent（Codex、Claude Code 等）。动手前先读完本文件。

## 1. 先读什么

| 要做的事 | 读哪里 |
|---|---|
| **当前最高优先级**：game 原版玩法保留 + S1 美术重制（R0–R7，人工确认关卡 V1–V3） | `docs/game-s1/14-game原版玩法保留与S1美术重制实施方案.md`。**当前只做 R0 + R1-A（甜品店画面与布局小样），停在 V1 等用户确认**；做到哪一步、验证过什么见 `docs/game-s1/15-game-S1重制实现与验证.md` |
| 体验优先探索留下的成果：E0 基线、E1 的 S1 / S2 美术小样；原定的 A / B / C 三个独立玩法原型 | `docs/prototypes/13-体验优先与玩法原型探索实施计划.md`、`prototypes/README.md`、`prototypes/review/`。**A / B / C 原型和 S2 风格 2026-12-02 起暂停**（全部保留，不删除）；`prototypes/` 只读（历史冻结参考），S1 的生成工具和素材已经迁入 `game-s1/art-src/s1/`（docs/14 第 6.4 节） |
| 新工程 `game-next/`（**2026-12-02 起冻结**：不恢复它的扩容路线，只作技术实验存档） | `docs/game-next/9-Phaser技术架构与完整玩法实施方案.md`（技术章节 2、11–16 优先）；基线决定（版本、目录、设备、分层）见 `docs/adr/ADR-001-新工程基线.md` |
| 新工程做到了哪一步、验证过什么、还欠什么 | `docs/game-next/12-game-next实现与验证.md` |
| 环境、工具、Skills 的背景 | `docs/env/10-Agent开发环境与Skills准备指南.md`；本机实测见 `docs/env/11-开发环境版本清单与实测记录.md` |
| 某一类任务的具体流程 | `.agents/skills/` 下对应的 Skill（见第 5 节） |
| 新工程现在有什么、怎么跑 | `game-next/README.md` |
| 所有文档在哪 | `docs/README.md`（`docs/` 按工程分类：`game/`、`game-s1/`、`game-next/`、`prototypes/`、`env/`、`adr/`）。正文里的「docs/14」「docs/9 §2.2」是按编号称呼文档，编号全仓库唯一，照 `docs/README.md` 的表去找 |
| S1 美术重制（在 `game-s1/` 里做）和原版 `game/` | 重制主规格 `docs/game-s1/14-game原版玩法保留与S1美术重制实施方案.md`（第 5 节 B01–B18 是硬门槛）；做到哪一步、验证过什么 `docs/game-s1/15-game-S1重制实现与验证.md`；原版行为基线 `docs/game/03-P1玩法扩容与界面美化升级方案.md`、`04-P1实现与验证.md`；命令在 `game-s1/` 里执行（`npm run s1:preview`、`npm run s1:capture`、`npm run test:all` 等），见 `game-s1/README.md`；原版自己的命令在 `game/` 里执行，见 `game/README.md` |

- **`game/` 是原版，暂时保持原样不动**（用户 2026-12-02 决定）：Vite + TypeScript + 原生 DOM / SVG / CSS，运行时零第三方依赖。它是基线和对照，在用户说可以动之前不做任何改动（不修小缺陷、不改配置、不升级依赖）。迄今只动过一处：`game/README.md` 里指向文档的四个链接（2026-12-02 用户要求把 `docs/old-game/` 并进 `docs/game/` 时改的），代码、内容、配置都没有动。**S1 重制在 `game-s1/` 里做**：它是 `game/`（main @ 406c019）的完整副本加上 S1 的东西，同样不重做游戏、不换引擎、不删减玩法，只在原框架上换画面和呈现（docs/14）。这调整了 docs/14 第 4.2 节「在同一个 `game/` 里改、不复制整个 game/」的工作方式，以用户的决定为准（docs/14 的文首和相应章节已经加了 2026-12-02 的更新说明）；其它要求不变。`game-next/` 是已冻结的技术实验（Phaser 3.90 + TypeScript + Vite）。`prototypes/` 是 E0 / E1 的实验记录，也是 S1 美术的来源。
- **2026-12-02 起按 docs/14 执行**：暂停 `game-next`、`prototypes/` 里的 A / B / C 三个独立玩法原型和 S2 风格（全部保留，不删除）；新职业、新地图、新题库这类玩法扩展继续暂停。`game-s1/` 只做 docs/14 范围内的 S1 重制：不改规则、价格、食谱、任务、语音、存档，不换框架，不升级工具链；要动 `game-s1/src/core/`、`src/storage/` 或内容 JSON 之前，先确认它确实是 docs/14 允许的改动。重制的提交直接在 `main` 上（用户 2026-12-02 决定；原来分支 `feat/game-s1-remaster-r1` 上的三个提交已经快进并入 `main`）；已按用户的要求推送到 `origin/main`（2026-12-02）；之后的推送仍然要用户说了才做。「提交进 main」只说 Git，不等于合入正式产品：`game/` 照旧不动。**当前阶段 R0 + R1-A，停在 V1**：V1 未确认不做 R1-B 及之后的工作；V3 未确认不开始 R2 和其他场景，也不把 `game-s1/` 合回 `game/`。每一关（V1–V3）都要用户确认才算过，Agent 不自己打勾。
- `docs/game/` 是原版 `game/` 的四份文档：`01` 项目计划方案、`02` P0 实现与验证、`03` P1 玩法扩容方案、`04` P1 实现与验证。`starlight_princess_dreamhouse.html` 是更早的原型。旧测试通过不代表新版本通过。（原来的 `docs/old-game/` 就是这四份，已经并进 `docs/game/` 并删除。）

## 2. 硬性约束

1. **`game/` 暂时不动；`game-s1/` 不换框架、不重做游戏**：原版 `game/` 在用户说可以动之前不做任何改动。S1 重制在 `game-s1/` 里做：保持 Vite + TypeScript + DOM / SVG / CSS 和运行时零第三方依赖，不引入 Phaser、React 等，不升级现有工具链。重制只换画面、布局和呈现，不重新实现规则（docs/14 第 5 节 B01–B18；第 14 节：零 schema 变更、零物品 / 食谱 ID 迁移、零经济数值改动）。不改根目录的旧原型 HTML。
2. **分层**：`domain/` 不 import Phaser、DOM、IndexedDB 或网络；视图只读快照、提交命令，不得直接发金币或改学习记录。单测不 import Phaser。
3. **运行时纯静态**：游戏运行不依赖 AI API、远程 CDN、后端、分析追踪。不提交外链、密钥、个人信息、模型输出缓存。
4. **不重复造轮子**：整页只有一个 `Phaser.Game`；不在各场景里各写一套随机、存档、金币、技能、弹窗、坐标换算。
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

| 项 | 版本 | 说明 |
|---|---|---|
| Node | 24.22.2 | `game-next/.node-version`。docs/10 建议 22 LTS，用户确认沿用本机 24（同为 LTS） |
| Phaser | 3.90.0 | docs/9 §2.2 固定，不用 4.x |
| TypeScript | 5.9.3 | Phaser 3.90 声明的是 `^5.3.3`；官方 Vite 模板同在 5.x |
| Vite / Vitest | 6.4.6 / 4.1.12 | Phaser 官方 Vite 模板的版本线 |
| @playwright/test | 1.65.1 | 自带 `playwright-core` 和 Playwright CLI；用系统 Chrome |
| idb | 8.0.4 | Phaser 之外唯一的运行时依赖：IndexedDB 存档（`src/storage/idb.ts`） |
| @types/node | 24.19.4 | 对应 Node 24 |
| Pillow | 13.0.0 | `game-next/tools`（uv，Python 3.12.10） |

**不要安装 `@playwright/cli`**：它从 0.0.60 到 0.1.25 每个版本都依赖 alpha 版 Playwright。用项目依赖自带的 `npx playwright cli`。

版本变更要有理由，并通过 `npm run test:all`。之后的依赖升级先在临时目录解析整棵依赖树，确认没有非正式版本。

`game/` 和 `game-s1/`（S1 重制所在，两份 lockfile 相同）用的是它们自己锁定的版本，和上面这张 `game-next/` 的表不一样：TypeScript 7.0.2、Vite 8.4.0、Vitest 5.1.2、@playwright/test 1.65.1、@types/node 24.19.4、fake-indexeddb 6.2.8（`game/package-lock.json`、`game-s1/package-lock.json`），Node 同为 24.22.2。三个工程**各自保持实际锁定的版本**：不要把 `game-next/` 的版本覆盖过去，也不要趁重制升级（docs/14 第 4.1 节）。

## 4. 命令

除特别说明外，都在 `game-next/` 里执行。`game/` 的命令（`npm run dev`、`npm run build`、`npm run test:all` 等）在 `game/` 里执行，见 `game/README.md`；S1 重制的命令在 `game-s1/` 里执行（除了同样的那些，还有 `npm run s1:preview`、`s1:build`、`s1:capture`、`s1:coverage`），见 `game-s1/README.md`。`game/` 和 `game-s1/` 的端到端测试默认都用 4179 端口，同时跑要用 `E2E_PORT` 错开。

| 命令 | 作用 |
|---|---|
| `npm ci` | 按 lockfile 可复现安装 |
| `npm run dev` | Vite 开发服务器 http://127.0.0.1:5173/（只监听回环地址） |
| `npx playwright cli <子命令>` | Playwright CLI，试玩用（见 game-playtest Skill） |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest 单测（`tests/unit/`） |
| `npm run content:check` | 只跑内容校验的单测：`public/content` 的结构和交叉引用 |
| `npm run assets:build` | 素材流水线（`scripts/assets-build.mjs`）。内容和素材变化后运行 |
| `npm run assets:check` | 核对素材清单：文件、哈希、许可、帧的范围，内容和代码用到的素材都在 |
| `npm run build` | 类型检查加正式构建，输出 `dist/`，不含调试入口 |
| `npm run test:e2e` | 素材核对 → 正式构建 → 核对无调试入口 → 测试构建 `dist-e2e/` → 系统 Chrome 跑 `tests/e2e/` |
| `npm run test:all` | 单测加上面全部 |
| `cd tools; uv sync --locked` | 重建素材工具的 Python 环境 |

仓库根目录：`pwsh -File scripts/check-env.ps1` 做环境体检（加 `-Json` 供解析；加 `-Strict` 把强烈推荐项也当失败）。它只读，不安装。

仓库根目录：`start-game-next.bat`（双击或运行）是给人用的启动入口：按需装依赖 → 构建 → 启动并打开浏览器 http://127.0.0.1:4176/，服务器监听所有网卡，窗口里同时列出手机、平板可打开的地址。`-Dev` 开发模式，`-Port <端口>`，`-NoOpen`。逻辑在 `start-game-next.ps1`。它给人玩用；Agent 验证改动还是走下面的命令和 game-playtest Skill。

仓库根目录：`start-game-s1.bat`（双击或运行）打开 S1 甜品店的画面预览：起 `game-s1/` 的开发服务器并打开浏览器 http://127.0.0.1:4192/preview/，服务器只监听回环地址，不发奖励、不存档。`-NoOpen`，`-Port <端口>`。逻辑在 `start-game-s1.ps1`。端口不要用 4190（在浏览器的「不安全端口」名单上）。它给人看画面用；Agent 验证改动还是走命令。

## 5. Skills

| Skill | 什么时候用 |
|---|---|
| `game-playtest` | 每次可见功能变更之后：起服务、真实点击拖拽、截图、控制台、复测 |
| `phaser-game-dev` | 新场景、交互、动画、坐标、横竖屏 |
| `game-asset-pipeline` | 新素材、图集、manifest、图片或语音文件 |
| `paper-doll-system` | 角色、衣饰、表情 |
| `educational-content` | 英语、数学题目、难度、家长范围 |
| `game-ui-design` | UI、布局、弹窗、可访问交互 |

- 源只维护一份：`.agents/skills/<名称>/SKILL.md`。改完运行 `pwsh -File scripts/sync-skills.ps1` 生成 `.claude/skills/` 副本（Claude Code 读取）；加 `-Check` 只校验。不要直接改副本。
- Skill 里标了「尚未实现」的东西，说明对应代码还没写；先看 `game-next/README.md` 的现状。
- 有 Skill 不等于验证过，不能跳过实际测试。

## 6. 试玩与调试桥

- 只读快照 `window.__xiaowangDebug`（Phaser 版本、渲染器、激活场景、逻辑尺寸、世界区域、资源计数、可点东西的位置、最近一次按下的游戏坐标、当前委托的答案）。只在 `npm run dev` 和测试构建里存在，正式构建里被剔除，`game-next/scripts/check-dist.mjs` 负责核对。禁止往里加任何写入接口。
- 测试构建和开发服务器还认两个地址栏参数：`?seed=<字符串>` 固定随机种子；`?xwTimeScale=<倍数>` 让休息提醒的时钟走快。它们的读取代码同样不进正式构建。新增这类调试入口时，把名字登记进 `check-dist.mjs` 的标记列表。
- Playwright CLI 在 `game-next/` 里运行。它的工作区是「向上找到的第一个含 `.playwright/` 的目录」，从别处运行会落进全机器共用的会话桶。不要经 `npm run` 转发它的参数，npm 会吃掉 `--raw`、`--filename`。
- 浏览器固定为系统 Chrome、隔离的内存 profile、只允许访问 127.0.0.1 和 localhost。不 attach 用户的真实浏览器，不上传截图。结束时 `close`。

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
