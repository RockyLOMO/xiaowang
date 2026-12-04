# 26 - 全仓库公共工具链与 Agent Skills 统一实施方案

日期：2026-12-04  
核查基线：main 458ff1a351c2c1120a26b3a38c4861ac842c1230  
状态：已实施（2026-12-04）。四个工程都迁到根目录的同一份 Playwright；只有 `game/` 跑了完整回归，其余三个冻结工程只迁移并做了类型检查（用户决定）。实测结果和与方案的出入见第 12 节。  
范围：仓库根目录、game/、game-next/、game-s1/、prototypes/ 中实际存在的公共开发工具入口。原版 game/ 为唯一开发主线；其余工程继续冻结。与 docs/game/25 语音及启动预加载方案互不替代。

## 1. 目标和原则

1. 所有 Coding Agent 使用同一套项目级工具链、浏览器操作命令、Skills 源和验证规则；不因 Codex、Claude Code、Antigravity 或国产模型切换而改变。
2. Playwright 只在仓库根目录声明、锁定和安装一份；统一 CLI、Test、浏览器选择及公共配置。不安装额外 MCP、独立 @playwright/cli 或全局 npm 包，不自动升级。
3. 公共开发依赖上移，游戏运行时、构建器、类型检查和业务代码仍独立；不追求所有依赖只有一个版本。
4. 根目录为唯一日常入口，默认只操作 game/。历史工程仅在明确指定时安装、启动或验证，不恢复玩法开发、不换引擎、不改美术、存档、业务逻辑。
5. 不引入 npm Workspaces、pnpm、Nx、Turbo 等额外管理层；沿用 npm ci、现有 PowerShell 和 Node。
6. 保持纯静态发布，根工具链只参与开发和验证，不进入游戏 dist，不新增运行时网络/API/后端依赖。
7. 遵守 AGENTS.md：安装前先检查本机并列出版本、征得确认；只用正式 release（含传递依赖），保护用户工作树，不 force push，不自行提交、部署或公开。

## 2. 已核实的现状与问题

| 对象 | 当前状态 | 本期处理 |
| --- | --- | --- |
| 根 package.json | 不存在 | 建立公共开发工具清单与 lockfile |
| game / game-s1 | @playwright/test 声明 ^1.65.1，锁文件均为 1.65.1，TypeScript 7 / Vite 8 / Vitest 5 | 移除重复 Playwright 声明；保留独立构建依赖 |
| game-next | @playwright/test 声明 1.65.1，TS 5.9.3 / Vite 6.4.6 / Vitest 4.1.12 / Phaser 3.90.0 | 保持历史框架版本，仅迁移公共工具 |
| Playwright CLI | docs/env/11 记录 1.65.1 自带 CLI 已实测；game-next/.playwright/cli.config.json 有 Chrome/回环限制，game 和 game-s1 无该文件 | 配置提升到根目录，验证实际发现规则 |
| Playwright Test | 三份相似配置；注释称默认 Chrome，实际未设 E2E_CHANNEL 时使用默认 Chromium 路径 | 统一默认值和公共选项 |
| 测试服务 | game 与 game-s1 默认端口均 4179；game-next 4180，构建目录、URL 和超时不同 | 项目独立端口、cwd、构建目录；不误连服务 |
| Skills | 根 .agents/skills 是唯一源，.claude/skills 为脚本副本；game-playtest 仍以旧 Phaser/game-next 为主 | 保留源/副本机制，重写当前适用规则 |
| 环境体检 | scripts/check-env.ps1 根脚本仍写死 game-next 和 Phaser | 默认检测 game，显式选择历史工程 |
| 旧内核 | game/tests/manual/old-engine-first-loop.mjs 使用 Playwright 低层接口和 DOM click 特例 | 保留兼容烟测，不当作现代真实点击验收 |

资料依据：AGENTS.md、CLAUDE.md、各工程 package.json / Playwright 配置、game 与 game-s1 lockfile、docs/env/11、.agents/skills/game-playtest/SKILL.md、scripts/check-env.ps1、scripts/sync-skills.ps1。实施前必须再次核查最新 HEAD、全部 lockfile、隐藏配置、CI、启动脚本、素材脚本与 prototypes 内的引用；本轮远程检索未覆盖全部文件，不能假设没有其他 Playwright 使用者。

