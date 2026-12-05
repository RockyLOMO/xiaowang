# AGENTS.md — xiaowang《苏小莓的梦幻小镇》

适用于本仓库的全部 Coding Agent（Codex、Claude Code 等）。动手前先读完本文件。

## 1. 先读什么

| 要做的事 | 读哪里 |
|---|---|
| 原版后续开发 | 先读 [docs/game 的状态表](docs/game/README.md) 和 [27 待实现事项与未验证清单](docs/game/27-待实现事项与未验证清单.md)。玩法规格见 [17 原版扩容](docs/game/17-P2原版玩法深化与内容扩容实施方案.md)，N0–N4 的实施记录见 [20](docs/game/20-N0至N4实现与验证.md)，PC 舞台见 [25 方案](docs/game/25-PC游戏舞台与沉浸式学习交互改造方案.md) 和 [26 验证](docs/game/26-PC游戏舞台与沉浸式交互实现与验证.md) |
| 原版玩法和验证基线 | [原版 README](game/README.md) 和 docs/01–04 |
| 环境、工具、Skills | 第 3–5 节；公共工具链（根目录 `package.json`、`tools/playwright/`）见 [docs/env/26](docs/env/26-全仓库公共工具链与Agent-Skills统一实施方案.md)，本机实测记录见 docs/env/10、11 |
| 全仓库编号索引 | [docs/README.md](docs/README.md) |

- 2026-12-03 恢复原版 game/ 的开发。保留白底卡片、鲜艳可爱的程序化 SVG、现有操作流程和全部 P0/P1 功能。按 17 号方案用实际可玩的内容扩充现有场景。
- S1 重制路线终止。game-s1/、game-next/、prototypes/ 和根目录旧 HTML 冻结保留。docs/9、12–16 为历史记录，S1 的 Q1–Q4 不再是开发关卡。历史验收状态以原记录为准。

## 2. 硬性约束

1. **开发范围**。原版 `game/` 是主线；`server/`（账号、会话、权威存档，见 [28 号方案](docs/game/28-离线优先与账号存档服务端技术实施方案.md) 的 P1）和 `shared/`（只有两边真正共用的线上类型与纯校验）可以改。`game-s1/`、`game-next/`、`prototypes/` 和根目录旧 HTML 冻结保留。沿用 Vite + TypeScript + DOM / SVG / CSS、纯规则核心、IndexedDB 与锁定依赖。保持现有 UI、画风与存档；不引入 S1 素材。
2. **分层**。src/core/ 不依赖 DOM、浏览器存储或网络。视图读快照、提交命令，奖励和学习记录由规则核心处理。
3. **运行时不依赖多余服务**：游戏规则、玩法和素材全部在浏览器本地运行，不依赖 AI API、远程 CDN、在线 TTS、分析追踪。联网只用于账号登录和存档读写（同源 `/api/v1`）；没有账号服务器时不能进入正式游玩。不提交外链、密钥、个人信息、模型输出缓存。
4. **复用现有规则和控件**。沿用现有随机、存档、金币、技能、弹窗和坐标逻辑。
5. **实际运行验证**：每个玩法都要真实运行，验证触摸、截图、存档、难度和奖励；只过类型检查不算完成。
6. **奖励与存档**：同一实例不重复发币、发经验或记证据，金币不为负。视图和测试不得直接改 IndexedDB 伪造完成。
7. **安全**：文本用 `textContent` 或安全节点，不 `eval`；JSON 走 schema 白名单。
8. **素材**：同源、可追溯，每个 `assetId` 有来源和许可记录；不用未许可的 IP；儿童照片不用于训练或生成。
9. **保护现场**：不 force push，不随意清理未跟踪文件，不删改 `art-src/` 和用户的工作树。
10. **服务端边界**：`server/` 只做账号、会话和存档，不运行游戏规则；不实现 28 号方案的 P2/P3（好友、大厅、WebSocket、多人游戏），不引入 Redis、消息队列、ORM、微服务。服务端默认只监听 127.0.0.1；数据目录、数据库文件、备份和密钥不入库。

## 3. 版本

依赖策略（用户 2026-11-30 定）：

- 只装**正式 release** 版本，不用 alpha / beta / rc / canary，要装的东西和它依赖的包都算。
- 如果某一项依赖更低版本的共享组件（Node、同一个库），把相关的一组一起对齐。
- 装之前先查本机已有的版本，把「要安装的 + 版本」列给用户确认，确认后再执行。

