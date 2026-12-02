# E0 基线：三个已有版本的同视口对照

> 用途：给 E1 的美术方向和后面的 A/B/C 原型一个「现在是什么样」的参照。
> 只记录看到的事实，不评价哪个版本更好；最后一节的「提示」是待验证的假设，不是结论。
> 数字全部来自 `node scripts/capture-baseline.mjs`，原始数据在 [baseline/metrics.json](baseline/metrics.json)。

## 1. 记录了什么

| 项 | 值 |
|---|---|
| 记录时间 | 2026-12-01（本机时间 23:40 前后） |
| 分支 / 提交 | `main` @ `f8bbf933982ac0a3d3c5ba4a463a05a4ab868374`（docs: define experience-first gameplay prototype and playtest plan） |
| 工作树 | 采集时只有 `?? prototypes/`（本目录），三个已有工程无改动 |
| 原始单文件 HTML | 历史提交 `17ddd169b8c96f1704fa932c01879a31872aa2c3`（「new begin」）里的 `starlight_princess_dreamhouse.html`，blob `65a736e2…` |
| `game/`（P1） | 仓库内 `game/`，用其自带的 Vite 构建到系统临时目录 |
| `game-next/` | 仓库内 `game-next/`，同上；**截图和计时用正式构建** |

注意：仓库根目录现在的 `starlight_princess_dreamhouse.html` 是 `54d25c60…`，在历史提交之后被改过，**不是**原始版本，这次没有拿它当基线（计划 §5.1 的要求）。

## 2. 怎么跑的

