---
name: phaser-game-dev
description: Implement or change xiaowang game-next Phaser engine code - scenes and their lifecycle and cleanup (SceneScope), resource loading, unified coordinates and pointer mapping, portrait and landscape layout, single GameApp, and the domain and view dependency rules from docs/9 §11.2–11.3. Use for 新场景, scene, SceneScope, 交互, 拖拽, 动画, tween, 坐标换算, 横竖屏, Phaser, 引擎.
---

# Phaser 场景与引擎开发（game-next）

规则来自 docs/9 §2.3、§11.2–11.3、§11.8；有冲突以 docs/9 为准。

## 现状

已有的引擎代码只有环境自检用的骨架：`src/app/GameApp.ts`（单例）、`src/engine/config.ts`（尺寸与渲染器配置）、`src/engine/scenes/BootScene.ts`（占位场景）。`SceneScope`、`SceneRegistry`、`CoordinateMapper`、`AssetRegistry`、`AudioService` 等尚未实现（P0-R 第 2 项）。实现它们之前，新场景至少要在自己的 SHUTDOWN 里注销登记过的事件、timer、tween，并用 game-playtest 反复进出验证。

## 动手前

1. 读 docs/9 对应章节和 AGENTS.md，确认改动落在哪一层：`domain`、`app`、`engine`、`ui`、`storage`。
2. 先看现有写法并复用，不在场景里另起一套随机、存档、金币、技能、弹窗或坐标换算。

## 必守规则

- **单例**：整页只有一个 `Phaser.Game`（`GameApp.mount`）。不为每个活动各建 Game；单个世界场景处于激活状态。
- **依赖方向**：`domain/` 不 import Phaser、DOM、IndexedDB 或网络。视图只读快照、提交命令。`game.registry` 只放服务引用和展示快照，不做第二份存档。单测不 import Phaser。
- **生命周期**：用 SceneScope 登记订阅、timer、tween、pointer、音频 token，在 SHUTDOWN / DESTROY 时清理，并取消未完成的加载回调。
- **进场景的顺序**：先加载资源、恢复任务实例，再启动场景。加载失败时保留原场景并可重试；退出场景不隐式结算。
- **坐标**：横屏逻辑尺寸 960×640；竖屏预设 640×960，用 `scale.resize` 加布局重算，不能只靠 CSS 拉伸画布。指针用 `getWorldPoint` 或 `worldX` / `worldY` 换算，不混用 CSS 像素和设备像素。
- **输入**：触摸和鼠标只走一套 pointer 事件；提供点选替代拖拽和键盘操作；DOM 弹窗打开时暂停世界输入。
- **时间**：delta time 和 tween 不参与数学判定或奖励。
- **物理**：普通装修不引入 Arcade / Matter；角色按 waypoint 移动，逻辑网格负责碰撞，动画只是表现。
- **表现不发钱**：不得在 `tween.onComplete` 之类的表现回调里发币；结算一律走 domain 命令。
- **已知细节**：Phaser 在 `create()` 返回之后才把场景标记为激活。在 `create()` 里调用 `game.scene.getScenes(true)` 会得到空数组；需要「场景已激活」的信息时，等启动流程走完再读。

## 实现顺序

1. 纯 domain 规则和单测（`tests/unit/`，不 import Phaser）。
2. Phaser 适配层：只收集实际动作（拖到哪、选了几个、付了多少）；正确答案和提示级别由冻结的目标快照推导，UI 不传金额或 `independent` 标记。
3. DOM 可访问替代、断点恢复、难度与奖励验证。
4. 用 game-playtest 实际跑一遍，再跑 `npm run test:all`。

## 验收

- `npm run typecheck`、`npm test`、`npm run build`、`npm run test:e2e` 全部通过。
- WebGL 和 `?renderer=canvas` 都截图；横屏和竖屏都看过。
- 进出场景 20 次后，纹理、活动实例、订阅、tween、timer 的数量不持续增长。
