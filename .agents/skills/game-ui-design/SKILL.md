---
name: game-ui-design
description: Design, build or review xiaowang game-next UI - picture-book visual style, what lives in DOM versus canvas, 48px touch targets measured on screen, landscape and portrait layout, focus and modal behaviour, reduced motion and accessibility, and the child-safety rules, per docs/9 §10.3, §11.2, §11.7 and §15. Use for UI, 界面, HUD, 布局, 弹窗, modal, 商店列表, 家长中心, 可访问性, 触控热区, 横竖屏, game-ui-design.
---

# UI 与可访问交互（game-next）

规则来自 docs/9 §10.3（美术方向）、§11.2（布局与输入）、§11.7（声音、对话与无障碍）、§15（儿童体验）；有冲突以 docs/9 为准。

## 分工

- **Canvas / WebGL**：世界、角色、宠物、动画、交互对象、地图和大部分游戏活动。
- **DOM / CSS**：可滚动的列表（商店）、家长设置、输入框、说明、对话文字、可访问的操作面板。用原生 DOM、CSS variables、统一的 modal 和可访问按钮；不引入 React / Vue 和大型状态管理库。
- DOM 弹窗打开时暂停世界输入，避免点击穿透。

## 必守规则

- 绘本风、柔和明亮的梦幻小镇。色板、线宽、光照、角色比例、字号统一；视觉手册建立后在这里补链接。
- **触控目标**在屏幕上的实际 CSS 尺寸不小于 48px，不因 Phaser 的 FIT 缩放变小。量的是屏幕上的大小，不是游戏逻辑坐标。
- 横屏 960×640，竖屏 640×960。窄屏时 HUD 在下方，宽屏时在右侧。旋转屏幕不丢未完成的任务。
- 每个拖拽都有点选替代；支持键盘操作、可读文本、焦点陷阱和关闭按钮。
- 不只靠颜色传达信息；支持减少动态效果、暂停、手动选择难度、静音。
- 文本一律用 `textContent` 或安全节点；不 `eval`，不把外部数据拼进 `innerHTML`。对话只允许白名单里的节点和命令。
- **emoji**：默认以文本呈现的字符后面补变体选择符（U+FE0F），否则在旧字体上显示成黑白符号。优先用自带的 SVG 图标。
- 不做：广告、真实充值、抽奖、排行榜、强制签到、体力等待、限时失败、闪烁诱导消费。

## 验收

- 横屏和竖屏各截图并实际查看。
- 量一遍所有可点控件在屏幕上的热区，不小于 48px。旧工程 `game/tests/e2e/helpers.ts` 里的 `expectTouchTargets` 可以参考着迁移过来。
- 只用键盘把主要流程走一遍；弹窗打开时点画布不应穿透。
- 窗口缩放、DPR 为 2 和 3 时文字不溢出、不被裁切。