- 命令：`cd prototypes && node scripts/capture-baseline.mjs`（约 3.5 分钟）。`--viewports=desktop`、`--versions=orig,game` 可只跑一部分；`--clean` 先清掉本脚本上次产出的截图；`--skip-build` 复用临时目录里的构建。
- 视口：桌面 1280×800（主对照）、手机竖屏 390×844、另看 360×740。手机视口带触摸模拟，`deviceScaleFactor = 1`（截图 1 像素 = 1 CSS 像素，方便量尺寸）。
- 浏览器：本机 Chrome 158 无头，Playwright 驱动。每个「版本 × 视口」是一个全新的隔离上下文，不碰真实浏览器数据；里面只有脚本现场建的测试角色和默认数值。
- 隔离：原始 HTML 用 `git show` 导出到 `%TEMP%\ai\20261201\xw-baseline\`；两个工程构建到同一临时目录；临时静态服务只绑 `127.0.0.1:4181–4184`。没有 checkout，没有改端口、启动脚本或 `package-lock.json`。
- 走法：像第一次玩的孩子那样，用真实点击从首屏走到「做完第一单、看到奖励」。game-next 画布上的建筑没有 DOM，位置取自一次**测试构建**的只读调试快照，再到正式构建里按位置点。
- 三个版本 × 三个视口共 9 轮全部跑通，没有中途中断，也没有截图失败。页面错误（`metrics.json` 每轮的 `errors`）：game/、game-next/ 全部为空；原始 HTML 每轮有 1–2 条 `Failed to load resource: 404`，该文件不引用任何外部资源，判断是浏览器自动请求站点图标 `/favicon.ico` 落空，不影响运行。

### 几个口径

- **世界 / 界面占屏**：首屏面积按 4px 网格采样。「世界」= 画场景的容器，「界面」= 面板、顶栏、按钮容器，两者重叠算界面，「其余」是背景。它量的是 DOM 容器，不是像素分割；两个 DOM 版本的「世界」是一张舞台卡片，不是通栏画面。
  - 原始 HTML：首页 `.castle-showcase` ｜ `.top-hud, .portal-card, .wardrobe-bar-card`；美妆 `.princess-stage-card` ｜ `.top-hud, .sub-tabs, .magic-order-card, .salon-panel-card`；甜品 `.bakery-stage-card` ｜ `.top-hud, .bakery-work-card`
  - game/：首页 无 ｜ `.profiles-hero, .profile-card`；美妆 `.salon-stage` ｜ `.top-hud, .tab-bar, .subject-chips, .wardrobe, .salon-actions .candy-btn`；甜品 `.bakery-stage` ｜ `.top-hud, .tab-bar, .bakery-work`
  - game-next/：世界 = 画布；界面 = `.xw-hud, .xw-dock, .xw-story-pill`，加当场的 `.xw-panel-task` 或 `.xw-modal-card`
- **完成一单的点击数**：原始 HTML 从「开店」算起，game/ 从「拿一个盘子」算起，game-next/ 从「点甜品屋」算起，都到奖励出现为止。订单是随机的，所以给范围并附本次题目。
- **反馈速度**：从点下去到页面文字第一次变化。只有画面变化、文字不变的点击量不到，所以另外记了「锁住不能操作的动画时长」。
- **首次有效操作前**：到做出第一个玩法内的动作（选一件衣物 / 放第一份食材）之前必须完成的点击。

## 3. 精选截图

都在 [baseline/](baseline/)，文件名是「版本-视口-序号-画面」。竖屏页面比一屏长时另附 `-full.jpg` 整页图。

| 画面 | 原始 HTML | game/（P1） | game-next/ |
|---|---|---|---|
| 首页（桌面） | [01-home](baseline/orig-desktop-01-home.png) | [01-profiles](baseline/game-desktop-01-profiles.png) | 首次：[01-first-wizard](baseline/next-desktop-01-first-wizard.png) ｜ 建号后：[02-town](baseline/next-desktop-02-town.png) ｜ 再打开：[10-reopen](baseline/next-desktop-10-reopen.png) |
| 建号 / 新手引导 | 无 | [02-create-step1](baseline/game-desktop-02-create-step1.png) ｜ [03-room-guide](baseline/game-desktop-03-room-guide.png) | [01-first-wizard](baseline/next-desktop-01-first-wizard.png) |
| 美妆（桌面） | [02-dressup](baseline/orig-desktop-02-dressup.png) | [04-salon](baseline/game-desktop-04-salon.png) | [08-salon](baseline/next-desktop-08-salon.png) ｜ [09-salon-taskboard](baseline/next-desktop-09-salon-taskboard.png) |
| 甜品（桌面） | [03-bakery](baseline/orig-desktop-03-bakery.png) ｜ [05-cashier](baseline/orig-desktop-05-cashier.png) | [05-bakery](baseline/game-desktop-05-bakery.png) ｜ [05-bakery-making](baseline/game-desktop-05-bakery-making.png) ｜ [06-serve-choice](baseline/game-desktop-06-serve-choice.png) ｜ [07-cashier](baseline/game-desktop-07-cashier.png) | [03-bakery](baseline/next-desktop-03-bakery.png) ｜ [04-offers](baseline/next-desktop-04-offers.png) ｜ [05-taskboard](baseline/next-desktop-05-taskboard.png) ｜ [06-after-submit](baseline/next-desktop-06-after-submit.png) |
| 奖励反馈（桌面） | [06-reward-a](baseline/orig-desktop-06-reward-a.png)（刚答对）｜ [06-reward-b](baseline/orig-desktop-06-reward-b.png) | [08-reward-b](baseline/game-desktop-08-reward-b.png) | [07-reward](baseline/next-desktop-07-reward.png) |
| 手机竖屏 390×844 | `orig-phone-*`：[首页](baseline/orig-phone-01-home.png) [美妆](baseline/orig-phone-02-dressup.png) [甜品](baseline/orig-phone-03-bakery.png) [收银](baseline/orig-phone-05-cashier.png) [奖励](baseline/orig-phone-06-reward-b.png) | `game-phone-*`：[首页](baseline/game-phone-01-profiles.png) [美妆](baseline/game-phone-04-salon.png) [甜品](baseline/game-phone-05-bakery.png) [奖励](baseline/game-phone-08-reward-b.png) | `next-phone-*`：[建号](baseline/next-phone-01-first-wizard.png) [小镇](baseline/next-phone-02-town.png) [甜品](baseline/next-phone-05-taskboard.png) [奖励](baseline/next-phone-07-reward.png) [美妆](baseline/next-phone-08-salon.png) |
| 另看 360×740 | `orig-small-*`（首页 / 美妆 / 甜品 / 奖励） | `game-small-*`（首页 / 美妆 / 甜品 / 奖励） | `next-small-*`（建号 / 小镇 / 甜品 / 奖励 / 美妆） |

## 4. 桌面 1280×800 观察

| 观察项 | 原始 HTML | game/（P1） | game-next/ |
|---|---|---|---|
| 首屏是什么 | 首页：城堡橱窗 + 两张入口卡 + 衣柜进度条 | 角色列表。第一次玩必须先建号 | 第一次玩直接是建号向导（第 1 步 / 共 7 步）；建过号再打开是选角色 |
| 第一屏入口数量 | 可点 10 个；进玩法的是 2 个（美妆「进入」、甜品「开店」），另有「自由装扮 & 商店」 | 3 个（开始创建我的角色 / 新建角色 / 导入存档） | 建号首屏：昵称输入、换一个名字、下一步。小镇首屏可点 18 个（建筑 11 + 底栏 3 + 提示 1 + 右侧 HUD 3），其中点了就能进去玩的是 3 个（小屋、衣帽间、甜品屋），其余 8 个是「建设中 / 还没开门」 |
| 首次有效操作前的点击 | 美妆 1 下；甜品 1 下 | **10 下**：建号 7 下（进向导 1 + 下一步 5 + 拿到钥匙 1）+ 关掉新手引导 1 + 小屋→小镇→店铺 2。甜品还要先「拿一个盘子」，到第一份食材是 11 下 | **10 下**：建号 7 下（下一步 6 + 完成 1）+ 点建筑 1 + 接委托 1 + 接单 1。已有角色时 4 下 |
| 世界 / 界面 / 其余 占首屏 | 首页 22% / 30% / 48%；美妆 18% / 37% / 45%；甜品 22% / 30% / 48%（进收银后界面 37%） | 首页 0% / 39% / 61%；美妆 17% / 55% / 28%；甜品 22% / 45% / 33% | 小镇 82% / 15% / 3%；甜品开着任务板 58% / 39% / 3%。弹出委托面板时界面 44%，结算弹窗时 37% |
| 完成一单的点击 | 三轮是 7–9 下，例如 7 下（进店 1 + 两份甜品 2 + 付钱 3 + 确认 1）；取决于几份甜品、要付几张钱 | 单份甜品的一单 12–14 下（做甜品 7 + 上菜选择 1 + 收银 4–6）；两份甜品的一单 20–22 下；选「直接端给客人」比收银少 4–5 下 | 三轮是 8–13 下，例如 13 下（进店到接单 3 + 放 8 个 + 做好了 + 交给客人）；要放的个数随题目变 |
| 反馈速度 | 文字反馈中位 50ms（32–145ms） | 中位 61ms（39–1785ms）。**搅拌、烘烤各锁住约 1.2–1.8 秒**不能操作（各轮 1.1–2.0 秒） | 中位 67ms（9–112ms）。没有长时间锁住的动画 |
| 人物 / 食物尺寸（CSS px） | 公主 290×372（橱窗里 250×318）；顾客是 118×118 的头像；甜品卡 179×130，食物图形约 40；衣物格 112×118 | 公主 290×363；顾客是 108×108 的头像；食材格 87×98；衣物格 112×122 | 公主约 250×560（画布里量的）；小熊顾客约 60×60；食材圈约 92（里面图形约 50）；候选按钮 101×85；「+ / −」48×48 |
| 语音和游戏物体的关系 | 浏览器系统朗读。「听客人点单」「再听一遍」是独立按钮，和哪件物品有关要靠孩子自己对照 | 预生成语音（`game/public` 下 492 个 mp3）+ 系统朗读兜底。同样是独立按钮；食材、衣物本身不出声 | 浏览器系统朗读。小喇叭在任务板里（64×64）；甜品屋的题目是文字加「+ / −」，声音和盘子里的东西分在两处 |
| 奖励长什么样 | 同一屏：表情粒子 + 「算对啦！获得 +12 金币 +1 星星」+ 顾客道谢 + 两个去向按钮，金币 25→37 | 弹窗「获得新贴纸！」（+6～8 星星币，+1 颗星星），点「太棒啦！」后又出现「下一位客人想接几星的单？」，金币 25→31～33 | 弹窗「完成啦！…+8 个星星币 / 小镇经验 +6 / 职业经验 +5」，三个按钮（再接一份 / 回小镇 / 留在这里），金币 25→33 |

## 5. 手机竖屏

| 观察项 | 原始 HTML 390×844 | game/（P1） 390×844 | game-next/ 390×844 |
|---|---|---|---|
| 页面高度 | 首页 1219、美妆 1382、甜品 1420（1.4–1.7 屏） | 首页 1036、小屋 943、美妆 2025、甜品 2188–2268（**2.4–2.7 屏**） | 正好一屏，不滚动。画布 390×585，从 y=129 开始 |
| 首屏能点到什么 | 7 个可点元素；「开店」在首屏之外 | 3 个 | 小镇 6 个 DOM 按钮 + 画布里的 11 个建筑 |
| 世界 / 界面 / 其余 | 首页 49% / 40% / 11%；美妆 48% / 34%；甜品 63% / 24% | 首页 0% / 91%；美妆首屏 52% / 39%；甜品首屏 63% / 23%——但食材格在 y≈1383，「做好啦」在 y≈2070，订单和操作之间隔着 1.5–2 屏 | 小镇 57% / 22% / 21%（画布外上下两条）；**任务板 374×269 盖在画布中间，世界只剩 26%，界面 53%**；委托面板 73%、结算弹窗 64% 是界面 |
| 人物 / 食物 | 公主 245×314；甜品卡 158×130 | 公主 290×363；食材格 107×98 | 公主约 160×300；「+ / −」48×48 |
| 一单的点击 | 9 下 | 20 下（两份甜品） | 12 下（放 7 个） |

360×740 趋势相同，数字略差：game-next 任务板 344×248，世界 26% / 界面 60%；原始 HTML 美妆首屏界面 69%；game/ 美妆和甜品各 2025 / 2245–2268 高。

## 6. 对 E1 / 原型的提示（假设，待原型验证）

1. **顾客不够「是画面核心」**：两个 DOM 版本的顾客是 108–118 的头像，game-next 的小熊只有约 60px 且会被任务板盖住。E1 的关键画面要把兔兔顾客做成大而近、有表情的主体。
2. **界面挤占世界**：game/ 美妆 55%、甜品 45% 是界面；竖屏下要滚 2.4–2.7 屏；game-next 竖屏开着任务板时世界只剩 26%。对应计划 §6.3 的 65% 目标：背景要给 UI 安全区留位置，竖屏不滚动，订单用气泡或小票而不是常驻大面板。
3. **进玩法太远**：两个新工程第一次都要 10 下才能做出第一个有效操作。原型的入口应该 1–2 下就到。
4. **锁定动画偏长**：game/ 的搅拌、烘烤各锁 1.2–2.0 秒。原型按 §7.1 控制在 150–600ms 且不阻断下一次有效输入。
5. **奖励分散**：game/ 是结算 + 贴纸弹窗 + 接单选择，game-next 是三选一的结算弹窗。原型把完成品、道谢、金币放在同一屏。
6. **声音和物体脱节**：三个版本的声音都挂在独立按钮上。原型让提示紧跟当前动作的物品。

## 7. 没做 / 不能下结论的

- 没有听声音：无头浏览器里没有核对朗读的内容、音量和音色，上面「语音」一行只根据代码里的实现方式和界面按钮来写。
- 没有真机：手机视口是 Chrome 的窗口模拟，不是真实手机；帧率、发热、手指遮挡都没测。
- 「首次有效操作前的点击」里，game/ 的「小屋→小镇→店铺 2 下」是按界面结构数的，脚本实际用 hash 跳转，没有真点。
- 首屏可交互时间（原始 HTML 约 150–190ms、game/ 约 180–200ms、game-next 约 720–760ms）是本机无头浏览器读本地磁盘的数字，只作参考，不代表真机或网络加载。
- 订单随机：每轮题目不同，点击数给的是范围加本次样本；`metrics.json` 里保留了每轮的题目和点击明细。
- 截图已转成 256 色 PNG 以减小体积（界面截图看不出差别）；尺寸数字来自 DOM 或在原始截图上加网格读出，画布内的人物、食物是约数。

## 8. 复现与自检

```powershell
cd prototypes
npm ci                      # 第一次
node scripts/capture-baseline.mjs            # 全量，约 3.5 分钟
node scripts/capture-baseline.mjs --viewports=desktop --versions=orig,game --skip-build
```

前提：本机装了 Chrome；`game/` 和 `game-next/` 已各自 `npm ci`（没装的话对应版本会被跳过并写明原因，脚本不代装）。本机有 ImageMagick（`magick`）时截图会自动瘦身，没有也不影响。

E0 自检（计划 §5）对应证据：

- 三个已有工程未改：`git status --short` 只有 `?? prototypes/` 和 `AGENTS.md`；根目录 HTML、两个启动脚本、两个 `package-lock.json` 都没有出现在改动里。
- 启动入口独立：见 [README](../README.md)；原型只有内存状态，不读写 `dreamtown` / `dreamtown-v2` 存档。
- 工具链没有新增未经批准的依赖：`prototypes/package-lock.json` 的 98 个包与 `game-next` 版本逐个一致，只少了 Phaser 相关的 3 个。
- 基线提交、截图完整：本文第 1、3 节。
- AGENTS.md 已加本轮计划入口。