## 3. 目标目录

```text
xiaowang/
  package.json                 # 公共 devDependencies / 调度命令
  package-lock.json            # 公共工具唯一版本锁
  .node-version                # 公共 Node 基线
  AGENTS.md                    # 所有宿主共用的规则
  CLAUDE.md                    # 指向 AGENTS.md
  .agents/skills/               # Skill 唯一源
    browser-playtest/SKILL.md   # 通用浏览器验证
    game-playtest/SKILL.md      # 游戏专项验证
    game-ui-design/
    game-asset-pipeline/
    paper-doll-system/
    educational-content/
  .claude/skills/               # 自动同步副本
  .playwright/cli.config.json   # CLI 公共浏览器和网络配置
  tools/
    playwright/
      shared-config.ts          # Test 公共配置工厂
      viewports.ts              # 公共设备/视口配置
      projects.mjs              # 项目名称、目录、端口、URL、构建元数据
      browser.mjs               # CLI 调度及会话安全（必要的薄层）
  scripts/
    setup.ps1                  # 显式初始化
    check-env.ps1               # 只读体检
    sync-skills.ps1             # 唯一源 → 宿主副本
  game/
    package.json / package-lock.json
    playwright.config.ts       # 只声明项目差异
    src/ tests/ scripts/
  game-next/                    # 冻结，允许工具链最小迁移
  game-s1/                      # 同上
  prototypes/                   # 冻结，按实际引用处理
  docs/env/
```

文件名允许按既有代码惯例微调；不为统一而重写框架、创建空目录或重复配置。公共工具按真实复用需要抽取；仅单个工程使用的语音、素材生成、游戏调试桥仍留在所属工程。

## 4. 依赖和安装边界

### 4.1 Playwright

根 package.json 建议最小基线：

```json
{
  "name": "xiaowang",
  "private": true,
  "type": "module",
  "devDependencies": {
    "@playwright/test": "1.65.1"
  }
}
```

- 根锁定 @playwright/test、playwright、playwright-core 全部 1.65.1。若公共/子工程代码直接 import playwright 或 playwright-core，先审计，优先改用已经支持的 @playwright/test 导出；必须直接使用的公共 API 可以在根显式声明对应包的同版本，不依赖偶然的传递依赖布局。
- 三个子项目完成验证后移除直接重复的 Playwright 声明及 lockfile 中不再需要的条目；保留其他合法传递依赖和各自 lockfile。若发现其他包实际要求不同版本，不强行 override；先说明冲突、解决并验证，再宣称单版本。
- Node 模块解析可以向上找到根 node_modules，但不能仅据此保证 npm scripts、TypeScript、Vite、CLI 配置和资产脚本都正确。验证从根和子目录的实际模块解析、版本、真实路径以及 Test runner 与 test 模块身份一致；旧 node_modules 可能遮蔽根版本，先检测，确认后仅用目标工程的 npm ci 刷新其生成依赖。
- 根 CLI 通过固定的本地二进制或 npm exec --offline --no -- playwright（先验证本机 npm 参数语义）启动；禁止缺依赖时 npx 静默下载安装其他版本。Windows 使用兼容的 .cmd 或 Node 调度入口，参数数组原样传递。
- 官方 CLI 的 1.65.1 子命令以已安装版本的 help 实测为准；不另装 @playwright/cli、MCP、Puppeteer、Selenium 作为验收依赖。docs/env/11 记载独立 CLI 旧版本依赖 alpha，避免重引入。
- 浏览器安装缓存与 npm 依赖是两回事；本机复用已有系统 Chrome；CI 或没有 Chrome 时显式使用配套 Chromium，安装仅在需要且确认后执行。不得无提示切换浏览器。

### 4.2 其他依赖

| 类别 | 策略 |
| --- | --- |
| Node / npm | 根统一推荐基线，当前文档记录 Node 24.22.2 / npm 11.19.1；先核实本机与三工程 engines |
| TypeScript、Vite、Vitest、@types/node | 本期保留各工程直接声明和 lockfile，不因版本接近就提升 |
| Phaser、idb、fake-indexeddb、游戏框架及运行时依赖 | 各自管理 |
| Python、uv、ffmpeg、ImageMagick、Git、Chrome 等本机工具 | 根统一体检和版本文档，不重复安装；按实际功能判断必选/可选 |
| Piper 模型、语音模型、图片工具缓存 | 仅需要时使用；允许复用安全的开发缓存，不进入 dist，不重生成历史素材 |