| 项目 | 当前基线 |
|---|---|
| Node / npm | 本机 Node 24.22.2 / npm 11.19.1（仓库根 `.node-version` 推荐 24.22.2） |
| 根目录公共工具 | `@playwright/test` 1.65.1（带 `playwright`、`playwright-core` 各 1.65.1），锁在仓库根 `package-lock.json` |
| TypeScript / Vite / Vitest | 7.0.2 / 8.4.0 / 5.1.2（`game/`） |
| fake-indexeddb / @types/node | 6.2.8 / 24.19.4（`game/`） |
| `server/` 运行时 | fastify 5.12.8、@fastify/cookie 11.1.5、@fastify/static 11.0.0（独立 `server/package-lock.json`，版本精确锁定）；SQLite 用 Node 内置 `node:sqlite`（稳定性等级 1.2，用户 2026-12-05 明确批准为例外，不装第三方驱动）；密码哈希用 Node 内置异步 scrypt |
| `server/` 开发依赖 | typescript 7.0.2、vitest 5.1.2、@types/node 24.19.4；vite 8.4.0（vitest 5.1.2 的必需 peer，和 `game/` 用的是同一个版本） |

Playwright 只在仓库根目录安装一份，`game/`、`game-next/`、`game-s1/`、`prototypes/` 都从根目录解析，不再各自声明。TypeScript、Vite、Vitest 等仍以各工程自己的 lockfile 为准。冻结工程的依赖版本分别见其 lockfile 和历史文档。

版本变更要有理由，并通过 `npm run test:game`（根目录）或 `game/` 里的 `npm run test:all`。之后的依赖升级先在临时目录解析整棵依赖树，确认没有非正式版本。

## 4. 命令

在 `game/` 执行开发和验证命令。端到端默认用本机 Chrome（`E2E_CHANNEL=bundled` 改用 Playwright 配套的 Chromium，`msedge` 等只能显式指定）。默认回环端口 4179，可用 `E2E_PORT` 错开。端口上已有服务时不会复用；确认那是本工程自己的服务后，设 `E2E_REUSE_SERVER=1` 才复用。

| 命令 | 作用 |
|---|---|
| `npm ci` | 按 lockfile 可复现安装（Playwright 从仓库根目录解析） |
| `npm run dev` | Vite 开发服务器 http://127.0.0.1:5173/（只监听回环地址） |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest 单测（`tests/unit/`） |
| `npm run manifest` | 重新生成素材清单 |
| `npm run voice -- --only-missing` | 补全缺少或过期的语音（默认主声音 maisie；`--tier 1` 只处理第一批；中途断了再次运行会接着做） |
| `PIPER_ONNX_PROVIDER=dml npm run voice -- cori-bright --only-missing` | Piper 用显卡推理（DirectML，不需要 CUDA），比默认的 4 个 CPU 进程快约一倍；第一次用会在 `game/.cache/piper-gpu-env/` 里建环境 |
| `npm run voice:check` | 核对语音目录、音频和清单是否一致（主声音第一批必须齐全） |
| `npm run build:public` | 公开构建：产物里去掉清单里 `public: false` 的声音包（现在三套都进） |
| `npm run build` | 类型检查及构建 |
| `npm run test:e2e` | 构建后运行真实浏览器端到端测试 |
| `npm run test:all` | 单测和端到端测试 |
| `npm run test:old-engine` | 本机旧内核冒烟（默认端口 4181） |

- **默认声音是 `maisie`，`cori-bright` 是可选的第二套**：`game/scripts/voices.mjs` 里 `cori-bright` 的调音参数固定为 `pitch: 1.15`（在 Piper `en_GB-cori-high` 基础上通过 `ffmpeg` `rubberband` 滤镜把音调调高 15%，听起来年轻一些，不是真正的童声）。生成、补全或重制这套声音时必须保留这道处理，不得跳过直接输出原声；改这个参数会改变生成参数签名，整套音频要重做。
- **加了会朗读的英文就要补音频**：运行时代码里写死或拼出来的英文句子，先在 `game/src/core/voice-catalog.mjs` 里登记（`tests/unit/voiceCatalog.test.ts` 会拿源码逐条核对），再跑 `npm run voice -- --only-missing` 和 `npm run voice -- cori-bright --only-missing`。单测「主声音按语音目录做全」在漏了音频时会失败，部署流水线跟着失败。新句子尽量用显式 id 或确认不撞车：按文本生成的 id 一旦和已有片段重名，已有片段会被改名。

