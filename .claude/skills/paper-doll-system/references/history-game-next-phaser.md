# 历史：game-next（Phaser）的场景规则和纸娃娃

> 这是 2026-12-01 之前为 **game-next（Phaser 3.90）** 写的两份 Skill 原文：`phaser-game-dev` 和 `paper-doll-system`。
> game-next 已经冻结，原版 `game/` 是唯一的开发主线，**这里的规则不适用于原版**。
> 只在明确要动 game-next 时读；原版当前的装扮系统见上级目录的 `SKILL.md`。
> 依据的文档是 `docs/9`（game-next 技术架构与实施方案）和 `docs/12`（game-next 实现与验证）。
## 原 `phaser-game-dev`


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

## 原 `paper-doll-system`


# 纸娃娃系统（game-next）

规则来自 docs/9 §6.1、§10.3、§11.3；有冲突以 docs/9 为准。

## 现状

纸娃娃已经实现：`game-next/src/engine/actors/PaperDoll.ts` 按图层把帧叠起来，缺的帧画成写着 ID 的占位块。

- **数据**：`game-next/public/content/characters.json`。它是产物，源头是 `art-src/character/rig.json`（骨架、层序、锚点、每个槽位用哪个模板）加 `public/content/items.json`，由 `scripts/lib/character-spec.mjs` 组合生成。改数据改源头，然后 `npm run assets:build -- --rig-only`。
- **用法**：`new PaperDoll(scene, look, catalog, assets, { height })` 建一个；`placeFeetAt(x, y)` 把脚底放到某个位置；`setLook(look)` / `setSlot(slot, itemId)` 换装；`startBlinking(scope)`、`startBreathing(scope)` 加动作（登记在作用域上，重画或退出时自动停）。
- **帧名的约定**：身体 `char.body.<front|back>.<肤色>`、眼睛 `char.eyes.<颜色>`（闭眼是 `char.eyes.closed`）、嘴 `char.mouth.default`、影子 `char.fx.shadow`；可穿戴 `char.wear.<物品ID>`、妆容 `char.makeup.<物品ID>`；发型分前后两层，`char.hair.<back|front>.{style}.{color}`。
- **试穿和保存分开**：试穿只改纸娃娃上的 `look`（不提交命令）；确认之后才提交 `SetOutfit`。

`characters.json` 里每个部件的实际字段（和下面 docs/9 的示例表略有出入，以这里为准）：

| 字段 | 含义 |
|---|---|
| `id`、`itemId`、`slot` | 部件 ID（`part.<物品ID>`）、对应的物品、槽位 |
| `kind` | `hair`、`wear`、`makeup`，或者 `none`（「不戴」） |
| `rig` | 骨架版本 |
| `anchor` | 挂靠的锚点，例如 `headTop` |
| `layers` | 这个部件画在哪几个图层上（发型有 `backHair`、`frontHair` 两个） |
| `coverTags` | 这个部件遮住哪些部位 |
| `assetIds` | 用到的帧。发型部件的帧名带 `{style}` `{color}` 占位，运行时按当前发型和发色替换 |
| `styleKey` | 发型部件对应的样式名 |

## 数据

角色是统一模板：正面、1024×1536、透明背景、固定锚点和轮廓。manifest 里每个部件记录：

| 字段 | 含义 |
|---|---|
| `id`、`kind`、`slot` | 稳定 ID；类别（clothing、hair、accessory…）；槽位 |
| `rig` | 骨架版本，例如 `girl.v1` |
| `anchor` | 挂靠的锚点：`headTop`、`neck`、`waist`、`handL`、`handR`、`feet` |
| `layer`、`offset` | 层级序号；相对锚点的偏移 |
| `coverTags` | 这个部件遮住哪些部位 |
| `compatibleBodyIds` | 兼容的身体 |
| `assetId`、`price`、`words`、`themeTags` | 资源 ID、价格、点读单词、主题标签 |

docs/9 里的示例：

```json
{"id":"dress.starry.01","kind":"clothing","slot":"dress","price":30,"assetId":"wear.starry.01","rig":"girl.v1","layer":40,"anchor":"waist","offset":[0,0],"coverTags":["upperLeg"],"words":["dress","star","purple"],"themeTags":["starry"]}
```

## 规则

- **叠放顺序固定**（从后到前）：影子 → 后发 / 后翅 → 身体 → 腿鞋 → 服装 → 五官妆容 → 前发 → 帽饰 → 手持物 → 前景特效。层级是稳定的枚举加覆盖规则，不由数据任意重排。
- **遮挡**用 `coverTags` 控制，例如长裙遮腿、帽子遮住部分头发。
- **图集**打包时保留 `sourceSize` 和 trim 信息；不能拿裁剪后图块的中心当人物坐标。
- **存档**只存真实的 ItemId、颜色和 bodyId，不存纹理实例。肤色、发色先用人工确认的变体，少量 tint；不做每帧重新栅格化 SVG。
- **试穿**状态单独 clone，确认后才发 `SetOutfit`；预览不写库。未购买的商品可以预览，不能永久穿戴。
- **复用**：同一身体兼容所有服装，表情和配色独立出图层；新增衣服优先复用图层、配色参数、锚点和纹理图集，不每件新画一套完整人物。
- **委托**：给 NPC 用的玩家衣服不会被消耗；找不到不同槽位的目标时降低组合复杂度，不生成无解委托；试用件只在订单内有效，不进入仓库。
- **动作**（呼吸、眨眼、招手、转圈）用 Tween 和 Sprite 帧完成；表现回调不发奖励。

## 验收

- 同一个 seed 下截图比较所有已支持的部件组合：锚点、裁边、遮挡、边缘都正确。
- 横屏和竖屏各看一次，WebGL 和 Canvas 各一次。
- 刷新后已确认的装扮保持；没确认的预览在刷新后消失。
- 发型、裙装、饰品是用图层和配色组合出来的，数量达标不靠逐件出图（目标量见 docs/9 §6.1、§10.2）。
