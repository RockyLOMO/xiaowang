# 苏小莓的梦幻小镇（game/）

给 7 岁左右孩子的纯前端「过家家」小镇：我的角色、我的房间、我的宠物、我的小店、我的朋友。
换装、做甜品、摆家具、接居民心愿、拍照集贴纸；数学和英语练习自然地长在玩法里，自由玩法永远不强制答题。

- 计划文档：[`../docs/7.md`](../docs/7.md)
- 实现、验证与部署说明：[`../docs/8-实现与验证.md`](../docs/8-实现与验证.md)
- 旧原型 `../starlight_princess_dreamhouse.html` 原样保留，没有改动

## 技术

Vite + TypeScript + 原生 DOM / SVG / CSS，运行时零第三方依赖；界面和角色全部是程序生成的 SVG。
玩家数据只存在本机的 IndexedDB 里，没有服务器、没有账号、没有统计脚本，所有网络请求都是同源的静态文件。

```text
game/
  index.html
  src/
    core/       纯规则核心：事件、状态、任务、奖励、经济、题目生成（不碰 DOM 和存储）
    storage/    IndexedDB 仓库、页签锁、旧档迁移、导入导出
    renderers/  角色、物品、甜品、宠物、居民、家具、小镇、照片的 SVG 渲染器
    ui/         DOM 工具、弹窗、顶部栏、家长验证、休息提醒、音频与语音
    activities/ 房间编辑器（拖拽摆放）、厨房、收银台
    scenes/     角色选择、创建、小镇、小屋、美妆间、魔法屋、精品店、图鉴、家长中心
    styles/
  public/
    content/    items / recipes / npcs / quests / skills / economy / scenes 七个 JSON
    assets/     manifest.json（素材清单）与 CREDITS.md
  scripts/      gen-manifest.mjs（内容改动后重新生成素材清单）
  tests/
    unit/       规则、存储、内容、题目生成的单元测试
    e2e/        真实浏览器里的端到端测试
    manual/     手动运行的检查（旧版浏览器上的第一轮冒烟）
```

## 本地开发

需要 Node 20.19+ 或 22.12+。

```bash
npm ci
npm run dev        # 开发服务器
```

改了 `public/content/*.json` 之后运行 `npm run manifest` 重新生成素材清单（单元测试会检查两边是否一致）。

界面文案里的表情符号有一条规矩（单元测试会检查）：默认显示成黑白线条的那类表情（☀️ ⬆️ ➡️ ⚠️ 🛋️ 等）后面要跟一个「彩色」标记（U+FE0F），
在旧一些的手机和平板上才是彩色的；最省事的写法是从现有文案里复制。也不要用很新的表情，旧设备上会显示成方框。
测试报错时会指出是哪个文件哪一行。

## 构建与部署

```bash
npm run build      # 先做类型检查，再生成 dist/
```

把 `dist/` 目录里的**全部内容**上传到任意静态网站托管（GitHub Pages、Cloudflare Pages、Nginx 静态目录……）即可：
放在站点根目录或任意子目录（例如 `/xiaowang/`）都可以，资源全部用相对路径，地址用 `#/场景` 的形式，刷新任何场景地址都不会 404。
部署不需要 Node、API、Serverless 函数或数据库；正式发布请使用 HTTPS。

游戏数据在浏览器本地，**换域名、换路径或从 HTTP 换到 HTTPS 都会读到另一份存档**，正式地址定下来后不要再变。

## 测试

```bash
npm test           # 单元测试（Vitest）
npm run test:e2e   # 先构建，再用真实浏览器跑端到端测试（Playwright）
npm run test:all   # 两者都跑
```

端到端测试默认使用本机安装的 Chrome。没有 Chrome 的环境（例如 CI）：

```bash
npx playwright install chromium
E2E_CHANNEL=bundled npm run test:e2e
```

测试会自己启动一个本机静态服务器（同时模拟站点根目录和 `/xiaowang/` 子路径两种部署），不需要手动起服务。
想在浏览器里看着它跑：`npx playwright test --headed`。

旧版浏览器另有一段手动的冒烟检查（Playwright 的自动点击在旧浏览器上用不了，所以它只用最原始的操作，走一遍第一轮）：

```bash
npm run test:old-engine            # 先构建，再用本机的 Edge 跑
npm run test:old-engine -- chrome  # 换 Chrome 做对照
```

通过的最后一行是 `RESULT: PASS`；每一步都有截图，默认放在系统临时目录的 `ai/<日期>/dreamtown-old-engine/` 下。

## 浏览器

- 实测通过：Windows 10 上的 Chrome 158（全部端到端测试）；同一台机器上 2021 年的 Edge 92（`npm run test:old-engine`：建号 → 摆家具 → 做甜品 → 购买 → 房间方案 → 拍照 → 刷新后继续）。
- 还没有实测：Android 平板 / 手机的 Chrome、iPad / iPhone 的 Safari、微信内置浏览器。
- 按用到的接口估计，需要 2021 年前后及以后的浏览器版本；设备没有语音包时只是没有朗读，玩法不受影响。

## 数据与隐私

- 不采集真实姓名、生日、位置或设备信息；昵称只存在本机，界面上一律按纯文字显示。
- 本地存档可能因为清除浏览器数据、隐私模式或换设备而丢失。家长中心可以导出 / 导入备份文件，请定期备份；游戏没有云同步。
- 家长中心的 PIN 只是防止孩子误入，不是安全认证。
- 浏览器禁用了本地存储时会明确提示「临时试玩」，关闭页面进度就会丢失。
