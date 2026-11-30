# AGENTS.md — xiaowang《苏小莓的梦幻小镇》

适用于本仓库的全部 Coding Agent（Codex、Claude Code 等）。动手前先读完本文件。

## 1. 先读什么

| 要做的事 | 读哪里 |
|---|---|
| 新工程 `game-next/` 的任何实现 | `docs/9-Phaser技术架构与完整玩法实施方案.md`（技术章节 2、11–16 优先） |
| 环境、工具、Skills 的背景 | `docs/10-Agent开发环境与Skills准备指南.md`；本机实测见 `docs/11-开发环境版本清单与实测记录.md` |
| 某一类任务的具体流程 | `.agents/skills/` 下对应的 Skill（见第 5 节） |
| 新工程现在有什么、怎么跑 | `game-next/README.md` |

- `game-next/` 是新工程（Phaser 3.90 + TypeScript + Vite）。`game/` 是旧工程，保持可运行，只作对照和素材来源。
- `docs/7.md`、`docs/8-实现与验证.md`、`starlight_princess_dreamhouse.html` 是历史参考。旧测试通过不代表新版本通过。

## 2. 硬性约束

1. **不动旧工程**：不把 `game/` 改成新框架，不改旧原型；新架构在 `game-next/` 里做。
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
| idb | 8.0.4 | 已锁定，代码里还没有用到 |
| @types/node | 24.19.4 | 对应 Node 24 |
| Pillow | 13.0.0 | `game-next/tools`（uv，Python 3.12.10） |

**不要安装 `@playwright/cli`**：它从 0.0.60 到 0.1.25 每个版本都依赖 alpha 版 Playwright。用项目依赖自带的 `npx playwright cli`。

版本变更要有理由，并通过 `npm run test:all`。之后的依赖升级先在临时目录解析整棵依赖树，确认没有非正式版本。

## 4. 命令

除特别说明外，都在 `game-next/` 里执行。

| 命令 | 作用 |
|---|---|
| `npm ci` | 按 lockfile 可复现安装 |
| `npm run dev` | Vite 开发服务器 http://127.0.0.1:5173/（只监听回环地址） |
| `npx playwright cli <子命令>` | Playwright CLI，试玩用（见 game-playtest Skill） |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest 单测（`tests/unit/`） |
| `npm run build` | 类型检查加正式构建，输出 `dist/`，不含调试入口 |
| `npm run test:e2e` | 正式构建 → 核对无调试入口 → 测试构建 `dist-e2e/` → 系统 Chrome 跑 `tests/e2e/` |
| `npm run test:all` | 单测加上面全部 |
| `cd tools; uv sync --locked` | 重建素材工具的 Python 环境 |

仓库根目录：`pwsh -File scripts/check-env.ps1` 做环境体检（加 `-Json` 供解析；加 `-Strict` 把强烈推荐项也当失败）。它只读，不安装。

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

- 只读快照 `window.__xiaowangDebug`（Phaser 版本、渲染器、激活场景、逻辑尺寸、最近一次按下的游戏坐标）。只在 `npm run dev` 和测试构建里存在，正式构建里被剔除，`game-next/scripts/check-dist.mjs` 负责核对。禁止往里加任何写入接口。
- Playwright CLI 在 `game-next/` 里运行。它的工作区是「向上找到的第一个含 `.playwright/` 的目录」，从别处运行会落进全机器共用的会话桶。不要经 `npm run` 转发它的参数，npm 会吃掉 `--raw`、`--filename`。
- 浏览器固定为系统 Chrome、隔离的内存 profile、只允许访问 127.0.0.1 和 localhost。不 attach 用户的真实浏览器，不上传截图。结束时 `close`。

## 7. 本机注意（Windows 10 LTSC）

- 配置了 HTTP(S)_PROXY：Node 进程访问 127.0.0.1 要绕过代理。端到端测试已在 `playwright.config.ts` 里处理；自己写访问本机服务的脚本时要设 `NO_PROXY`。
- 系统字体很旧：默认以文本呈现的 emoji 后面要补变体选择符（U+FE0F），部分新 emoji 没有字形。
- 没有 winget，工具用 Scoop 管理（用户级）。`docker`、`jq`、`tesseract` 未安装，用之前先查。
- 含中文的 `.ps1` 要存成带 BOM 的 UTF-8，否则 Windows PowerShell 5.1 会解析错。

## 8. Git

- 提交前审查 `git status`、`git diff`、测试结果、许可和密钥；只提交本任务相关的内容。
- 用户没有要求时不 commit、不 push、不合并 main、不部署、不公开。
- 仓库目前是私有。公开或对外发布前，要复核语音等素材的分发许可。

## 9. 汇报

写明：做了什么、实际结果（命令和关键输出）、哪些已验证、哪些未验证、哪些仍是占位，以及覆盖到的浏览器、渲染器和视口。
