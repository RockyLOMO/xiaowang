---
name: game-ui-design
description: Design, build or review the UI of the current xiaowang game/ (DOM + inline SVG + CSS, no canvas split) - button variant semantics and selected state, bilingual labels, modals and toast placement, 48px touch targets, the desktop zero-page-scroll layout and the breakpoints that actually exist, reduced motion and old-engine fallbacks. Use for UI、界面、布局、弹窗、modal、按钮样式、选中态、双语标签、Toast、滚动条、触控热区、可访问性、响应式、game-ui-design.
---

# UI 与可访问交互（原版 game/）

## 1. 适用对象

当前唯一在开发的原版 `game/`：界面全部是 DOM + 行内 SVG + CSS，样式在 `game/src/styles/base.css` 与 `game/src/styles/scenes.css`，控件在 `game/src/ui/dom.ts`、`feedback.ts`、`kit.ts`、`bilingual.ts`。`game-next/`（Phaser）、`game-s1/`、`prototypes/` 已冻结，本 Skill 不适用于它们。

## 2. 什么时候用 / 不该用

- **用**：改 `game/src/styles/*.css`、`game/src/ui/*`、各 `game/src/scenes/*` 与 `game/src/activities/*` 的界面结构、按钮、弹窗、Toast、双语标签、布局与断点、触控热区、键盘操作与动效。
- **不用**：新素材、语音、清单 → `game-asset-pipeline`；角色与换装 → `paper-doll-system`；题目、难度、奖励 → `educational-content`；玩法规则与存档 → `game/src/core/`；只想在浏览器里点一遍看画面 → `game-playtest`。

## 3. 先读哪里

- `../../../docs/game/22-UI排版滚动条清零与交互细节专项修整方案.md` §1.1–§1.3（按钮语义、桌面零整页滚动、浮层与 Toast）
- `../../../docs/game/22-UI排版滚动条与交互细节修整验证.md`（实测口径与剩余项）
- `../../../docs/game/25-PC游戏舞台与沉浸式学习交互改造方案.md`、`../../../docs/game/26-PC游戏舞台与沉浸式交互实现与验证.md`
- `../../../docs/game/27-待实现事项与未验证清单.md`、`../../../AGENTS.md` §2
- 历史 Phaser 的 DOM / Canvas 分工见 `docs/game-next/9-Phaser技术架构与完整玩法实施方案.md`，只作历史参考。

## 4. 最小工作流

1. **找入口**：元素用 `h(tag, props, ...children)`（`ui/dom.ts`）；按钮 `candyBtn(label, variant, onClick, extra)`、弹窗 `openModal()`、轻提示 `toast()` 都在 `ui/feedback.ts`；跨场景组件（页签、角色舞台、心愿板、对话、奖励展示）在 `ui/kit.ts`。
2. **按钮语义**（docs 22 §1.1）：`pink` = 当前选中，或这一组里唯一的主行动；`cream` = 常规与次要；`purple` = 语音 / 听力或宠物互动；`gold` = 购买、奖励；`mint` = 只用于明确的完成态。选中态用 `variant='pink'` + `aria-pressed="true"`（活动弹窗用 `activities/playPanel.ts` 的 `toggle()` / `levels()`），**不要用 `disabled` 表示「已选中」**，`disabled` 只留给真正不能点的时候。
3. **双语**：`bilingual(en, zh, game.s.settings.languageMode)`（`ui/bilingual.ts`），场景里常见本地 `label(en, zh)` 包装。它返回节点，只能当 `h()` 的子节点；不要把节点插进模板字符串，SVG 字符串用 `svgNode()` / `svgSpan()`。
4. **弹窗**：`openModal({ title | titleContent, closeContent, content, actions, closable, className, kind })`。`.modal-header` 与 `.modal-actions` 是 `flex-shrink: 0`，只有 `.modal-body` 自己滚动；同一时刻只留一层可见弹窗，临时收起用 `.modal-backdrop.is-under`（见 `activities/roomEditor.ts`）。
5. **Toast**：位置由 `toast()` 自己算——顶部栏左右两组之间放得下就放进那一行，否则贴在顶部栏正下方；不要手改 `.toast-pill` 的 `top`，也不要把轻提示当弹窗用（`kind: 'gentle'` 会开一个「提示」弹窗）。
6. **布局**：桌面 `@media (min-width: 1100px)` 下 `.app-shell[data-game-scene]`（家长中心除外）锁定 `height: 100dvh; overflow: hidden`，长列表在自己的容器里滚，一屏最多一个纵向滚动区域。断点只用 CSS 里已经有的 1100 / 900 / 680 / 560 / 520 和 `(min-width: 1100px) and (max-height: 700px)`。
7. **触控与旧内核**：热区用 `--touch: 48px`；`dvh`、`cqw` / `cqh` 必须保留前面那条 `vh` 写法作回退（本机 Edge 92 不支持容器查询单位）；默认按文本呈现的 emoji 后面补 U+FE0F；动效同时受系统「减少动效」和家长的 `settings.motion` 控制。

