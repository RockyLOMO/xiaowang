# game-next

《苏小莓的梦幻小镇》的新工程：Phaser 3.90 + TypeScript + Vite，纯静态 Web。按 `../docs/game-next/9-Phaser技术架构与完整玩法实施方案.md` 实施。

## 现状

**P0-R（技术验证）和 P1-A（垂直闭环）的工程部分已经实现。** 详细的验证记录、发现并修掉的问题、没有验证的和仍是占位的，见 [`../docs/game-next/12-game-next实现与验证.md`](../docs/game-next/12-game-next实现与验证.md)。基线决定见 [`../docs/adr/ADR-001-新工程基线.md`](../docs/adr/ADR-001-新工程基线.md)。

- **能走通的闭环**：创建角色 → 小镇 → 小屋（挪家具、摸伙伴、换装）→ 衣帽间接「听单词选衣服」的委托，或甜品屋接「按数量装盘」的委托 → 统一结算 → 精品店（试穿、购买、愿望单）→ 回小屋穿上 → 刷新后都还在。新手故事带着走一遍这个闭环。
- **已经有的**：5 个世界场景（小镇、小屋、衣帽间、甜品屋、精品店）；纸娃娃（图层加配色组合，客人和玩家角色都用它）；12×8 的房间和家具摆放；向导、居民、宠物的图片；两个学习活动（听选、数物），英语到 D4、数学到 D2；五档奖励、钱包、小镇与职业经验；自适应难度、五级提示阶梯、跳过；家长中心（课程范围、难度上限、白名单、声音、休息提醒、学习报告、备份导入导出、PIN）；IndexedDB 存档和跨标签页互斥；素材流水线。
- **还没有的**：英语语音文件和背景音乐（没有声音时自动改成看文字，并按阅读记证据）；D5 和更多的技能族；宠物乐园、花园、珠宝裁缝、派对厅、图书馆、探险区（小镇上标着「建设中」）；相册和拍照；旧存档导入；PWA / 离线；持续集成；失去 WebGL 上下文、素材加载超时、断网时的处理。

全仓库的约束和命令见 `../AGENTS.md`。

## 怎么玩

在文件管理器里双击仓库根目录的 `start-game-next.bat`（和旧工程的 `start-game.bat` 放在一起）。它会按需安装依赖、构建、启动，然后自动打开浏览器 http://127.0.0.1:4176/ ，并在窗口里列出同一网络里的手机、平板可以打开的地址。关掉那个窗口，或者按 Ctrl+C，游戏就停止。

| 用法 | 作用 |
|---|---|
| `start-game-next.bat` | 玩：构建正式版并启动，打开浏览器 |
| `start-game-next.bat -Dev` | 开发模式：不构建，改了代码浏览器自动刷新（http://127.0.0.1:5173/） |
| `start-game-next.bat -Port 4175` | 换一个端口 |
| `start-game-next.bat -NoOpen` | 不自动打开浏览器 |

- 服务器监听所有网卡，同一网络里的手机、平板直接就能打开。这台电脑的防火墙开着的话只会拦本机的浏览器，拦不住别的设备——只在可信的 Wi-Fi 下玩，玩完关掉窗口。
- 进度存在浏览器里，并且和「地址加端口」绑定。换端口、换浏览器、换设备，看到的是另一份进度；换设备之前在家长中心的「数据」里导出备份。
- 需要 Node.js 22.12 以上和 PowerShell：有 PowerShell 7 就用它，没有就用系统自带的 Windows PowerShell 5.1。
- 实际的逻辑在 `start-game-next.ps1` 里，bat 只负责找到 PowerShell 并把参数转过去。双击 ps1 默认是用记事本打开，要运行就双击 bat。

## 命令

除特别说明外都在本目录执行。

| 命令 | 作用 |
|---|---|
| `npm ci` | 按 lockfile 安装 |
| `npm run dev` | 开发服务器 http://127.0.0.1:5173/ |
| `npx playwright cli <子命令>` | 试玩用的浏览器 CLI |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest 单测（`tests/unit/`，不依赖 Phaser） |
| `npm run content:check` | 只跑内容校验那部分单测：`public/content` 的结构和交叉引用 |
| `npm run assets:build` | 素材流水线：展开纸娃娃模板 → 系统 Chrome 栅格化 → 打包图集 → 转 WebP → 音效 → manifest。加 `-- --rig-only` 只重新生成 `characters.json`；`-- --no-sfx` 不重新合成音效 |
| `npm run assets:check` | 核对素材清单：文件、大小、SHA-256、许可、帧的范围，以及内容和代码用到的素材都在 |
| `npm run build` | 类型检查加正式构建，输出 `dist/`，不含调试入口 |
| `npm run test:e2e` | 素材核对 → 正式构建 → 核对无调试入口 → 测试构建 `dist-e2e/` → 系统 Chrome 跑 `tests/e2e/` |
| `npm run test:all` | 单测加上面全部 |
| `cd tools; uv sync --locked` | 素材工具的 Python 环境（Pillow 13.0.0，Python 3.12） |

