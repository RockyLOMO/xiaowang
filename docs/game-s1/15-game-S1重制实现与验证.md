# game 原版玩法保留与 S1 美术重制：R0 + R1-A 实现与验证

> 依据 [docs/14](14-game原版玩法保留与S1美术重制实施方案.md)。这一份记录 **R0（基线保护）和 R1-A（甜品店画面与布局小样）** 做了什么、怎么验证的、还欠什么。
> **当前停在 V1，等用户确认。** V1 只确认画面和布局，不代表完整玩法已经重制。没有用户的确认不开始 R1-B，也不碰其它场景。

## 0. 一页结论

| 项 | 状态 |
| --- | --- |
| 当前阶段 | R0 做完；R1-A 做完，**停在 V1（待用户确认）** |
| 原版 `game/` 有没有变 | **代码、内容、配置都没有动。** 唯一改过的是 `README.md` 里指向文档的四个链接（`docs/old-game/` → `docs/game/`，2026-12-02 整理文档时按用户的要求）；`game-s1/` 里正式入口的构建产物（`index.html`、CSS、JS）也和原版基线 sha256 相同（见第 7 节） |
| 新东西在哪 | 主项目里的 **`game-s1/`**：原版 `game/` 的完整副本 + S1 的东西。已提交在 **`main`** 上（见第 9 节），没有推送 |
| 怎么看画面 | 双击仓库根目录的 `start-game-s1.bat` → 浏览器打开 `http://127.0.0.1:4192/preview/`（只听本机） |
| 现在能看到什么 | S1 画风的甜甜圈魔法屋：兔兔 / 小熊顾客、订单气泡、托盘、台面上的盘子、勺子和烤箱、16 样食材和 12 样顶料格、按真实制作进度变化的草莓蛋糕 |
| 现在还看不到什么 | 其余 11 种甜品的 S1 画面（走原版厨房）、其余 4 位居民的 S1 角色、重制后的收银台（现在是原版收银台） |
| 没有做的 | 不发奖励、不写存档、不接真实订单（小样用的是从原版录下来的示例订单）；没有推送；没有把 `game-s1/` 合回 `game/` |

**目录的来龙去脉**：一开始按 docs/14 第 4.2 节在独立工作树的 `game/` 里改。2026-12-02 用户看完 R1-A 的报告后决定：**原版 `game/` 暂时保持原样不动，S1 重制放到主项目里单独的 `game-s1/`**。所以现在是两份工程并存——`game/` 是原版基线，`game-s1/` 是重制所在；这调整了 docs/14 第 4.2 节「在同一个 `game/` 里改、不复制整个 game/」的工作方式，docs/14 的文首和相应章节已经加了 2026-12-02 的更新说明；其它要求（B01–B18、不改规则等）不变，对 `game-s1/` 同样适用。什么时候把 `game-s1/` 合回 `game/`（或替换它），到 V3 再由用户决定——「提交进 `main`」说的是 Git，不等于「合入正式产品」。

## 1. R0：基线保护

### 1.1 起点和版本

- 起点：`main` @ `406c019`。重制先在独立工作树里做（分支 `feat/game-s1-remaster-r1`，从 `406c019` 开出），2026-12-02 按用户的决定迁回主项目：原版 `game/` 暂时保持原样不动，S1 重制放在 `game-s1/`（`game/` 的完整副本 + S1 的东西），提交也并到了 `main` 上。
- 版本（各工程保持自己锁定的版本，没有升级、没有改 lockfile）：

| | `game/` 和 `game-s1/`（lockfile 相同） | 备注 |
| --- | --- | --- |
| Node | v24.22.2 | |
| TypeScript | 7.0.2 | `game/package-lock.json`、`game-s1/package-lock.json` |
| Vite | 8.4.0 | |
| Vitest | 5.1.2 | |
| @playwright/test | 1.65.1 | 浏览器用本机 Chrome 158.0.8127.89（`channel: 'chrome'`） |
| @types/node | 24.19.4 | |
| fake-indexeddb | 6.2.8 | |
| 旧内核替身 | Edge 92.0.902.67 | `npm run test:old-engine` |

