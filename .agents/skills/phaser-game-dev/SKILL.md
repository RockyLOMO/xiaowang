---
name: phaser-game-dev
description: Implement or change xiaowang game-next Phaser engine code - scenes and their lifecycle and cleanup (SceneScope), resource loading, unified coordinates and pointer mapping, portrait and landscape layout, single GameApp, and the domain and view dependency rules from docs/9 §11.2–11.3. Use for 新场景, scene, SceneScope, 交互, 拖拽, 动画, tween, 坐标换算, 横竖屏, Phaser, 引擎.
---

# Phaser 场景与引擎开发（game-next）

规则来自 docs/9 §2.3、§11.2–11.3、§11.8；有冲突以 docs/9 为准。

## 现状

引擎已经实现（整体现状以 `game-next/README.md` 和 `docs/12` 为准）。写新场景、改交互时复用这些，不要另起一套：

| 要做的事 | 用哪个 |
|---|---|
| 新场景 | 继承 `src/engine/BaseScene.ts`：`create()` 第一行调用 `begin()`，画面画在 `render(layout)` 里。在 `src/engine/SceneRegistry.ts` 登记 key 和需要的素材包，再把场景类加进 `src/app/GameApp.ts` 的场景列表 |
| 只画在世界区域里 | `render(layout)` 的 `layout.world`。界面开关、转屏都会让世界区域变，然后整幅重画 |
| 清理 | `this.scope.own(disposer)`；事件 `this.scope.on(emitter, event, fn)` / `once` / `listen(domTarget, type, fn)`；延时 `after(ms, fn)`、`every(ms, fn)`；补间 `this.scope.tween(config)`。重画和退出场景时自动清理 |
| 换场景 | `this.svc.go(sceneId)`（`src/app/Router.ts`）：先加载素材，失败时留在原场景并给出重试 |
| 素材 | `addArt(this, assets, assetId, x, y, w, h)`（`src/engine/art.ts`）配 `fitArt` / `fitArtHeight`；缺素材时画出写着 ID 的占位块 |
| 角色 | `new PaperDoll(this, look, catalog, assets, { height })`、`placeFeetAt(x, y)`，见 paper-doll-system |
| 坐标 | 指针事件里的 `pointer.worldX / worldY` 是逻辑坐标；从页面坐标换算用 `this.screenToGame(clientX, clientY)`；可点东西的最小边长用 `this.minHitSize()` |
| 让测试能真实点击 | `this.markHit('building:home', x, y)` 登记画面上可点东西的位置；端到端测试用 `tapHit(page, 'building:home')` |
| 状态 | 只读 `this.svc.runtime.store.get().view`，提交命令用 `this.svc.runtime.dispatch({ type, ... })`。重画会丢掉场景对象上的东西，状态不要存在场景里 |

**画布和 DOM 的分工**（docs/9 §11.2，用户 2026-12-01 确认）：世界、角色、宠物、动画、可点对象在 Phaser 画布里；分类页签、可滚动的缩略图列表、任务板、结算、家长中心、弹窗在 DOM 面板里。不要用 Phaser 重画一大片列表——那是 DOM 做得好的事；也不要把 DOM 的任务板塞进画布——那是 DOM 面板该干的事。老 game 衣帽间的「右边一大片缩略图」在新版里就是 DOM 面板，不放进画布。

## 动手前

1. 读 docs/9 对应章节和 AGENTS.md，确认改动落在哪一层：`domain`、`app`、`engine`、`ui`、`storage`。
2. 先看现有写法并复用，不在场景里另起一套随机、存档、金币、技能、弹窗或坐标换算。

## 必守规则

- **单例**：整页只有一个 `Phaser.Game`（`GameApp.mount`）。不为每个活动各建 Game；单个世界场景处于激活状态。
- **依赖方向**：`domain/` 不 import Phaser、DOM、IndexedDB 或网络。视图只读快照、提交命令。`game.registry` 只放服务引用和展示快照，不做第二份存档。单测不 import Phaser。
- **生命周期**：用 SceneScope 登记订阅、timer、tween、pointer、音频 token，在 SHUTDOWN / DESTROY 时清理，并取消未完成的加载回调。
- **进场景的顺序**：先加载资源、恢复任务实例，再启动场景。加载失败时保留原场景并可重试；退出场景不隐式结算。
- **坐标**：横屏逻辑尺寸 960×640；竖屏预设 640×960，用 `scale.setGameSize` 加布局重算，不能只靠 CSS 拉伸画布。指针用 `getWorldPoint` 或 `worldX` / `worldY` 换算，不混用 CSS 像素和设备像素。
- **输入**：触摸和鼠标只走一套 pointer 事件；提供点选替代拖拽和键盘操作；DOM 弹窗打开时暂停世界输入。
- **时间**：delta time 和 tween 不参与数学判定或奖励。
- **物理**：普通装修不引入 Arcade / Matter；角色按 waypoint 移动，逻辑网格负责碰撞，动画只是表现。
- **表现不发钱**：不得在 `tween.onComplete` 之类的表现回调里发币；结算一律走 domain 命令。
- **已知细节**：
  - Phaser 在 `create()` 返回之后才把场景标记为激活。在 `create()` 里调用 `game.scene.getScenes(true)` 会得到空数组；需要「场景已激活」的信息时，等启动流程走完再读。
  - 场景的事件源要等场景启动之后才存在，构造函数里拿不到。所以 `SceneScope` 是在 `init()` 里创建的（`BaseScene` 已经处理好，子类不要覆盖 `init()`）。
  - 换预设（横屏 ↔ 竖屏）要用 `scale.setGameSize()`。`scale.resize()` 只改逻辑尺寸，FIT 模式下画布在屏幕上的大小不会跟着变。
  - 重画是「销毁整个图层和作用域，再 `render()`」。场景在重画之间要保留的少量界面状态（例如精品店选中的分类）放在场景字段里，其余都从只读快照里取。
  - 场景里的 DOM 面板、操作栏要通过 `this.scope.own(ui.showPanel(...))` / `ui.showDock(...)` 登记，这样重画或退出时它们会被收起。

## 实现顺序

1. 纯 domain 规则和单测（`tests/unit/`，不 import Phaser）。
2. Phaser 适配层：只收集实际动作（拖到哪、选了几个、付了多少）；正确答案和提示级别由冻结的目标快照推导，UI 不传金额或 `independent` 标记。
3. DOM 可访问替代、断点恢复、难度与奖励验证。
4. 用 game-playtest 实际跑一遍，再跑 `npm run test:all`。

## 验收

- `npm run typecheck`、`npm test`、`npm run build`、`npm run test:e2e` 全部通过。
- WebGL 和 `?renderer=canvas` 都截图；横屏和竖屏都看过。
- 进出场景 20 次后，纹理、活动实例、订阅、tween、timer 的数量不持续增长。
