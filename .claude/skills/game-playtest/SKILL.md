---
name: game-playtest
description: Run and visually verify xiaowang game-next Phaser gameplay after UI, scene, input or asset changes - start the dev server, drive the real system Chrome with the Playwright CLI (DOM clicks, canvas coordinates, drag, keyboard, portrait), inspect screenshots, console and the read-only debug snapshot, then rerun the E2E suite. Use for 试玩, playtest, 截图, 看画面, 验证场景/交互/素材是否真的能用, game-playtest.
---

# 试玩并核对画面（game-next）

目标是确认「孩子实际会走的操作」在真实浏览器里可用，而不是只过类型检查。

## 流程

1. 读 docs/9 里这次改动对应的章节和 AGENTS.md 第 6 节，确定要验证什么：哪些场景、横屏和竖屏、WebGL 和 Canvas。
2. 起开发服务器（在 `game-next/` 里）：`npm run dev` → http://127.0.0.1:5173/ 。它只监听回环地址；端口被占时会直接报错，不要换端口硬跑。
3. 驱动浏览器。命令全部在 `game-next/` 里执行，前缀是 `npx playwright cli`：

   ```powershell
   npx playwright cli open http://127.0.0.1:5173/
   npx playwright cli snapshot                        # DOM 控件及其 ref
   npx playwright cli click e5                        # 点 DOM 控件
   npx playwright cli --raw eval "JSON.stringify(window.__xiaowangDebug)"   # 只读引擎快照
   npx playwright cli mousemove 340 480               # 画布上的点：先量 canvas 的屏幕位置再换算
   npx playwright cli mousedown
   npx playwright cli mouseup
   npx playwright cli resize 390 844                  # 竖屏
   npx playwright cli screenshot --filename=.playwright-cli/salon-portrait.png
   npx playwright cli console error
   npx playwright cli close
   ```

   - **Canvas 里的东西不在 DOM 树里**，`snapshot` 看不到。先用 `eval` 取 `#game-root canvas` 的 `getBoundingClientRect()`，按「游戏逻辑坐标 × (画布宽 / 960)」换算成页面坐标，再用鼠标命令；点击结果从调试快照的 `pointer` 读回来核对。
   - 拖拽用 `run-code` 一次完成 move → down → move → up，例如：

     ```powershell
     npx playwright cli --raw run-code "async page => { const r = await page.locator('#game-root canvas').evaluate(el => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }); await page.mouse.move(r.x + r.w * 0.25, r.y + r.h * 0.25); await page.mouse.down(); await page.mouse.move(r.x + r.w * 0.75, r.y + r.h * 0.75, { steps: 10 }); await page.mouse.up(); return JSON.stringify(await page.evaluate(() => window.__xiaowangDebug.pointer)); }"
     ```

   - 强制 Canvas 回退：地址加 `?renderer=canvas`。地址栏里带 `&` 时在 PowerShell 里用 `--%` 结束符。
   - CLI 的工作区是「向上找到的第一个含 `.playwright/` 的目录」，也就是 `game-next/`。从别处运行会落进全机器共用的会话桶，`close` 也找不到刚才的会话。
   - 不要经 `npm run` 转发 CLI 参数：npm 会吃掉 `--raw`、`--filename` 这类选项。
4. **实际查看截图**，不要只确认文件生成了。核对文字溢出、遮挡、缩放、颜色、可点区域。
5. 按改动类型走 [references/playtest-checklist.md](references/playtest-checklist.md)。
6. 收尾：`npx playwright cli close`，停掉开发服务器。
7. 回归：`npm run test:all`（单测、类型检查、正式构建、调试入口核对、端到端）。

## 本机注意（Windows 10 LTSC）

- 本机配置了 HTTP(S)_PROXY。Playwright CLI 不需要额外设置；端到端测试由 `playwright.config.ts` 自动把回环地址加入 `NO_PROXY`。
- 系统字体很旧：文本里默认以文本呈现的 emoji 后面要补变体选择符（U+FE0F），否则显示成黑白符号；部分新 emoji 没有字形，会显示成方框。截图里出现黑白符号或方框先想到这一点。
- 本机还装着 Edge 92，可以当旧内核替身，但 Playwright 驱动不了它。

## 规则

- 只操作真实界面：不直接改 IndexedDB 伪造完成，不调用内部函数代替点击。
- 浏览器是隔离的内存 profile、系统 Chrome，并且只允许访问 127.0.0.1 和 localhost（`game-next/.playwright/cli.config.json`）。不要 attach 用户真实浏览器，不访问无关网页，不上传截图。
- 自动截图和模拟触摸不等于真人、真机验收。

## 完成时汇报

执行了哪些命令、实际结果、截图路径、覆盖到的浏览器 / 渲染器 / 视口，以及哪些没有验证。