在 `server/` 执行（账号、会话、权威存档；只监听回环地址，数据在 `server/data/`，不入库）：

| 命令 | 作用 |
| --- | --- |
| `npm ci` | 按 lockfile 可复现安装 |
| `npm run dev` | 直接运行 TypeScript 源码（Node 24 类型擦除），http://127.0.0.1:4180/ ，同时提供 `/api/v1` 和 `game/dist` |
| `npm run build` / `npm start` | 编译成 JS（`dist/server/src/main.js`）/ 运行编译产物 |
| `npm run typecheck` / `npm test` | `tsc --noEmit` / Vitest（数据库、接口） |
| `npm run admin:reset-password -- <用户名> <新密码>` | 管理员在本机重置密码，并吊销这个账号的全部会话 |
| `npm run admin:backup` / `npm run admin:restore` | SQLite 在线备份 / 从备份恢复（恢复前先停服务） |

仓库根目录的公共入口（都从根目录运行）：

| 命令 | 作用 |
|---|---|
| `npm ci` | 安装根目录的公共工具（Playwright） |
| `npm run setup` | 显式初始化：先打印计划，经确认后根目录和 `game/` 各 `npm ci`；`-Plan` 只看计划，`-Project game-next` 等只对某个冻结工程 |
| `npm run doctor` | 只读环境体检；`-- -Project game-next`、`-Project all`、`-Json`、`-Strict` |
| `npm run skills:sync` / `npm run skills:check` | 同步 / 只校验 Skills 副本 |
| `npm run dev:game` / `npm run test:game` | `game/` 的开发服务器 / `test:all` |
| `npm run dev:server` / `npm run test:server` | `server/` 的开发服务器（127.0.0.1:4180）/ 单测与接口测试 |
| `npm run dev:full` / `npm run test:full` | 同时起服务端和游戏 / 服务端测试 + `game/` 的 `test:all` |
| `npm run test:game-next` / `npm run test:game-s1` | 显式运行冻结工程的 `test:all` |
| `npm run browser:check` | 根 Playwright 自检：版本、浏览器、CLI 往返、网络约束、双会话隔离、代理绕过 |
| `node tools/playwright/browser.mjs run --session <名字> <命令>` | 浏览器实测的命令入口（见 `browser-playtest` Skill） |

`scripts/check-env.ps1` 和 `scripts/setup.ps1` 也可以直接用 `pwsh -File` 运行。

冻结工程历史启动入口（仅用于对照）：

仓库根目录：`start-game-next.bat`（双击或运行）是给人用的启动入口：按需装依赖 → 构建 → 启动并打开浏览器 http://127.0.0.1:4176/，服务器监听所有网卡，窗口里同时列出手机、平板可打开的地址。`-Dev` 开发模式，`-Port <端口>`，`-NoOpen`。逻辑在 `start-game-next.ps1`。它给人玩用；Agent 验证改动还是走下面的命令和 game-playtest Skill。

仓库根目录：`start-game-s1.bat`（双击或运行）打开 S1 甜品店的画面预览：起 `game-s1/` 的开发服务器并打开浏览器 http://127.0.0.1:4192/preview/，服务器只监听回环地址，不发奖励、不存档。`-NoOpen`，`-Port <端口>`。逻辑在 `start-game-s1.ps1`。端口不要用 4190（在浏览器的「不安全端口」名单上）。它给人看画面用；Agent 验证改动还是走命令。

## 5. Skills

| Skill | 什么时候用 |
|---|---|
| `browser-playtest` | 在本机页面上做浏览器实测：打开、快照、真实点击拖拽、截图、控制台、关会话 |
| `game-playtest` | 每次可见功能变更之后：起服务、真实点击拖拽、截图、控制台、复测 |
| `game-asset-pipeline` | 新素材、清单、渲染器、图片或语音文件 |
| `paper-doll-system` | 角色、衣饰、宠物、拍照 |
| `educational-content` | 英语、数学题目、难度、家长范围 |
| `game-ui-design` | UI、布局、弹窗、可访问交互 |