不合并 lockfile、不升级其他依赖；对迁移后的 lockfile 做逐项 diff，发现无关版本漂移先恢复。新依赖进入公共层的准入条件：至少两个工程或多个 Agent 入口确实复用、版本兼容、仅开发用途、根可锁定且有验收。

### 4.3 安装和独立发布

默认全新检出时根 npm ci + game npm ci（两步由 setup 调度）；历史项目只在显式指定时 npm ci。保留原子项目 build/dev 命令，更新所有实际使用的 CI/部署构建入口。若静态托管只上传已构建 dist 不受影响；若平台从 game/ 单独 npm ci 后构建且无法看到父目录，应调整构建上下文为仓库根，或明确记录其独立构建约束并验证，不以隐式依赖破坏已有发布。不能证明旧工程可独立恢复时，不删除其原有依赖声明，列为迁移阻塞，不虚报全仓库完成。

## 5. Playwright 配置与会话

### 5.1 Test 公共配置

由 tools/playwright/shared-config.ts 提供工厂；公共项统一：Chrome/Chromium channel、headless、zh-CN、Asia/Shanghai、代理绕过、action/expect 默认超时、workers=1 默认、失败截图、trace、输出规范。正常本地默认 channel=chrome；CI 显式 E2E_CHANNEL=bundled（实际安装配套 Chromium）。其他 channel 如 msedge 只能显式选择。修复 NO_PROXY/no_proxy 对 localhost 与 127.0.0.1 的完整合并，保持原有代理配置。

各工程的薄配置继续声明 testDir、webServer.cwd、command、baseURL、健康检查 URL、timeout、输出路径等；路径基于工程绝对目录，不依赖启动时 cwd。公共默认值允许项目有理由覆盖，不用一份大配置串联所有测试。

| 工程 | E2E 默认端口（拟定） | 静态构建/部署 | 特殊事项 |
| --- | --- | --- | --- |
| game | 4179 | dist / /xiaowang/ | 原 120s timeout |
| game-next | 4180 | dist-e2e / /sub/ | 正式构建及无调试入口检查仍保留，原 60s |
| game-s1 | 4182 | dist / /xiaowang/ | 避免与 game 冲突，旧预览 4192 保留 |
| 旧内核烟测 | 原 game 4181 | 原构建方式 | 其他项目若需要则再分配端口 |
| prototypes | 按实际登记 | 保留原方式 | 不虚构或强建 E2E |

以上端口为建议；实施先检查占用及历史脚本，允许显式环境变量覆盖。默认只监听 127.0.0.1。禁止静默连接占用端口的其他服务；可验证目标身份后明确复用，或在专用测试端口启动，默认测试不复用未知进程。停止仅由任务启动的进程，不杀其他 Agent 或用户的服务。

### 5.2 CLI 与安全

- 将现有 game-next/.playwright/cli.config.json 的有效配置提升到根 .playwright/cli.config.json；先验证 CLI 从根和子目录发现同一配置，再去掉遮蔽根配置的历史副本。
- 默认系统 Chrome；临时隔离 profile、只操作测试站点，不 attach 用户已登录 Chrome、不读取真实游戏存档。允许回环 127.0.0.1 / localhost；保留原 allowedOrigins，核验它在 CLI 1.65.1 的实际语义，包括跨域导航、重定向及网络请求，不能把 CLI 配置误当成 Test runner 的通用网络隔离。
- Test / Node API 的网络限制由独立配置/fixture/启动策略落实；页面外链、WebSocket 等实际路径按需核查。禁止通过外部 URL 上传截图或日志，不开启公网调试端口。
- 根目录统一 CLI 入口不代表共用同一个 session：会话名按 project + task/run ID 隔离（具体 flag 以本地 help 为准）；若版本无法实现命名隔离，使用独立工作区/序列化锁，不允许共享默认会话并发操作。会话名、端口、URL、产物目录在任务报告中记录。
- CLI 关闭只针对本任务；异常中断有可重复清理命令；不同项目/Agent 并行时不串浏览器、存档、截图和服务。
- 支持 snapshot/locator、click、输入、坐标拖拽、resize、screenshot、console、run-code；DOM 优先语义定位，SVG/Canvas 必要时量取实际 bounding rect 再换算，不能用直接改存档、调用业务内部方法代替操作。
- 旧浏览器兼容烟测的 DOM click 特例继续保留并标注；现代用户交互验收不能因此降级。
- 长脚本放系统临时目录或忽略的 .ai/ 下，不能提交临时模型输出；确认 PowerShell 参数传递，尤其 --raw、--filename。不要盲目经 npm run 转发。