## 5. 真实验收

- 在 `game/` 里跑 `npm run test:e2e -- tests/e2e/22-ui-polish.spec.ts`：1280×600 / 1366×650 / 1366×768 / 1600×900 逐屏量文档级横向与纵向溢出、每个可滚动区域的横向溢出、纵向滚动区域数量、活动弹窗是否完全不滚、是否只有一层可见弹窗、Toast 位置、家具目录翻页按钮是否完整；另有 390×844 的找物房间用例。
- `tests/e2e/06-deploy-layout.spec.ts`：根目录与 `/xiaowang/` 两种部署、七种屏幕、键盘操作、系统「减少动效」。
- 新增或改动控件时，在对应 spec 里加 `expectTouchTargets`、`expectNoHorizontalScroll`、`expectModalsFit`、`expectHealthyPage`（内含 `expectNoRawSvgText`、`expectUniqueIds`），都来自 `tests/e2e/helpers.ts`。
- `npm run typecheck` 只是前置条件；可见改动还要在浏览器里实际点一遍并真的打开截图看（`game-playtest`，或仓库根目录的 `node tools/playwright/browser.mjs run --session <名字> <命令>`）。

## 6. 失败出口

| 现象 | 怎么定位 | 报告什么 |
| --- | --- | --- |
| 页面出现 `[object …]` 或 SVG 源码文字 | 节点被拼进字符串，或 SVG 字符串被当成 `h()` 的子节点 | `expectNoRawSvgText` 抓到的文本片段 |
| 元素 id 重复 | 同一份 SVG 一页渲染多次、`defs` id 没加实例后缀（`renderers/uid.ts` 的 `scopeIds()`；角色渲染器自带 `ch<n>` 前缀） | `expectUniqueIds` 列出的 `id×次数` |
| 弹窗底部按钮被裁掉或被盖住 | 内容过长挤掉页脚；确认 `.modal-body` 是唯一滚动区 | `expectModalsFit` 给出的弹窗名与上下 / 左右数值 |
| 桌面出现整页滚动或两个纵向滚动条 | 看 `docs/game/22-ui-polish-playtest/metrics-*.json` 里是哪个 `tag.class` 在滚 | 视口 + 该条目的 `x` / `y` 溢出值 |
| 热区小于 48px | 控件实际尺寸对照 `--touch` | `expectTouchTargets` 打印的 `tag.class 宽×高 "标签"` |
| 旧内核错位或白屏 | 去掉过 `vh` 回退，或用了 Edge 92 没有的 CSS | `npm run test:old-engine` 的最后一行与截图目录 |

## 7. 报告格式

```text
改动：<文件 / 组件>
命令：<实际执行的命令与退出码>
实测：<视口 + 关键读数：溢出、滚动区域数量、热区>
截图：<路径 + 是否真的打开看过>
未验证：<项 + 原因>
```