- 源只维护一份：`.agents/skills/<名称>/SKILL.md`。改完运行 `npm run skills:sync`（或 `pwsh -File scripts/sync-skills.ps1`）生成 `.claude/skills/` 副本（Claude Code 读取）；`npm run skills:check` 只校验。不要直接改副本。
- `phaser-game-dev` 已撤销：它的正文和旧的纸娃娃说明都在 `paper-doll-system/references/history-game-next-phaser.md`，只在明确要动 `game-next/` 时读。
- 有 Skill 不等于验证过，不能跳过实际测试。

## 6. 验证规则

1. **可见改动必须实际运行页面**。优先用仓库根目录的 Playwright（端到端用例或 `browser-playtest`），不用宿主内置的浏览器替代验收；确有兼容故障时可以声明例外并记录。
2. **截图要真的看过**。模型可以看截图，但不得假称看过；没有图像能力的模型做 DOM、尺寸和断言验证，把截图交给有视觉能力的 Agent，视觉验收在它确认之前算未完成。
3. **长流程用固定脚本跑**，返回精简报告；不要反复读取大快照或整份失败日志。
4. **工具自己的问题（会话、服务、代理、浏览器启动）和产品缺陷分开报告**。

## 7. 原版试玩

- 使用仓库根目录的 Playwright（`game/` 的端到端用例和旧内核脚本都从根目录解析）驱动真实界面。验收覆盖购买、装备、合法制作、布置、触摸、刷新和旧档导入。
- 使用系统 Chrome、隔离测试 profile 和回环地址。禁止连接用户的真实存档、上传截图或写 IndexedDB 伪造完成。保存代表视口截图并实际检查。

## 8. 本机注意（Windows 10 LTSC）

- 配置了 HTTP(S)_PROXY：Node 进程访问 127.0.0.1 要绕过代理。端到端测试由 `tools/playwright/no-proxy.mjs` 统一把回环地址写进 `NO_PROXY`；自己写访问本机服务的脚本时要设 `NO_PROXY`。
- 系统字体很旧：默认以文本呈现的 emoji 后面要补变体选择符（U+FE0F），部分新 emoji 没有字形。
- 没有 winget，工具用 Scoop 管理（用户级）。`docker`、`jq`、`tesseract` 未安装，用之前先查。
- 含中文的 `.ps1` 要存成带 BOM 的 UTF-8，否则 Windows PowerShell 5.1 会解析错。`.bat` 保持纯 ASCII、CRLF 换行（`goto` 标签在 LF 换行下会出错）。用脚本改写带 BOM 的文件时用 `[IO.File]::ReadAllText($f, [Text.Encoding]::UTF8)` 读（它会剥掉 BOM），写回时只加一个 BOM：写成两个 BOM 时整段说明会被当成命令执行、`param()` 失效。改完用 `[System.Management.Automation.Language.Parser]::ParseFile` 在 5.1 和 7 各解析一次。
- `game-s1/` 用的 Vite 8 一个工程目录同时只允许一个开发服务器（command lock）：预览开着的时候 `npm run dev` 会被拒绝，关掉一个再开另一个。
- **网页地址的默认打开方式是悬空的**：`http://` 登记给了 `IE.HTTP`，但 IE 没有安装。脚本里不要用 `Start-Process <网址>` 打开网页，那不会打开 Chrome；先从 `App Paths` 或常见安装目录找到 `chrome.exe` / `msedge.exe` 再打开（`start-game-next.ps1` 里的 `Open-InBrowser`）。
- **本机防火墙对专用网络和公用网络都没有启用**：任何监听 `0.0.0.0` 的服务都会立刻对所在网络开放。不要未经用户同意绑定所有网卡；要验证局域网功能，用只绑定回环地址的办法代替。

## 9. Git

- 提交前审查 `git status`、`git diff`、测试结果、许可和密钥；只提交本任务相关的内容。
- 用户没有要求时不 commit、不 push、不合并 main、不部署、不公开。
- 仓库目前是私有。公开或对外发布前，要复核语音等素材的分发许可。

## 10. 汇报

写明：做了什么、实际结果（命令和关键输出）、哪些已验证、哪些未验证、哪些仍是占位，以及覆盖到的浏览器、渲染器和视口。