### 1.2 原版基线（改动之前的实测，2026-12-02 10:53–11:04，`406c019` 干净的工作树）

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm test` | 8 个文件，220 条全部通过 |
| `npm run test:all`（单测 + 构建 + 43 条端到端） | 43 条全部通过（10.5 分钟） |
| `npm run test:old-engine`（Edge 92） | PASS：11 步全部 ok，页面错误 / 失败请求 0 条 |
| `npm run build` | `index.html` 2.27 kB、CSS 66.17 kB、JS 392.69 kB |

原版构建产物另存了一份在 `game-s1/.cache/s1-baseline-dist/`（不入库），作为截图对照的「原版」一方；要重新得到它，在 `game/` 里 `npm run build`，把 `dist/` 整个复制成这个目录。

### 1.3 原版甜品店的画面基线

`npm run s1:capture -- original`：只听 `127.0.0.1` 的静态服务指向原版构建，无头 Chrome 的临时 profile，用**测试角色**建号，按 `tests/e2e/helpers.ts` 里孩子实际会走的操作走完营业流程，每一步截一张首屏图。随机数换成固定序列（只在打开的页面里替换，游戏代码没改），所以同样的种子每次得到同样的订单：

| 场景 | 种子 | 订单 |
| --- | --- | --- |
| 新手故事 | 18 | 米米兔：「我想要一份草莓蛋糕，可以帮我做吗？」 |
| 散客 | 5 | 蜂蜜小熊：「一份草莓蛋糕，谢谢！」（特意挑了小熊：R1-A 只画了兔兔和小熊） |

五个视口（桌面 1280×800、手机 390×844、小屏 360×740、平板竖屏 768×1024、平板横屏 1024×768）各一套。原版的关键数字（不滚动时各部分在页面上的位置）：

| 视口 | 刚进店页面有多高 | 食材格在哪 | 勺子 / 烤箱在哪 |
| --- | --- | --- | --- |
| 桌面 1280×800 | 1042 px | 553–862 px（第二行被首屏截开） | 874–922 px（首屏以外） |
| 手机 390×844 | 2289 px（2.7 屏） | 1484–2109 px（第 1.8–2.5 屏） | 2121–2169 px（第 2.5 屏） |
| 小屏 360×740 | 2289 px（3.1 屏） | 1484–2109 px（第 2.0–2.9 屏） | 2121–2169 px（第 2.9 屏） |

### 1.4 方向同步

- `AGENTS.md`：最高优先级改成 docs/14（R0–R7 / V1–V3）；写明当前只做 R0 + R1-A、停在 V1；暂停 `game-next`、A / B / C 三个原型和 S2（全部保留，不删除）；不换框架、不升级工具链、各自保持锁定版本；安全与版本约束没有改。用户决定目录方案之后又更新了一次：`game/` 暂时不动、重制在 `game-s1/`、提交直接在 `main` 上（推送仍然要用户说了才做）。
- `docs/14`：文首加了 2026-12-02 的更新说明（原版 `game/` 暂时不动、重制在 `game-s1/`、提交直接在 `main` 上），第 0、3、4.2、4.3、12、15、16 节里与原来的「隔离分支 / 工作树、在同一个 `game/` 里改」冲突的地方各加了一句指向它；计划本身的内容没有改。
- `prototypes/`：按 docs/14 第 4.3 节把原来的 E1 素材生成器标成**历史冻结参考**（`prototypes/art-src/working/build-art.mjs` 开头的注释、`prototypes/README.md` 第 7 节各一条）。S1 生成器唯一还在改的一份在 `game-s1/art-src/s1/`。

## 2. R1-A：甜品店画面与布局小样

### 2.1 目录（`game-s1/` 里相对原版 `game/` 多出来的部分）

~~~text
game-s1/                     原版 game/ 的完整副本（main @ 406c019）+ 下面这些
  src/scenes/bakeryS1/        layout.ts（版式，纯函数）· stageS1.ts（舞台：墙、台面、柜身）· kitchenS1.ts（厨房画面）
  src/renderers/s1/           assets.ts（只认素材 id）· character.ts · dish.ts（按真实配料合成甜品）· motion.ts · s1-assets.json（清单，生成的不手改）
  src/styles/s1-bakery.css    只作用于 .s1-bakery 里面
  src/preview/                只给开发服务器用的预览页：s1BakeryPreview.ts（入口）· previewBakery.ts（流程驱动）· previewKitchen.ts · fixtures.ts / .json
  preview/index.html          预览页（vite build 只打 index.html，不进正式构建）
  art-src/s1/                 素材生成器（从 prototypes 迁入）+ README
  public/assets/s1/           73 张 PNG（生成产物）
  scripts/s1-capture.mjs      原版 / S1 两边的截图、对照图
  scripts/s1-coverage.mjs     资源覆盖表
  tests/unit/s1.test.ts       16 条单测
  package.json                多 4 条命令：s1:build、s1:preview、s1:capture、s1:coverage
  scripts/gen-manifest.mjs    把 S1 清单合并进 public/assets/manifest.json（多 73 条登记）
  README.md                   开头多一节「这一份是什么」
start-game-s1.bat / .ps1      预览的启动入口（仓库根目录）
docs/game-s1/15-s1-remaster/  精选对照截图（shots/）+ 资源覆盖表（asset-coverage.md）
~~~

和原版逐个文件比过：原版 592 个入库文件里 589 个在 `game-s1/` 里逐字节相同，不同的只有 `package.json`、`public/assets/manifest.json`、`scripts/gen-manifest.mjs` 三个，另有 100 个新文件（73 张 PNG + 27 个源码 / 清单）。`core/`、`storage/`、`activities/`、`scenes/bakery.ts`、内容 JSON 都没有改。

### 2.2 画面怎么排

场景竖着分三段：**墙**（吊旗、橱窗、置物架、顾客、订单气泡）、**台面**（柜台板；托盘、正在做的容器、勺子和烤箱摆在板上）、**柜身**（制作步骤、「这一份是什么」的小票、食材格、提示 / 「拿回」、主要按钮）。位置都由 `layout.ts` 按场景实际的宽高现算，不是三张固定视口的图：

| 场景宽度 | 顾客和气泡 | 勺子、烤箱 | 食材格 |
| --- | --- | --- | --- |
| 窄屏 ≤ 719（手机竖屏） | 顾客贴左、占得小；气泡在右上 | 柜身最下面一行 | 每格 72 px，手指左右滑（配方要用的、客人想要的排最前） |
| 中等 720–959（平板竖屏） | 顾客和气泡左右排 | 柜身最下面一行 | 每格 84 px，左右滑 + 两头 48 px 的翻页按钮 |
| 宽屏 ≥ 960（桌面、平板横屏） | 顾客更大；墙上多一个置物架 | 台面右端，名字牌立在板上面 | 排得下就整排铺满（格子 64–84 px，间距收紧）；排不下才滚动 + 翻页 |

- **做甜品的每一步都是台面上真实的东西**：点半透明的空盘子拿盘子；食材点一下，副本飞进盘子，盘子里出现真实的材料；点勺子搅拌、点烤箱烘烤（炉窗发亮 → 里面是蛋糕胚）；装饰时顶料按加的先后摆到蛋糕上。
- **文字信息**：客人名字、星级和奖励、点单的话、每份甜品的小图、「听客人点单」都在气泡里；食材格上有中文名 + 英文名 +「已有 / 需要」；小票上写「第 n / m 份、名字（中英）、售价」（原版食谱卡上有的这里都有）。
- **触控目标**：食材格、工具、按钮都 ≥ 48 px；「拿回」小标签 ≥ 44 px 高。五个视口实测小于 48 px 的主要目标 0 个、横向滚动 0 次。
- 兼容旧内核：不用 `color-mix()`、容器查询、独立的 `translate` / `scale` 属性（Edge 92 没有）。

### 2.3 小样怎么跑（安全边界）

- 预览页 = S1 画面 + **原版的外壳**（顶部栏、页签、悬浮的向导按钮、收银台、店铺布置，都没有改）。
- 订单是从原版录下来的示例（`fixtures.json`：story、tier1、tier2、tier3，另外按兔兔生日任务拼了一份带指定顶料的 birthday），**不生成订单、不发奖励、不推进任务**。
- 存档用游戏自己的「临时试玩」内存仓库（`MemoryRepository`），**不打开 IndexedDB，不读写孩子的真实存档**。所以截图里顶部栏有「临时试玩」标记，星星币是 25 而原版是 32（原版截图是用测试角色走「创建角色」流程得到的 32 币；预览直接用新建角色的初始值 25 币）。
- 制作规则是 `core/cooking.ts` 的原函数，一个都没改；收银题由原来的 `generateMathTask` 按同一份订单生成。
- 只监听 `127.0.0.1`。端口用 **4192**：原先用的 4190 在浏览器的「不安全端口」名单上（Node 的 fetch 直接拒绝它），所以换掉了。

启动方式：

~~~powershell
# 方式一：双击仓库根目录的 start-game-s1.bat（自动打开浏览器；关掉窗口或按 Ctrl+C 停止）
.\start-game-s1.ps1              # 同上；-NoOpen 不开浏览器，-Port 4193 换端口
# 方式二：
cd game-s1; npm run s1:preview   # 然后自己打开 http://127.0.0.1:4192/preview/
~~~

地址栏参数：`?order=story | tier1 | tier2 | tier3 | birthday`（先看哪一份订单）、`?bare=1`（不显示左下角的预览条）。把窗口拉窄到手机宽度，布局会跟着变。Vite 8 一个工程同时只允许一个开发服务器：`npm run s1:preview` 开着的时候再双击启动器会被拒绝，启动器会说明原因。

## 3. 原版功能保留情况（B01–B18）

**正式游戏**：原代码没改，原测试全部照跑（结果见 7.1），所以 B01–B18 在正式游戏里都还是原样。
**S1 画面**：R1-A 只是画面小样。下表第二列是正式游戏（原版代码），第三列是 S1 小样里这一项现在到哪了。

| ID | 正式游戏（原版代码，未改） | S1 画面小样（R1-A） |
| --- | --- | --- |
| B01 来客、订单 | 实际通过（`scenes/bakery.ts` 的 `questOrder` / `walkInOrder` / `nextOrder`，端到端 03、10、11） | **未验证**：小样用录下来的示例订单，不生成订单；接入在 R1-C |
| B02 三档星级 | 实际通过（`core/tiers.ts`，端到端 10） | **未验证**：星级标记、奖励文字是原版函数按示例订单算的；挑星级接单、发奖没接入 |
| B03 真实食谱 | 实际通过（`recipes.json` 12 种） | **部分**：12 种都能做——草莓蛋糕走 S1 画面，其余 11 种自动走原版厨房（兜底有单测）；11 种的 S1 合成缺失，V1 确认后补 |
| B04 拿容器、加材料 | 实际通过（`core/cooking.ts`，端到端 03、07） | **实际通过**（小样流程）：五个视口走通「拿盘子 → 加材料 → 拿回」，0 报错 |
| B05 搅拌 / 烘烤 | 实际通过 | **实际通过**（小样流程）：点勺子、点烤箱，真实工序不跳过 |
| B06 顶料装饰 | 实际通过 | **实际通过**（小样流程）：加 / 拿走、成品反映配料、生日订单的「客人想要」 |
| B07 多份订单 | 实际通过（端到端 10：二星、三星） | **未验证**：托盘的状态和「第 n / m 份」画了，但示例里的多份订单都是非蛋糕，走原版厨房；S1 厨房里「做完第一份接第二份」没有专门跑过 |
| B08 直接端给客人 | 实际通过（端到端 03） | **部分**：上菜动画做了；不发奖励，结算在 R1-C |
| B09 可选收银 | 实际通过（`activities/cashier.ts`、`core/mathgen.ts`，端到端 10） | **部分**：原版收银台原样挂在 S1 柜身里，算账走通；手机上数字键盘在首屏以下。专门的收银画面在 R1-C |
| B10 学习记录 | 实际通过（端到端 10） | **未验证**：小样不写学习记录 |
| B11 结算 | 实际通过（`game.do({ type: 'orderServed' })`，端到端 03、10） | **未验证**：小样不发奖励 |
| B12 自由厨房 | 实际通过（端到端 03） | **部分**：入口、选配方、S1 厨房做了；「存进食谱册」在小样里只是一句提示 |
| B13 店铺布置 | 实际通过（`activities/roomEditor.ts`，端到端 03） | **实际通过**：原版房间编辑器原样挂进来（对照图 12-shop） |
| B14 任务与跨场景故事 | 实际通过（`core/quests.ts`，端到端 11） | **未验证**：小样不接任务 |
| B15 中文、英文语音 | 实际通过（端到端 05、08、10） | **部分**：小样调用原版的朗读；没有用耳朵听过 |
| B16 返回、切换、刷新 | 实际通过（端到端 01、03、11） | **未验证**：小样不存档 |
| B17 已有角色和物品 | 实际通过 | **实际通过**：ID、价格、食谱文件没改（`git status` 里内容文件只有 `manifest.json` 多了 73 条 S1 登记） |
| B18 键鼠与触屏 | 实际通过（端到端 06、07） | **部分**：点选可用；重画时保持键盘焦点（`withKeptFocus`），但没有针对 S1 画面的键盘测试；拖拽在 R1-D |

## 4. 资源

- **来源和许可**：73 张图全部是本项目原创、程序绘制的矢量图（代码画 SVG → 本机 Chrome 栅格化），不是 AI 生成、不是手绘、没有第三方素材。清单里每项都写着 `source: original-vector-program`、`license: original`。生成器和调色板在 `game-s1/art-src/s1/`（入库）；同一台机器重复生成逐字节相同（迁到 `game-s1/` 之后重跑过一次 `npm run s1:build`：73 张 PNG 和迁移前逐字节相同，清单里只有 `generator` 这一行跟着路径变了），`tests/unit/s1.test.ts` 核对每个文件的 sha256、尺寸和清单。
- **清单只有一份**：`src/renderers/s1/s1-assets.json`；`scripts/gen-manifest.mjs` 把它原样合并进原来的 `public/assets/manifest.json`（750 = 677 + 73）。代码只认 id，不写文件路径；图片不存在时退回原版画法，不显示破图。
- **覆盖**（完整表见 [15-s1-remaster/asset-coverage.md](15-s1-remaster/asset-coverage.md)，`npm run s1:coverage` 生成）：

| | 有 S1 图 | 走原版 |
| --- | --- | --- |
| 食材 | 16 / 16 | — |
| 顶料 | 12 / 12 | — |
| 甜品的合成（面糊 → 胚 → 顶料） | 1 / 12（草莓蛋糕） | 11 种：原版厨房 + 原版成品图 |
| 居民角色 | 2 / 6（兔兔、小熊） | 4 位：原版头像放在顾客的位置 |
| 收银台、房间编辑器、顶栏等外壳 | — | 原版 |
| 体积 | 73 张 PNG 共 4447 KB：角色 2481 KB、食材 870 KB、厨房（容器、工具、蛋糕的层）550 KB、顶料 194 KB、底纹 180 KB、橱窗和置物架 152 KB、界面小图 21 KB。还没有瘦身 | |

- **存档**：零 schema 变更、零 ID 迁移、零经济数值改动（`core/`、`storage/`、内容 JSON 都没改）。新美术只由现有 ID 推导，不往存档里写路径或坐标。
- **要知道的一点**：`public/assets/s1/**` 会被 `vite build` 原样拷进 `dist/`（约 4.4 MB），正式游戏并不加载它们。R1-B 接入真实加载之后再决定放哪。

## 5. 对照截图

两边是**同一份订单、同一步操作、同一个视口**的首屏图（不滚动）。原版 = `main @ 406c019` 的构建在固定种子下实际运行；S1 = 小样在开发服务器里实际运行。两边唯一不可比的地方：S1 顶部栏有「临时试玩」标记、星星币 25（原因见 2.3）。全部 100 张左右并排的对照图在 `game-s1/.cache/s1-review/compare/`（不入库，跟着迁移一起搬过来了；`npm run s1:capture -- sheets` 重新生成）。

### 5.1 桌面 1280×800 · 新手故事的第一份甜品

刚进店：听客人点单

| 原版 | S1 |
| --- | --- |
| ![原版 刚进店](15-s1-remaster/shots/desktop-story-01-order-original.webp) | ![S1 刚进店](15-s1-remaster/shots/desktop-story-01-order-s1.webp) |

拿好盘子、加了几样材料（可以「拿回」）

| 原版 | S1 |
| --- | --- |
| ![原版 加材料](15-s1-remaster/shots/desktop-story-02-added-original.webp) | ![S1 加材料](15-s1-remaster/shots/desktop-story-02-added-s1.webp) |

烤好以后：加装饰（12 样顶料）

| 原版 | S1 |
| --- | --- |
| ![原版 烤好](15-s1-remaster/shots/desktop-story-04-baked-original.webp) | ![S1 烤好](15-s1-remaster/shots/desktop-story-04-baked-s1.webp) |

加了一点装饰

| 原版 | S1 |
| --- | --- |
| ![原版 加装饰](15-s1-remaster/shots/desktop-story-05-decorated-original.webp) | ![S1 加装饰](15-s1-remaster/shots/desktop-story-05-decorated-s1.webp) |

都做好了：端给客人，还是算账

| 原版 | S1 |
| --- | --- |
| ![原版 选择](15-s1-remaster/shots/desktop-story-06-choose-original.webp) | ![S1 选择](15-s1-remaster/shots/desktop-story-06-choose-s1.webp) |

收银台（R1-A 先挂原版收银台，R1-C 再重做）

| 原版 | S1 |
| --- | --- |
| ![原版 收银](15-s1-remaster/shots/desktop-story-07-cashier-original.webp) | ![S1 收银](15-s1-remaster/shots/desktop-story-07-cashier-s1.webp) |

上菜成功（小样不发奖励，所以星星币没变）

| 原版 | S1 |
| --- | --- |
| ![原版 上菜成功](15-s1-remaster/shots/desktop-story-08-done-original.webp) | ![S1 上菜成功](15-s1-remaster/shots/desktop-story-08-done-s1.webp) |

### 5.2 手机 390×844 · 同一份订单

| 步骤 | 原版 | S1 |
| --- | --- | --- |
| 刚进店 | ![原版](15-s1-remaster/shots/phone-story-01-order-original.webp) | ![S1](15-s1-remaster/shots/phone-story-01-order-s1.webp) |
| 加了几样材料 | ![原版](15-s1-remaster/shots/phone-story-02-added-original.webp) | ![S1](15-s1-remaster/shots/phone-story-02-added-s1.webp) |
| 烤好：加装饰 | ![原版](15-s1-remaster/shots/phone-story-04-baked-original.webp) | ![S1](15-s1-remaster/shots/phone-story-04-baked-s1.webp) |
| 加了一点装饰 | ![原版](15-s1-remaster/shots/phone-story-05-decorated-original.webp) | ![S1](15-s1-remaster/shots/phone-story-05-decorated-s1.webp) |
| 都做好了 | ![原版](15-s1-remaster/shots/phone-story-06-choose-original.webp) | ![S1](15-s1-remaster/shots/phone-story-06-choose-s1.webp) |
| 上菜成功 | ![原版](15-s1-remaster/shots/phone-story-08-done-original.webp) | ![S1](15-s1-remaster/shots/phone-story-08-done-s1.webp) |

### 5.3 小屏 360×740

| 步骤 | 原版 | S1 |
| --- | --- | --- |
| 刚进店 | ![原版](15-s1-remaster/shots/small-story-01-order-original.webp) | ![S1](15-s1-remaster/shots/small-story-01-order-s1.webp) |
| 烤好：加装饰 | ![原版](15-s1-remaster/shots/small-story-04-baked-original.webp) | ![S1](15-s1-remaster/shots/small-story-04-baked-s1.webp) |
| 上菜成功 | ![原版](15-s1-remaster/shots/small-story-08-done-original.webp) | ![S1](15-s1-remaster/shots/small-story-08-done-s1.webp) |

### 5.4 平板竖屏 768×1024

| 步骤 | 原版 | S1 |
| --- | --- | --- |
| 刚进店 | ![原版](15-s1-remaster/shots/tablet-story-01-order-original.webp) | ![S1](15-s1-remaster/shots/tablet-story-01-order-s1.webp) |
| 烤好：加装饰 | ![原版](15-s1-remaster/shots/tablet-story-04-baked-original.webp) | ![S1](15-s1-remaster/shots/tablet-story-04-baked-s1.webp) |
| 上菜成功 | ![原版](15-s1-remaster/shots/tablet-story-08-done-original.webp) | ![S1](15-s1-remaster/shots/tablet-story-08-done-s1.webp) |

### 5.5 平板横屏 1024×768

| 步骤 | 原版 | S1 |
| --- | --- | --- |
| 刚进店 | ![原版](15-s1-remaster/shots/tablet-landscape-story-01-order-original.webp) | ![S1](15-s1-remaster/shots/tablet-landscape-story-01-order-s1.webp) |
| 烤好：加装饰 | ![原版](15-s1-remaster/shots/tablet-landscape-story-04-baked-original.webp) | ![S1](15-s1-remaster/shots/tablet-landscape-story-04-baked-s1.webp) |
| 上菜成功 | ![原版](15-s1-remaster/shots/tablet-landscape-story-08-done-original.webp) | ![S1](15-s1-remaster/shots/tablet-landscape-story-08-done-s1.webp) |

### 5.6 其它：二星订单、自由厨房、店铺布置

二星双份订单（3 份粉红马卡龙）：马卡龙还没有 S1 的合成，原版厨房原样挂在柜身里，星星小猫咪用原版头像。规则和原版一样，一样能做。

| 桌面 · 原版 | 桌面 · S1 |
| --- | --- |
| ![原版 二星](15-s1-remaster/shots/desktop-walkin-09-tier2-order-original.webp) | ![S1 二星](15-s1-remaster/shots/desktop-walkin-09-tier2-order-s1.webp) |

自由厨房（选配方）

| 桌面 · 原版 | 桌面 · S1 |
| --- | --- |
| ![原版 自由厨房](15-s1-remaster/shots/desktop-walkin-11-free-original.webp) | ![S1 自由厨房](15-s1-remaster/shots/desktop-walkin-11-free-s1.webp) |

店铺布置（原版房间编辑器，没有改）

| 桌面 · 原版 | 桌面 · S1 |
| --- | --- |
| ![原版 店铺布置](15-s1-remaster/shots/desktop-walkin-12-shop-original.webp) | ![S1 店铺布置](15-s1-remaster/shots/desktop-walkin-12-shop-s1.webp) |

手机 390×844 上的同三步

| 步骤 | 原版 | S1 |
| --- | --- | --- |
| 二星订单 | ![原版](15-s1-remaster/shots/phone-walkin-09-tier2-order-original.webp) | ![S1](15-s1-remaster/shots/phone-walkin-09-tier2-order-s1.webp) |
| 自由厨房 | ![原版](15-s1-remaster/shots/phone-walkin-11-free-original.webp) | ![S1](15-s1-remaster/shots/phone-walkin-11-free-s1.webp) |
| 店铺布置 | ![原版](15-s1-remaster/shots/phone-walkin-12-shop-original.webp) | ![S1](15-s1-remaster/shots/phone-walkin-12-shop-s1.webp) |

## 6. 实测数字（S1 小样，2026-12-02）

`npm run s1:capture -- s1 --views=desktop,phone,small,tablet,tablet-landscape`：5 个视口 × 3 个场景（新手故事 8 步、散客 13 步、生日订单 5 步）共 130 张首屏截图（每张另存一张整页图），控制台错误 / 失败请求 0 条，小于 48 px 的主要触控目标 0 个，横向滚动 0 次。

| 视口 | 场景 | 刚进店页面高 | 全流程页面高 | 刚进店整排食材在首屏内 | 界面占比 |
| --- | --- | --- | --- | --- | --- |
| 桌面 1280×800 | 故事 / 生日 | 800 | 800–1061（收银那一步 1061）/ 800 | 是 | 56% |
| | 散客（一星蛋糕；二星、三星走原版厨房，页面 1111–1112） | 800 | 800–1112 | 是 | 56% |
| 手机 390×844 | 故事 | 844 | 844–1180 | 是 | 61% |
| | 散客（一星蛋糕；二星、三星走原版厨房） | 863 | 844–1852 | 差 19 px | 60% |
| | 生日（指定顶料，气泡多一行） | 901 | 901–987 | 差 57 px | 60% |
| 小屏 360×740 | 故事 | 892 | 892–1230 | 差 152 px | 61% |
| | 散客 / 生日 | 913 / 951 | 831–1902 / 951–1037 | 否 | 60% |
| 平板竖屏 768×1024 | 三个场景 | 1024 | 1024–1395 | 是 | 55–58% |
| 平板横屏 1024×768 | 故事 / 散客 | 768 | 768–1112 | 是 | 58% |
| | 生日 | 815 | 815–846 | 差 47 px | 57% |

- 「界面占比」= 订单气泡 + 台面以下全部操作区，占舞台面积的比例；墙、顾客、台面上的容器和工具算游戏画面。也就是游戏画面占 39–45%，**没有达到 docs/14 第 7.2 节 65% 的观察目标**（那份文档也说了不按像素机械验收）。
- 对比原版（1.3 节）：手机上食材格从第 1.8 屏提到首屏，勺子和烤箱从第 2.5 屏提到首屏；桌面从首屏以外提到首屏。
- 手机 390×844：刚进店整屏放得下；加了材料以后页面变成 928 px（多了「拿回」的小标签），最下面一行要往下拉一点；收银那一步 1180 px（原版收银台）。

## 7. 实际测试

### 7.1 实际跑过的命令（2026-12-02，都在重制所在的目录里：迁移前是工作树的 `game/`，迁移后是 `game-s1/`）

迁移前（文件和现在 `game-s1/` 里的相同，只差几行注释和路径）：

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm test`（`npx vitest run`） | 9 个文件，236 条全部通过（原 220 + 新 16） |
| `npm run build` | 通过；67 个模块 |
| 正式构建和基线对比 | `index.html`、`index-*.css`、`index-*.js` 三个文件 sha256 **和基线相同**；`dist/` 里没有预览页，正式的 JS / CSS 里搜不到任何 S1 或预览的字符串 |
| `E2E_PORT=4195 npm run test:all` | **9 个文件 236 条单测通过；43 条端到端全部通过**（10.4 分钟，和基线同样是 43 条）；退出码 0。端到端用的是本机 Chrome 158、无头、全新的浏览器上下文、测试角色 |
| `OLD_ENGINE_PORT=4196 npm run test:old-engine`（Edge 92，原版第一轮流程） | **PASS**：Edge 92.0.902.67 上 11 步全部 ok，页面错误 / 失败请求 0 条（和基线相同） |
| `npm run s1:capture -- s1`（5 个视口 × 3 个场景） | 130 张首屏截图；控制台错误 / 失败请求 0 条（数字见第 6 节） |

迁到主项目的 `game-s1/` 之后重跑（2026-12-02 15:09 起）：

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck` / `npm test` | 通过；9 个文件 236 条全部通过 |
| `npm run build` | 通过；三个构建文件和基线 sha256 **仍然相同**，`dist/` 571 个文件（原版 498 + 73 张 S1 图） |
| `npm run s1:build` | 73 张 PNG 和迁移前逐字节相同 |
| `npm run s1:capture -- s1 --views=desktop,phone` | 6 条结果和迁移前逐项相同，0 个问题 |
| 启动器（仓库根目录的 `start-game-s1.ps1` / `.bat`，现在指向 `game-s1`） | Windows PowerShell 5.1.19041 和 PowerShell 7.6.7 各两组、`.bat` 一组：5 组全部 PASS（检查项见 7.2，15:12 重跑） |
| `E2E_PORT=4195 npm run test:e2e` | **43 条端到端全部通过**（10.1 分钟）；退出码 0。和迁移前同样是 43 条，用的是本机 Chrome 158、无头、全新的浏览器上下文、测试角色 |
| `OLD_ENGINE_PORT=4196 npm run test:old-engine` | **PASS**：Edge 92.0.902.67 上 11 步全部 ok，页面错误 / 失败请求 0 条 |

端到端和旧内核测试默认的端口（4179、4181）这里特意换成 4195、4196：配置里「已有服务器就复用」，用别的会话可能在用的端口会测到别人的构建。

### 7.2 启动器测试（只起了最小化的控制台窗口，没有碰平时用的浏览器）

在两个版本的 PowerShell 里各跑了两组：

| 检查 | 结果 |
| --- | --- |
| 默认启动：`-NoOpen` | 约 1.3 秒 `http://127.0.0.1:4192/preview/` 返回 200，标题正确；监听地址只有 127.0.0.1 |
| 端口被别的程序占着（测试里用一个假的监听程序占住 4192） | 约 1.5 秒退出，退出码 1，提示里写明端口并建议 `-Port 4193`，没有残留进程 |
| 换端口 `-Port 4193`（默认端口仍被占着） | 约 1.3 秒起来；原来占着 4192 的程序没受影响 |
| 已经开着一份，再开一份（同端口或换端口） | 退出码 1、说明原因（端口占用，或 Vite「一个工程一个开发服务器」）；原来那份一直正常 |
| 关掉启动器窗口（等同点 ×） | 退出码 −1073741510；端口释放；没有残留的 node 进程 |
| `-NoOpen` | 确认没有打开浏览器 |
| 自动打开浏览器的那条路径 | **未验证**（不该在测试里去动平时用的浏览器；见下面的事故说明） |
| 文件格式 | `.ps1`：UTF-8 带 BOM、CRLF，两个版本的 PowerShell 解析都是 0 个错误；`.bat`：纯 ASCII、CRLF |

### 7.3 没有覆盖的

- 真机（手机、平板的实际设备）、儿童试玩、横竖屏切换时的实时重排（截图是每个视口重新打开页面得到的）。
- Edge 92 上的 S1 画面（`test:old-engine` 跑的是原版第一轮流程，不经过预览页）。
- 语音：没有用耳朵听（只确认了点「听客人点单」不报错）。
- S1 画面上的键盘操作、减少动效设置。
- 旧档 fixture 回归：存档代码没改，原版的 04 号端到端（多角色、导出导入、旧原型存档）照跑；没有新增针对 S1 的存档测试（R1-A 不碰存档）。

### 7.4 过程中的一次事故（如实记录）

改启动器端口的时候，我用脚本重写文件，把 `start-game-s1.ps1` 写成了**两个 BOM**。PowerShell 因此没把开头的说明块当注释，而是逐行当成命令执行（每个版本都刷了约 2 分钟的报错），`-NoOpen` 参数也失效了。13:59 我用调试方式跑它的时候，脚本按「不带 `-NoOpen`」走完，**用系统的 Chrome 打开了一次预览页**（`http://127.0.0.1:4192/preview/`）。随后修好了文件（现在只有一个 BOM），7.2 的测试都是修好之后重跑的。如果浏览器里还留着一个显示「无法访问此网站」的 127.0.0.1:4192 标签页，那就是它，直接关掉即可。

## 8. 已知问题

都不阻断 V1（V1 只确认画面），但会影响后面的安排：

1. **只有草莓蛋糕有 S1 画面**（1 / 12），其余 11 种走原版厨房——功能不少，画面不统一。按计划 V1 确认后再批量补。
2. **只有兔兔和小熊有 S1 角色**（2 / 6），其余四位是原版头像放在顾客的位置。
3. **收银台还是原版**，手机上数字键盘在首屏以下（390×844 那一步页面 1180 px）。R1-C 做专门的收银画面。
4. **小屏 360×740 刚进店时整排食材差 152 px 才进首屏**；其中约 50 px 是预览专用的「临时试玩」标记把顶栏撑成了三行（正式接入后没有这个标记）。没有为了「一屏」删减食材。
5. **手机 390×844 加了材料以后页面 928 px**：「拿回」的小标签让柜身高了一截，装饰那一步的主要按钮在首屏下沿以下一点。
6. **画面占比 39–45%**，没到 65% 的观察目标；食材、工具都要同屏可见是主要原因。可以考虑的调整：柜身更紧凑、食材区可收起——等用户在 V1 表态。
7. 原版厨房上方那条场景级的步骤条（① 听客人点单 ② 制作 ③ 上菜 / 收银）没有画；目前靠托盘上的「正在做 / 做好了」和小票上的「第 n / m 份」表达同样的信息。
8. 顾客的大小跟着墙的高度变：换到收银、完成等墙高不同的步骤时，角色会有一次缩放跳变。
9. 素材 4.4 MB 没瘦身；`game-s1/` 的 `dist/` 会带上正式游戏不加载的 `assets/s1/**`。
10. 没有拖拽（R1-D 的可选增强，点选始终保留）。
11. 现在是 `game/`（原版）和 `game-s1/`（重制）两份工程并存：原版那边以后如果有改动（比如修了缺陷），要手动同步到 `game-s1/`，直到 V3 决定合并。

## 9. Git

- 位置：主项目 `D:\projs\xiaowang`，分支 **`main`**。`main` 从 `406c019` 往后是下面的提交，已按用户的要求推送到远端（2026-12-02）；之后的推送仍然要用户说了才做。
- 来龙去脉：一开始按 docs/14 第 4.2 节在独立工作树里做（分支 `feat/game-s1-remaster-r1`）。用户决定改成 `game-s1/` 方案之后，逐个文件核对过（那个工作树的 1371 个入库文件和 160 个未入库文件在主项目里都有；内容不同的只有迁移后改过的 16 个，另外 57 个只是换行符 CRLF / LF 的差别），才把工作树删掉——它里面剩下的只有构建和测试产物。提交先落在 `feat/game-s1-remaster-r1` 上；随后用户要求改到 `main`，于是快进并入（没有产生合并提交），主项目目录现在停在 `main`。那个分支还留着，指向同一个提交，可以删。
- 提交（都在 `main` 上）：
  1. `54b52a7` `feat(game-s1): add the S1 bakery remaster as its own project next to game/`——`game-s1/**`（692 个文件）和 `start-game-s1.bat` / `.ps1`
  2. `b7d09d9` `docs: record the S1 bakery remaster R0 + R1-A implementation and verification`——本文档和 `docs/game-s1/15-s1-remaster/`（56 张 WebP 共 2.3 MB + 覆盖表）
  3. `fcdb411` `docs: align agent scope with the S1 remaster plan and the game-s1 layout`——`AGENTS.md`，以及 `prototypes/README.md`、`prototypes/art-src/working/build-art.mjs` 里各一条「已冻结」的说明
  4. 之后是几个文档提交：`8eec259`（提交位置改成 `main` 的说明）、`c9383e9`（docs/ 按工程分类整理，索引在 `docs/README.md`；本文档和截图随之搬到 `docs/game-s1/`）、`effb7b3`（当时在 `docs/old-game/` 留的跳转占位），再把 `docs/old-game/` 并进 `docs/game/`、删掉占位的那一个。
- 这三个提交里的文档当时写的是「提交在分支上、没有并入 `main`」。按用户的要求并入 `main` 之后，本文档、`AGENTS.md` 和 docs/14 里关于分支和目录的说法已经更新（docs/14 只在文首和相应章节加了带日期的更新说明，计划本身的内容没有改）。
- 「提交进 `main`」不等于「合入正式产品」：原版 `game/` 的代码、内容、配置仍然是 `406c019` 的原样，只在整理文档时按用户的要求改了 `game/README.md` 里四个指向文档的链接（`git diff 406c019 -- game` 只有这一个文件）；V3 通过之前不把 `game-s1/` 合回 `game/`。
- `game-s1/` 相对 `game/` 多出来的：`package.json`（4 条 `s1:*` 命令）、`public/assets/manifest.json`（+73 条 S1 登记）、`scripts/gen-manifest.mjs`、`README.md`（开头一节），以及 2.1 节列的那些新文件。`package-lock.json`、`src/core/`、`src/storage/`、`src/activities/`、`src/scenes/bakery.ts`、`public/content/` 在 `game-s1/` 里和原版相同。仓库新增的对象一共约 4.5 MB（`game-s1/` 里 588 个文件和原版是同一个对象，不占新空间）。
- 不入库（在 `.gitignore` 里）：`game-s1/.cache/`（原版构建副本、全部截图、对照图）、`game-s1/dist/`、`game-s1/node_modules/`、浏览器临时 profile、系统临时目录下的日志和测试脚本。
- 新写的文本文件是 LF 行尾，仓库里原有的文件多数是 CRLF（`core.autocrlf=true`）。提交时 git 会按仓库规则归一化成 LF，不用手工处理。

## 10. V1 确认表（只能由用户来勾）

| # | 确认什么 | 看哪里 | 结论 |
| --- | --- | --- | --- |
| 1 | 顾客：大小、位置、S1 的画风（兔兔、小熊） | 5.1、5.2 的「刚进店」 | ☐ |
| 2 | 食材：格子的大小、中英文名、「已有 / 需要」的记号、排不下时的滑动和翻页 | 「加了几样材料」「烤好」 | ☐ |
| 3 | 主体大小：台面上的盘子和蛋糕够不够大、看不看得出变化 | 「加了几样材料」「烤好」「加了一点装饰」 | ☐ |
| 4 | 订单看不看得懂：气泡里的名字、星级、点单的话、每份甜品的小图 | 各视口的「刚进店」 | ☐ |
| 5 | 真实工具的位置：勺子和烤箱在台面右端（宽屏）还是柜身最下面一行（窄屏） | 5.1 对 5.2、5.4 | ☐ |
| 6 | 配色 | 全部 | ☐ |
| 7 | 人物比例 | 「刚进店」 | ☐ |
| 8 | 构图：墙、台面、柜身各占多少；是否接受现在 39–45% 的画面占比，还是要柜身更紧凑 / 可收起 | 第 6 节的表 | ☐ |
| 9 | 小屏 360×740 和手机 390×844 要不要再往「一屏」里挤 | 5.2、5.3、第 8 节 4–5 | ☐ |

**V1 确认之后才做**（现在都没开始）：R1-B 用原版规则驱动新厨房并接入真实的 `bakery.ts`；R1-C 完整营业循环（来客、三档星级、专门的收银画面、奖励结算）；R1-D 回归测试和验收门禁。V3 确认之前不开始 R2 和其它场景。