## 6. 根命令与环境体检

拟定根入口（以最终实现为准）：

| 命令 | 职责 |
| --- | --- |
| npm run setup | 调用 setup.ps1：检测、安装方案、经用户确认后安装根 + game |
| npm run doctor | 默认当前 game，只读输出 |
| npm run doctor -- --project game-next | 显式检测历史工程（包装器映射参数） |
| npm run skills:sync / skills:check | 同步或只读校验 |
| npm run dev:game | 运行 game 原有 dev |
| npm run test:game | 运行 game 原有 test:all |
| npm run test:game-next / test:game-s1 | 显式运行对应历史项目的 test:all |
| npm run browser:check | 验证根 Playwright 版本、CLI、浏览器、会话及本地截图 |
| npm run browser:... | 如需要，仅封装启动/关闭/诊断；具体交互仍用本地 CLI |

所有命令可从仓库根运行，按项目 cwd 调度；禁止递归安装所有目录或默认执行历史工程测试。项目标识用白名单，不接受任意路径拼接；无目标时使用 game，未知目标立即失败。

check-env.ps1 去掉写死的 game-next/Phaser 依赖和误导性的 Chrome 默认判断；保留 -Json / -Strict、原退出语义，增加 -Project game|game-next|game-s1|all（all 仅检测不安装）。输出实际 Node/npm、根工具版本、所选项目依赖、Chrome/Chromium 可用性、代理、本地 CLI help/解析、Skill 一致性及缺项建议。冻结工程未安装不能让默认 game 环境失败。区分强制、推荐和可选工具；不联网、不自动安装、不启动游戏。

setup.ps1 先给出只读计划（版本、目录、已有工具、需安装项），取得明确批准才执行；npm ci 优先，失败退出，不回退到 npm install latest。脚本保证幂等、非交互 CI 可通过明确参数执行，默认不改 PATH/系统设置/全局 npm；Windows PowerShell 5.1 与 7 的 BOM、参数引用及解析规则按 AGENTS.md 验证。保留现有给人启动的 .bat/.ps1，调整仅为必要的依赖查找，仍尊重回环/局域网显式授权。

## 7. Skills 和 Agent 规范

唯一正文源仍为 .agents/skills/；.claude/skills/ 为生成副本。保留 scripts/sync-skills.ps1 的哈希同步机制，补齐已撤销/更名 Skill 的受管清单和检查（只清理本仓库明确拥有的旧副本，不触碰用户自定义目录）。CI/验收执行 -Check。AGENTS.md 为全仓库规则，CLAUDE.md 与其他宿主薄入口只引用同一源。其他宿主的实际发现路径需验证，不假设都会自动识别 .agents；不能自动发现时由 AGENTS.md/宿主入口显式指引，不复制维护正文。

| Skill | 统一职责 |
| --- | --- |
| browser-playtest（新增或合并现有通用内容） | 浏览器启动、CLI 命令、快照、真实点击/拖拽、日志、截图查看、失败诊断、会话/进程清理 |
| game-playtest | 先读 browser-playtest，再做角色创建、家具、玩法、存档、奖励、双语语音、触摸验证 |
| game-ui-design | 当前 game DOM/SVG/CSS 与响应式/双语设计；不默认引用 Phaser |
| game-asset-pipeline | 素材清单、SVG/图片/音频、可追溯许可、增量构建；游戏特定脚本留在本工程 |
| paper-doll-system | 当前装扮系统；历史 Phaser 技术细节只在明确选择旧工程时加载 |
| educational-content | 英语、数学题库、难度、奖励、家长设置 |