改了内容或素材之后先跑 `npm run content:check` 和 `npm run assets:check`，再跑 `npm run test:all`。

地址栏参数：

| 参数 | 作用 | 哪里有 |
|---|---|---|
| `?renderer=canvas` / `?renderer=webgl` | 强制 Canvas 回退 / 强制 WebGL。不带参数时自动选择 | 所有构建 |
| `?seed=<字符串>` | 固定随机种子，让委托内容可以复现 | 开发服务器和测试构建 |
| `?xwTimeScale=<倍数>` | 休息提醒的时钟走快多少倍（120 = 1 秒算 2 分钟），不用真的等十几分钟 | 开发服务器和测试构建 |

## 目录

```
src/
  main.ts                     入口：挂载唯一的 GameApp
  domain/                     纯规则，不依赖 Phaser、DOM、存储、网络、时钟
    content/                  内容的结构、校验、目录
    generators/               题目生成（听选、数物）和 seeded 随机
    learning/                 技能族、家长范围、自适应难度
    tasks/                    委托实例、步骤证据、提示阶梯、结算流程
    economy/  progression/    奖励报价；等级与解锁
    room/  pet/  story/       房间规则；宠物；故事引擎
    commands.ts  view.ts      全部命令的入口；给界面看的只读视图
  storage/                    IndexedDB（idb）、内存实现、备份导入导出
  app/
    GameApp.ts                单例：唯一的 Phaser.Game 加应用服务
    runtime.ts                状态权威：命令排队、读写事务、快照、事件
    Router.ts                 去某个场景：先加载素材，再启动
    session.ts                当前这一步念哪句英语
    playClock.ts              休息提醒和「一次最多玩」的时钟
    contentLoader.ts          启动时读入内容
    debugSnapshot.ts  DebugBridge.ts   只读调试桥
  engine/
    BaseScene.ts  SceneScope.ts         场景基类；登记并自动清理订阅、补间、定时器
    layout.ts  worldRect.ts             横竖屏布局；世界区域的计算
    AssetRegistry.ts  manifest.ts  art.ts   素材包、图集帧、占位块
    AudioService.ts                     音效和语音（本地文件 → 系统朗读 → 没有声音）
    actors/PaperDoll.ts                 纸娃娃
    scenes/                             Boot、Loader、Town、Home、Salon、Bakery、Shop
  ui/                         DOM 界面：UiRoot、Modal、任务板、结算、故事对话、家长中心、休息提醒……
  styles/main.css
public/
  content/                    内容 JSON（游戏运行时读取）
  assets/                     图集、SVG、音效、manifest.json、CREDITS.md（产物，由脚本生成）
art-src/                      素材源文件：纸娃娃模板与骨架、导入的 SVG、音效定义
scripts/
  assets-build.mjs            素材流水线
  assets-check.mjs            素材清单核对
  check-dist.mjs              核对正式构建里没有调试入口
tests/
  unit/                       Vitest 单测
  e2e/                        Playwright 端到端测试和静态服务器
tools/                        素材工具的 Python 环境（pyproject.toml + uv.lock）
.playwright/cli.config.json   Playwright CLI 配置：系统 Chrome，只允许访问本机
```

## 调试桥

`window.__xiaowangDebug` 是一份冻结的只读快照：Phaser 版本、渲染器、激活的场景、逻辑尺寸、世界区域、资源计数、最近一次按下的游戏坐标、画面上可点东西的位置、角色的金币和装扮、当前委托的答案。

- `npm run dev` 和测试构建（`vite build --mode test`）里有。
- 正式构建里没有：`vite.config.ts` 把开关替换成字面量 `false`，相关代码被剔除，`scripts/check-dist.mjs` 在每次 `test:e2e` 时核对。`?seed=` 和 `?xwTimeScale=` 这两个参数的读取代码也一并剔除。
- 不要往里加任何写入接口。

## 构建产物

正式构建是 `dist/`。端到端测试用的是带调试桥的 `dist-e2e/`，和正式构建分开，避免把带调试入口的产物当成正式产物发布。两个目录都不入库。

`dist/` 用相对路径引用资源，整个目录上传到任意静态托管的根路径或子路径都能用，不需要服务器端配置。
