---
name: game-playtest
description: Run and visually verify the current xiaowang game/ (DOM, inline SVG, CSS, IndexedDB saves) after UI, scene, activity, save, reward, voice or asset changes - start the dev or static server, drive real Chrome with the root Playwright CLI (browser-playtest), create a character, play the changed flow with real clicks and drags, check saves, rewards, bilingual labels, voice requests and touch, then rerun the regression suite. Use for 试玩, playtest, 截图, 看画面, 验证场景/交互/存档/奖励/语音/触摸是否真的能用, game-playtest.
---

# 试玩并核对画面（原版 game/）

目标是确认「孩子实际会走的操作」在真实浏览器里可用，而不是只过类型检查。
怎么驱动浏览器先读 `browser-playtest`；这里只讲游戏里要验什么。

## 什么时候用

- 每次改了看得见的东西，或会影响存档、奖励、语音的代码之后。
- 不该用：纯规则改动（`npm test` 足够）；要真机或旧内核的验收（见「旧内核」，那是另一条命令）。

## 先读哪里

- `AGENTS.md` 第 2、4、6 节；`docs/game/README.md`（状态表）和 `docs/game/27-待实现事项与未验证清单.md`。
- 这次改动对应的方案 / 验证文档（`docs/game/01`–`04`、`17`–`20`、`22`、`25`、`26`）。
- 端到端助手 `game/tests/e2e/helpers.ts`：`openApp`、`createCharacter`、`dismissGuide`、`gotoScene`、`readSave`、`saveUntil`、`expectHealthyPage`、`expectTouchTargets`、`expectNoHorizontalScroll`、`expectModalsFit`。

## 最小工作流

1. 起服务（在 `game/` 里）：

   - 开发：`npm run dev` → http://127.0.0.1:5173/
   - 按真实部署验：`npm run build`，再 `node tests/e2e/static-server.mjs 4179` → http://127.0.0.1:4179/xiaowang/ （根路径 http://127.0.0.1:4179/ 也行，用来验相对路径）

   端口被占就换一个（端到端用 `E2E_PORT`），不要静默连到别人的服务。

2. 打开页面先到角色选择（`.profiles`）。新角色走 6 步创建向导（`开始创建我的角色`，一路 `下一步 →`），进小屋后按 Esc 关掉向导。
3. 场景是 Hash 路由：`#/home`、`#/town`、`#/bakery`、`#/salon`、`#/english`、`#/garden`、`#/shop`、`#/album`。还没开放的场景会退回小镇并弹「提示」（精品店要完成新手故事；花园要先去美妆间和甜品屋）。
4. 用真实的点击、拖拽、键盘走这次改动的流程。界面全是 DOM + 内联 SVG：`snapshot` 看得到所有控件，优先按角色和可访问名称定位；拖家具这类 SVG 拖拽先量 `getBoundingClientRect()`，再用鼠标命令。
5. 看结果：截图要实际打开看（文字裁切、遮挡、比例、热区、双语）；`console` 和 `requests` 没有错误；刷新后进度还在。
6. 回归：`npm run test:all`（单测 + 端到端）。公共布局改动另跑 `22-ui-polish.spec.ts`（四个桌面视口的滚动条和溢出）和 `06-deploy-layout.spec.ts`（各种屏幕）。
7. 收尾：关掉自己的会话，停掉自己起的服务。

## 最容易漏掉的几条

- **奖励**：重复点击、刷新、退出再进，金币和星星不重复发、不为负。
- **存档**：刷新、关页再开能恢复；两个角色互不影响；导入旧档是显式操作，不覆盖原档。
- **语音**：听不到声音，只能验「请求了哪段音频 / 哪句系统朗读」；人耳试听没做就要写明。
- **触摸**：`hasTouch` 模拟（端到端 `07-touch.spec.ts`）或 CLI 的 `open --mobile`，热区不小于 48px；模拟不等于真机。
- **桌面**：1100px 以上没有整页滚动，每屏最多一个纵向滚动区域，没有横向滚动条。

按改动类型的完整清单见 [references/playtest-checklist.md](references/playtest-checklist.md)。

## 规则

- 只操作真实界面：不直接改 IndexedDB 伪造完成，不调内部函数代替点击，不碰用户真实存档。
- 浏览器是隔离的内存 profile、系统 Chrome，只允许 127.0.0.1 和 localhost（根目录 `.playwright/cli.config.json`）。
- 端到端跑过不等于画面对：用例只断言它写了的东西。动过的界面要截图并实际看。
- 发现的问题：产品缺陷改产品代码，并补一条端到端用例；只有用例固化了修复前的行为时才改用例，并在汇报里写清改了哪条、为什么。

## 旧内核

`npm run test:old-engine` 用本机 Edge 92 走第一轮流程（默认端口 4181）。脚本里对个别控件用了 DOM click 特例（不经过 Playwright 的可见性检查），那是兼容烟测；它不能替代上面用现代浏览器做的真实点击验收。

## 失败出口

- 页面停在角色选择或来回跳转：看 `console`，多半是资源或内容 JSON 没加载出来。
- 点不到：被弹窗层盖住了，用 `snapshot --boxes` 看谁在上面。
- 改完布局出现滚动条：跑 `22-ui-polish.spec.ts`，它会报是哪一屏、哪个容器。
- 工具自己的问题（会话、服务、代理）和产品缺陷分开记。

## 报告格式

```
改动：
执行的命令：
结果（数字 / 输出 / 截图路径）：
已验证 / 未验证 / 仍是占位：
```