每个 Skill 简短说明触发条件、输入目标、最小工作流、真实验收、失败出口、报告格式；详细命令放 references 按需读取，不反复塞给模型。审计全部源和副本中的 game-next、game-s1、旧端口、Phaser debug、旧命令引用；历史说明移入历史 reference 或指向既有文档，不删历史证据。禁止把冻结工程写成默认开发对象。

AGENTS.md 新增统一入口与规则：可见改动必须实际运行页面；优先仓库 Playwright，不使用宿主内置浏览器替代验收（确有兼容故障可声明例外并记录）；模型可以看截图但不得假称看过；无图像能力的模型可以做 DOM/尺寸/断言验证，把截图交给有视觉能力的 Agent，视觉验收仍待完成。长流程可由固定脚本运行并返回精简报告，不让 Agent 重复读取大快照或失败全日志。

## 8. 统一分辨率和验证证据

以下为建议 CSS viewport，非物理屏幕分辨率，不替代现有 UI 设计文档的逻辑舞台尺寸；实施核对已有 PC/H5 规范后以一份公共设备表为准。

| 设备 | viewport | 交互 |
| --- | --- | --- |
| PC 标准 | 1920×1080 | 鼠标 |
| PC 小屏 | 1366×768 | 鼠标 |
| iPad 横/竖 | 1180×820 / 820×1180 | 模拟触摸 |
| 手机竖/横 | 390×844 / 844×390 | 模拟触摸 |

公共设备表同时记录 DPR、isMobile/hasTouch（按目标引擎支持选择）、方向及 UA 策略，不能只 resize 就宣称触摸通过。当前 PC 优先；H5 尚未完成的视口如实记录，不阻塞纯工具迁移，不能把已知产品问题当作本次回归修复。WebKit/真实 iPad Safari、真机触摸和音频手势属于额外兼容性验收，Chromium 模拟不等于真机；不为此次迁移自动安装额外浏览器。

验证分级：小 Bug 跑影响用例 + 相关视口；新玩法跑代表性交互与回归；公共 UI/布局改动跑已支持的全部相关视口；公共工具迁移跑当前工程完整 test:all、CLI 自检、历史项目基线对比；发布跑全部已支持目标。截图必须实际检查文字裁切、溢出、遮挡、比例、热区、双语显示等，配合 DOM 尺寸断言。

证据存至已忽略的 .ai/ 或 test-results/<project>/<run-id>/；成功输出简洁摘要，失败保留截图、trace、控制台错误、pageerror、失败请求及 HTTP 错误，避免记录个人数据。建议报告包含 commit、目标、浏览器与版本、viewport、命令、退出码、通过/失败/跳过数、截图路径、视觉检查结果、未验证项及原因。工具自身的页面操作失败与产品 Bug 分开报告。

## 9. 实施顺序（独立可回滚批次）

### T0 基线、清点和保护
- [ ] 检查 git status/diff、最新 HEAD、未跟踪文件、全部 package/lock、Playwright import、CLI/MCP 配置、Skills、CI、启动脚本、静态部署路径及素材生成器。
- [ ] 记录三工程当前 Playwright 版本、解析路径、浏览器版本、测试基线和已有失败；默认安装仅 game，历史工程需要安装时先获得批准。
- [ ] 生成目标文件清单及允许修改范围；核对最新 docs/game/25 等并行任务，不覆盖用户变更。
- [ ] 记录安装清单、版本和迁移阻塞。

### T1 根依赖和命令
- [ ] 新建根 package.json / lockfile，精确锁定正式版本；添加 Node 基线及根调度命令。
- [ ] 从根安装和验证 CLI/Test，再依次移除各工程重复声明、更新 lockfile、npm ci 并检查实际解析路径和构建。
- [ ] 先迁移 game，再处理 game-next、game-s1，prototypes 按清点结果处理。每步通过再继续；历史工程未验证不得宣称迁移完成。
- [ ] 检查依赖树无新增 prerelease、无无关版本漂移，静态构建/部署方式无回归。

