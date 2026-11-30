# game-next

《苏小莓的梦幻小镇》的新工程：Phaser 3.90 + TypeScript + Vite，纯静态 Web。按 `../docs/9-Phaser技术架构与完整玩法实施方案.md` 实施。

## 现状

**这里只有环境骨架，没有任何玩法。**

- 已有：构建、类型检查、单测、端到端测试的完整流水线；一个占位场景 `BootScene`；只读调试桥；素材工具的 Python 环境。
- 已验证：锁定的工具链在本机（Windows 10 + Chrome 158）上能跑通，WebGL 和 Canvas 两种渲染都能出画面。
- 没有做：P0-R 的任何内容（场景流程、SceneScope、素材管线、纸娃娃、存档、题目、结算）。
- `idb` 已经锁定，但代码里还没有用到。

全仓库的约束和命令见 `../AGENTS.md`。

## 命令

| 命令 | 作用 |
|---|---|
| `npm ci` | 按 lockfile 安装 |
| `npm run dev` | 开发服务器 http://127.0.0.1:5173/ |
| `npx playwright cli <子命令>` | 试玩用的浏览器 CLI |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest 单测 |
| `npm run build` | 类型检查加正式构建，输出 `dist/` |
| `npm run test:e2e` | 正式构建、核对调试入口、测试构建、端到端测试 |
| `npm run test:all` | 全部 |
| `cd tools; uv sync --locked` | 素材工具的 Python 环境（Pillow 13.0.0，Python 3.12） |

地址栏参数：`?renderer=canvas` 强制 Canvas 回退，`?renderer=webgl` 强制 WebGL，不带参数时自动选择。

## 目录

```
src/
  main.ts                 入口：挂载唯一的 GameApp
  env.d.ts                vite/client 类型和调试桥开关的类型
  app/GameApp.ts          单例，持有唯一的 Phaser.Game
  app/debugSnapshot.ts    只读调试快照 window.__xiaowangDebug
  engine/config.ts        逻辑尺寸、渲染器选择、Game 配置
  engine/scenes/BootScene.ts   占位场景（P0-R 实现正式流程后替换）
  styles/main.css
tests/
  unit/                   Vitest 单测（不 import Phaser）
  e2e/                    Playwright 端到端测试和静态服务器
scripts/check-dist.mjs    核对正式构建里没有调试入口
tools/                    素材工具的 Python 环境（pyproject.toml + uv.lock）
.playwright/cli.config.json   Playwright CLI 配置：系统 Chrome，只允许访问本机
```

docs/9 §11.1 列出的其它目录（`domain/`、`storage/`、`ui/`、`public/`、`art-src/` 等）在实现对应任务时再建。

## 调试桥

`window.__xiaowangDebug` 是一份冻结的只读快照：Phaser 版本、渲染器、激活的场景、逻辑尺寸、最近一次按下的游戏坐标。

- `npm run dev` 和测试构建（`vite build --mode test`）里有。
- 正式构建里没有：`vite.config.ts` 把开关替换成字面量 `false`，相关代码被剔除，`scripts/check-dist.mjs` 在每次 `test:all` 时核对。
- 不要往里加写入接口。

## 构建产物

正式构建是 `dist/`。端到端测试用的是带调试桥的 `dist-e2e/`，和正式构建分开，避免把带调试入口的产物当成正式产物发布。两个目录都不入库。
