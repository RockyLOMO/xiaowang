# Playwright CLI 命令速查（1.65.1）

全部经包装层执行（仓库根目录）：

```powershell
node tools/playwright/browser.mjs run --session <名字> <命令> [参数]
node tools/playwright/browser.mjs list        # 当前会话
node tools/playwright/browser.mjs check       # 自检：版本、浏览器、CLI 往返、网络约束、双会话、代理绕过
```

包装层允许的命令（子命令以已安装版本的 `npx playwright cli --help` 为准）：

| 用途 | 命令 |
| --- | --- |
| 打开 / 关闭 | `open [url]`、`close` |
| 导航 | `goto <url>`、`reload`、`go-back`、`go-forward` |
| 读页面 | `snapshot [目标]`、`find <文字>`、`eval <表达式> [目标]` |
| 点按和输入 | `click <目标>`、`dblclick`、`fill <目标> <文字>`、`type <文字>`、`press <键>`、`keydown` / `keyup`、`select <目标> <值>`、`check` / `uncheck`、`hover` |
| 拖拽和坐标 | `drag <起点> <终点>`、`mousemove <x> <y>`、`mousedown` / `mouseup`、`mousewheel <dx> <dy>` |
| 视口 | `resize <宽> <高>` |
| 存图 | `screenshot [目标] --filename=<路径>` |
| 诊断 | `console [error\|warning]`、`requests`、`run-code --filename=<文件>` |
| 弹窗 | `dialog-accept [文字]`、`dialog-dismiss` |
| 网络拦截 | `route <模式> --status=404`、`route-list`、`unroute` |
| 页签 | `tab-list`、`tab-new [url]`、`tab-select <序号>`、`tab-close [序号]` |
| 只读存储 | `localstorage-list` / `localstorage-get`、`cookie-list` / `cookie-get` |

不允许：`attach`（不 attach 用户浏览器）、`--persistent` / `--profile`（不用持久化 profile）、`state-load` / `state-save` 和写存储的命令、外网地址。

## 目标怎么写

- 默认用快照里的 ref：`click e15`。页面重绘后 ref 会变，重新 `snapshot`。
- 也可以直接写选择器：`click "#main > button.submit"`、`click "getByRole('button', { name: '提交' })"`、`click "getByTestId('submit')"`。
- `eval` 可以带目标：`eval "el => el.textContent" e5`。

## 快照

- 每条命令执行后，CLI 会把页面快照存成文件（默认在当前目录的 `.playwright-cli/`，已被 git 忽略），并在输出里给链接。
- `snapshot --filename=<路径>` 指定文件；`snapshot --depth=4` 只要前几层；`snapshot --boxes` 带每个元素的包围盒；`find "文字"` 在大快照里搜索，只返回匹配处和上下文。
- 快照是 DOM 的可访问性树：画布里的东西看不到，要用 `eval` 量位置。

## 会话

- `-s=<名字>`（包装层强制带）隔离 cookies、localStorage、IndexedDB、缓存和页签。
- 无头会话一小时没有命令会自己退出，之后的命令会报「浏览器没开」，重新 `open` 即可。
- 只关自己的会话：`run --session <名字> close`。

## PowerShell 注意

- 地址里有 `&` 时 PowerShell 会把它当命令分隔符：用 `--%` 结束符，例如 `node tools/playwright/browser.mjs --% run --session x goto "http://127.0.0.1:4179/?a=1&b=2"`。
- 不要经 `npm run` 转发 CLI 参数：npm 会吃掉 `--filename` 这类选项。
- `--raw`（去掉页面状态和生成代码，只留结果）由 CLI 自己支持；包装层原样透传，可以写成 `run --session <名字> --raw eval "…"`。