### T2 统一 Playwright
- [ ] 公共配置工厂、项目注册表、视口表、根 CLI 配置；子配置只保留项目差异。
- [ ] 修复浏览器默认行为、代理、端口冲突、cwd、独立输出；验证根配置发现及旧 CLI 配置迁移。
- [ ] 用最小真实页面检查 CLI open/snapshot/click/drag/resize/screenshot/console/close、网络约束、双会话隔离。
- [ ] 验证 E2E / Node API 使用同一根版本，旧内核烟测与素材脚本入口不受破坏。

### T3 Skills、环境与文档
- [ ] 重写 Skill 默认目标与流程，新增通用 browser-playtest，保留旧技术按需说明；同步并校验宿主副本。
- [ ] 重构 check-env.ps1、setup.ps1 和根命令；测试 JSON/退出码、缺工具提示、Windows 5.1/7、幂等与不自动安装。
- [ ] 更新 AGENTS.md、CLAUDE.md（必要时）、各工程 README、docs/README 索引及 docs/env/10、11 的现行入口；历史实测记录保留并标明适用日期，不能把旧数据改写为本次实测。

### T4 回归、验收和收尾
- [ ] 根安装 + game 安装的全新环境通过；根与子目录解析同一 Playwright；验证没有子项目直接重复声明或重复实际版本（若存在真实阻塞则列出）。
- [ ] game 完整 npm run test:all、代表玩法截图及交互；浏览器自检和旧内核兼容烟测（本机具备条件时）。
- [ ] 显式安装并回归 game-next、game-s1，比较 T0 基线；保留两者业务/素材/历史存档结构，无新增失败。若环境不足，报告 blocked，不做破坏性清理。
- [ ] 验证两个会话并行不会串数据、端口或关闭彼此；验证未知端口服务拒绝复用、本地代理绕过、外网访问策略。
- [ ] 核对 CI/静态发布路径、产物不含工具或测试数据；核对 git diff、Skills 一致性、lockfile 与文档链接。
- [ ] 报告真实命令、结果、限制和变更范围，保留回滚点；只有用户另行授权时提交实现或推送。

## 10. 验收门槛及回滚

完成必须同时满足：根公共工具单一版本来源；当前工程完整回归无新增失败；CLI 实际操作和截图；会话隔离；历史工程可恢复运行且没有工具迁移引入的新失败；Skills/文档/环境检测一致；不改业务代码、非目标依赖和静态发布能力。

不以 package.json 修改、typecheck 通过、截图文件存在或 Agent 自称测试通过作为完成证据。现有历史失败允许记录并与 T0 对比，不掩盖、不擅自修复冻结业务。无法运行的验收项标明 blocked，不能当作通过。

回滚优先以独立批次 git revert/恢复本次变更的文件及对应 lockfile；不使用 reset --hard、git clean -fd、force push，不删除用户未跟踪文件、原素材、真实浏览器 profile 或存档。若某历史工程不能可靠使用根工具，保留它原来可运行的依赖和配置直到验证完成，临时例外必须写清；不把风险转嫁给产品运行时。

## 11. 明确不做

- 不合并三个游戏、不删除冻结工程、不复活 S1 或 Phaser 路线。
- 不把业务依赖全部上移、不上 monorepo 框架、不为追求最新升级 Playwright。
- 不把浏览器变成单实例共享服务、不强制所有 Agent 使用同一会话。
- 不添加 MCP 服务、系统级 npm 包、云测试服务、外部截图上传或新的运行时依赖。
- 不把本期和语音、UI、玩法新增混在一个实现提交中。

最终目标：一套根工具链 + 一份 Skill 源 + 一个 Playwright 版本 + 统一验证规则；各游戏保留独立构建、测试用例、运行环境和存档。

## 12. 实施记录（2026-12-04）

### 12.1 范围和决定

- 用户决定：`game`、`game-next`、`game-s1`、`prototypes` 四个工程都改成根目录统一的一份 Playwright；只有 `game/` 跑测试验证，其余三个不跑。
- 清点时发现 `prototypes/` 也声明并安装了 `@playwright/test` 1.65.1（方案第 2 节的表没有列到），一并迁移。

### 12.2 做了什么

