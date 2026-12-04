---
name: browser-playtest
description: Drive a real browser against a local page with the repo-root Playwright CLI - open, snapshot, real click, drag, type, resize, screenshot, console and failed requests, then close only your own session. Use for 浏览器验证, 打开页面, 截图, 点一下, 拖拽, 控制台报错, 看看页面实际长什么样, browser-playtest, and before game-playtest when verifying a game change.
---

# 浏览器实测（通用）

目标：用仓库根目录那一份 Playwright 驱动真实的系统 Chrome，在本机页面上做真实操作，并把快照、截图、控制台和失败请求拿到手。
这里只讲通用部分；游戏里的角色、存档、奖励、触摸怎么验，见 `game-playtest`。

## 什么时候用

- 改了看得见的东西，要确认页面真的能用：点得到、拖得动、布局没坏、控制台没报错。
- 写端到端用例之前，先手工走一遍。
- 不该用：类型检查或单测就能确认的改动；需要真机、WebKit 或旧内核的验收（那些另有命令，不能用这里的模拟代替）。

## 规则

- 一律经仓库根目录的 `node tools/playwright/browser.mjs run --session <名字> <命令> [参数]`。它固定用根目录的 Playwright、强制带会话名、只允许 127.0.0.1 / localhost，拒绝 attach 用户浏览器、持久化 profile 和改写浏览器存储的命令。
- 会话名按「工程-任务」起，例如 `game-ui-1204`。收尾只关自己的会话（`… run --session <名字> close`），不用 `close-all` / `kill-all`，那会关掉别的 Agent 或用户的会话。
- 只操作真实界面：不改 localStorage / IndexedDB 伪造结果，不调业务内部函数代替点击。
- 截图要真的打开看。没有看图能力时只做 DOM / 尺寸断言，并在汇报里写「视觉验收未完成」。
- 本机配置了 HTTP(S)_PROXY：端到端测试由公共配置把回环地址写进 `NO_PROXY`；自己写 Node 脚本访问本机服务时也要设 `NO_PROXY=127.0.0.1,localhost`（Node 24 还要 `NODE_USE_ENV_PROXY=1` 才会读代理变量）。

## 最小工作流

1. 起服务，只监听回环地址。端口被占就换一个，不要静默连到别人的服务。
2. `node tools/playwright/browser.mjs run --session <名字> open http://127.0.0.1:<端口>/`
3. `… snapshot` 拿控件 ref；`… click e12`、`… fill e3 "文字"`、`… press Enter`。拖拽用 `… drag <起点> <终点>`；画布或 SVG 上的点先用 `… eval "el => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height] }" <选择器>` 量出位置，再 `mousemove` / `mousedown` / `mouseup`。
4. `… resize 390 844` 换视口；`… screenshot --filename=<路径>` 存图；`… console`、`… requests` 查错误。
5. 复杂操作写成 `async page => { … }`，存到 `%TEMP%\ai\<日期>\<任务>\*.js`，用 `… run-code --filename=<文件>` 跑；不要把长脚本塞进命令行（引号会被截断）。
6. 收尾：`… run --session <名字> close`，停掉自己起的服务。

命令清单、快照、会话和 PowerShell 的参数陷阱见 [references/cli-commands.md](references/cli-commands.md)。

## 真实验收

- 每一步都有证据：快照里的状态、`eval` 的返回值、截图路径。
- 桌面视口和目标视口各走一遍。触摸用 `open --mobile`，或端到端用例里的 `hasTouch`；两者都是模拟，不等于真机。
- 控制台 error 和失败请求为 0；页面上没有 `[object Object]` 之类漏出来的节点。

## 失败出口

- `open` 超时：先 `curl.exe --noproxy "*" http://127.0.0.1:<端口>/` 确认服务自己能应答。服务起了但不回数据，多半是工作目录不对或代理没绕过。
- 「找不到元素」：重新 `snapshot` 拿最新 ref，页面重绘后旧 ref 会失效。优先用 `getByRole('button', { name: '…' })`。
- 点到了别的元素：`snapshot --boxes` 看谁盖在上面。
- 报「不允许的命令 / 只允许访问本机回环地址」：这是包装层在拦，不要绕过，换做法。
- 工具自己的问题（会话、守护进程、浏览器启动）和产品缺陷分开记。

## 报告格式

```
目标 / 会话名 / 浏览器版本：
执行的命令：
结果（关键输出、截图路径）：
已验证 / 未验证：
```