| 批次 | 结果 |
| --- | --- |
| T0 清点 | 四个工程的 Playwright 声明、lockfile、配置、CLI 配置、引用、脚本、Skills、启动脚本、`.gitignore` 全部核对；仓库里没有 CI |
| T1 根依赖 | 新建根 `package.json`、`package-lock.json`、`.node-version`（24.22.2）；四个工程移除 Playwright 声明，lockfile 各只删 46 行 Playwright 条目，`npm ci` 后都从根目录解析 |
| T2 统一 Playwright | `tools/playwright/`（公共配置工厂、工程注册表、公共设备表、CLI 调度、代理绕过）和根 `.playwright/cli.config.json`；删除遮蔽根配置的 `game-next/.playwright/cli.config.json`；四个工程的配置只留目录、端口、静态服务；默认系统 Chrome、端口被占不复用、`NO_PROXY` 完整合并；`game-s1` 端口 4179 → 4182 |
| T3 Skills、环境、文档 | Skills 改为 6 个（新增 `browser-playtest`，撤销 `phaser-game-dev`，正文移入历史 reference）；`sync-skills.ps1` 加受管撤销清单；`check-env.ps1` 加 `-Project` 并去掉写死的 game-next；新增 `setup.ps1`；根命令；`AGENTS.md`、`CLAUDE.md`、`game/README.md`、`docs/README.md`、`docs/env/10`、`11` 同步 |
| T4 回归 | 见 12.3 |

### 12.3 实测

完整表格在 [11 号文档第 0 节](11-开发环境版本清单与实测记录.md)。要点：

- 根目录 `npm ci` + `game/` `npm ci` 通过；从 `game/` 解析到的三个 Playwright 包都指向根 `node_modules`。
- `game` `npm run test:all`：单测 284 通过，端到端 60 通过、2 跳过、0 失败；`npm run test:old-engine`：`RESULT: PASS（msedge 92.0.902.67）`。
- `npm run browser:check` 全部通过：CLI 往返、外网被拒、双会话隔离、代理绕过（有对照）。
- 端口被未知服务占用时，端到端直接报错，不复用。
- 三个冻结工程只跑了 `npm run typecheck`（通过）。

### 12.4 与方案的出入

1. 方案写「三个子项目完成验证后移除直接重复的 Playwright 声明」；按用户决定，三个冻结工程没有跑测试就迁移了。它们能否用根目录的 Playwright 跑端到端，没有验证。
2. `prototypes/` 方案没列，按实际引用迁移。它和 `game-s1` 有 5 个脚本直接 import 裸包 `playwright`，改成了 `@playwright/test`（方案 4.1 的做法）。
3. CLI 调度用固定的本地入口 `node node_modules/playwright/cli.js`，没有依赖 `npm exec --offline --no` 的参数语义（方案 4.1 允许）。
4. `check-env.ps1` 的 `-Project` 多了 `prototypes`；`setup.ps1` 不接受 `all`，历史工程要逐个显式指定。
5. 「端口被占不复用」做成了公共规则，四个工程都跟着变了；原来除 `prototypes` 外都是 `reuseExistingServer: !CI`。
6. 方案 T4 的「核对 CI / 静态发布路径」：仓库里没有 CI；`game/dist` 里没有工具代码。

### 12.5 过程中发生的事

- `game-next` 的 `npm ci` 第一次失败：`esbuild.exe` 被 2026-12-01 启动的 game-next 预览服务（PID 14776，端口 4176）占用，`npm ci` 清空 `node_modules` 后装不回来。经用户同意结束了那个进程，重装成功（48 个包）。
- 根目录自检脚本自己的两个问题已修：同步等待子进程时卡住了同进程的测试服务器；CLI 的后台守护进程占着输出管道导致命令不返回。
- `game/tests/e2e/static-server.mjs`：找不到首页时原来一直不回响应，现在明确回 404。

### 12.6 没有验证的

- `game-next`、`game-s1`、`prototypes` 的单测和端到端。
- 真机、WebKit、Firefox；CI（仓库里没有）。
- `npm run setup` 只验证了 `-Plan`、无需安装、未知工程三种状态；真正执行 `npm ci` 的分支没有通过脚本跑过（各工程的 `npm ci` 是手工执行的）。
