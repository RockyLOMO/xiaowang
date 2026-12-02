# 苏小莓的梦幻小镇（game-s1/）

给 7 岁左右孩子的纯前端「过家家」小镇：我的角色、我的房间、我的宠物、我的小店、我的朋友。
换装、做甜品、摆家具、接居民心愿、种花包花束、拍照集贴纸；数学和英语练习自然地长在玩法里，自由玩法永远不强制答题。

## 这一份是什么

`game-s1/` 是**原版 `game/` 的完整副本 + S1「精致柔和绘本」美术重制**。计划见 [`../docs/game-s1/14-game原版玩法保留与S1美术重制实施方案.md`](../docs/game-s1/14-game原版玩法保留与S1美术重制实施方案.md)，做到哪一步、验证过什么见 [`../docs/game-s1/15-game-S1重制实现与验证.md`](../docs/game-s1/15-game-S1重制实现与验证.md)。

- 2026-12-02 用户决定：**原版 `game/` 暂时保持原样不动**（当基线和对照），S1 重制在这个目录里做。所以下面各节讲的就是原来那个游戏：玩法、规则、内容、存档都没有变。
- 和 `game/`（main @ 406c019）相比只多了 S1 的东西：`src/scenes/bakeryS1/`、`src/renderers/s1/`、`src/styles/s1-bakery.css`、`src/preview/` 和 `preview/index.html`（预览页）、`art-src/s1/`（素材生成器）、`public/assets/s1/`（73 张图）、`scripts/s1-capture.mjs`、`scripts/s1-coverage.mjs`、`tests/unit/s1.test.ts`；另外 `package.json` 多了 3 条 `s1:*` 命令，素材清单多登记了 73 个 S1 素材。正式入口 `index.html` 的构建产物和 `game/` 相同（S1 画面还没有接进正式流程）。
- 重制进度：R0 + R1-A，停在 V1 等用户确认。只有草莓蛋糕有 S1 的制作画面、只有兔兔和小熊有 S1 角色，其余走原版画面。

### S1 画面预览

```bash
npm run s1:preview   # 只监听 127.0.0.1，然后打开 http://127.0.0.1:4192/preview/
```

或者双击仓库根目录的 `start-game-s1.bat`（会自动打开浏览器）。预览页用内存存档（顶部栏有「临时试玩」标记），不发奖励，也不读写真实的存档。
重做素材用 `npm run s1:build`，原版 / S1 对照截图用 `npm run s1:capture`，资源覆盖表用 `npm run s1:coverage`；说明见 [`art-src/s1/README.md`](art-src/s1/README.md)。
一个工程目录同时只能有一个开发服务器：预览开着的时候 `npm run dev` 会被 Vite 拒绝，关掉一个再开另一个。

- 计划文档：[`../docs/game/01-项目计划方案.md`](../docs/game/01-项目计划方案.md)
- P0 实现、验证与部署说明：[`../docs/game/02-P0实现与验证.md`](../docs/game/02-P0实现与验证.md)
- P1 玩法扩容方案：[`../docs/game/03-P1玩法扩容与界面美化升级方案.md`](../docs/game/03-P1玩法扩容与界面美化升级方案.md)
- P1 实现与验证：[`../docs/game/04-P1实现与验证.md`](../docs/game/04-P1实现与验证.md)
- 旧原型 `../starlight_princess_dreamhouse.html` 原样保留，没有改动

## 玩什么

| 场景 | 做什么 | 练到什么 |
| --- | --- | --- |
| 我的秘密小屋 | 摆家具、换主题、开灯睡觉、照顾小伙伴 | 方位介词 on / under、家具英文名 |
| 闪耀美妆衣帽间 | 自由装扮、接待客人、时装秀、拍照 | 听英语愿望（1–3 件）、颜色和衣物单词 |
| 甜甜圈魔法屋 | 厨房做甜品、收银台算账、自由厨房、店铺布置 | 凑十加、找零、百以内加法、乘法、平均分、认识图形、厘米测量 |
| 魔法花园（P1） | 播种 → 浇水 → 晒太阳 → 采摘；花束订单；自由插花 | 花和颜色的英文、数数 |
| 星光英语屋 | 8 个主题的听音选择 | 身体、食物、动物、颜色、衣物、家具、花园植物、礼貌用语 |
| 小镇精品店 | 试穿、预览、买衣服 / 家具 / 主题；帮忙收银 | 百以内加法 |
| 魔法贴纸图鉴 | 贴纸、照片、食谱、朋友、居民手册 | — |

**难度星级（P1）**：魔法屋和美妆间的订单分三档——★ 轻松单、★★ 进阶单、★★★ 派对大单。星星越多，要听的、要做的、要算的越多，星星币也越多（5–8 / 10–14 / 16–22）。
做完一单可以自己挑下一单的星级；不做题的玩法（自由装扮、自由厨房、摆家具、自由插花）永远不强制答题。
星光英语屋一组题全部自己听出来才有星星币（单词 6 币、短句 10 币）。奖励数值都在 `public/content/economy.json` 里。

## 技术

Vite + TypeScript + 原生 DOM / SVG / CSS，运行时零第三方依赖；界面和角色全部是程序生成的 SVG。
玩家数据只存在本机的 IndexedDB 里，没有服务器、没有账号、没有统计脚本，所有网络请求都是同源的静态文件。

```text
game-s1/
  index.html
  preview/     S1 画面预览页（只在开发服务器里用，不进正式构建）
  src/
    core/       纯规则核心：事件、状态、任务、奖励、经济、题目生成、难度星级、花园（不碰 DOM 和存储）
    storage/    IndexedDB 仓库（v2：多了 garden 集合）、页签锁、旧档迁移、导入导出
    renderers/  角色、物品、甜品、宠物、居民、家具、小镇、花、照片的 SVG 渲染器；s1/ 是 S1 的素材映射、角色和甜品合成
    ui/         DOM 工具、弹窗、顶部栏、家长验证、休息提醒、音频与语音
    activities/ 房间编辑器（拖拽摆放）、厨房、收银台
    scenes/     角色选择、创建、小镇、小屋、美妆间、魔法屋、花园、精品店、图鉴、家长中心、英语屋；bakeryS1/ 是 S1 的甜品店画面
    preview/    S1 预览页的驱动
    styles/     （s1-bakery.css 只作用于 S1 的甜品店）
  art-src/s1/   S1 素材生成器
  public/
    content/    items / recipes / npcs / quests / skills / economy / scenes 七个 JSON
    assets/     manifest.json（素材清单）、CREDITS.md、audio/voice/（英语朗读的三套声音）、s1/（S1 的 73 张 PNG）
  scripts/      gen-manifest.mjs（重新生成素材清单）；voices.mjs + gen-voice.mjs（生成英语朗读音频）；s1-capture.mjs（对照截图）；s1-coverage.mjs（资源覆盖表）
  tests/
    unit/       规则、存储、内容、题目生成的单元测试（s1.test.ts 核对 S1 的素材和版式）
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
改了英语单词或物品、家具的英文名之后，还要运行 `npm run voice -- --only-missing` 补上还没有的朗读音频（见下面「语音」一节）。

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

旧版浏览器另有一段手动的冒烟检查（Playwright 的自动点击在旧浏览器上用不了，所以它只用最原始的操作，走一遍第一轮，最后到魔法花园种一朵花）：

```bash
npm run test:old-engine            # 先构建，再用本机的 Edge 跑
npm run test:old-engine -- chrome  # 换 Chrome 做对照
```

通过的最后一行是 `RESULT: PASS`；每一步都有截图，默认放在系统临时目录的 `ai/<日期>/dreamtown-old-engine/` 下。

## 浏览器

- 实测通过：Windows 10 上的 Chrome 158（全部端到端测试）；同一台机器上 2021 年的 Edge 92（`npm run test:old-engine`：建号 → 摆家具 → 做甜品 → 购买 → 房间方案 → 拍照 → 刷新后继续）。
- 还没有实测：Android 平板 / 手机的 Chrome、iPad / iPhone 的 Safari、微信内置浏览器。
- 按用到的接口估计，需要 2021 年前后及以后的浏览器版本；设备没有语音包时只是没有朗读，玩法不受影响。

## 语音

英语的单词和物品名（"strawberry"、"pink dress"）用音频文件朗读，有三套声音，家长可以在**家长中心 → 设置**里切换并试听，
也可以选「设备自带」。英语句子和中文没有音频文件，由设备自带的语音朗读。

| 声音 | 来源 | 授权 |
| --- | --- | --- |
| 微软女童声（英音，默认） | Microsoft Edge 在线语音 en-GB-MaisieNeural | **未确认**：微软没有说明这种输出能否对外分发。自己家里用没有问题，对外公开发布前请先确认，或换用下面两套 |
| 英音女声（Piper） | 开源工具 Piper + 声音模型 en_GB-cori-high，本机离线生成 | 可随项目分发（训练录音来自公有领域的 LibriVox） |
| 英音女声·调亮（Piper） | 同上，再用 ffmpeg 把音调调高 15% | 同上 |

- 声音的配置在 `scripts/voices.mjs`（名称、来源、授权、哪一套是默认），片段名单的规则在 `scripts/spoken-list.mjs`。
- 重新生成全部：`npm run voice`（三套都重做，约 22 分钟），做完会自动更新素材清单。需要 `uv`（命令 `uvx`）和 `ffmpeg`，并能联网；
  Piper 的声音模型第一次运行时下载约 109 MB 到 `.cache/`（已忽略，不会提交）。
- 只补新单词：`npm run voice -- --only-missing`（已有的文件原样保留，只生成还没有的，一两分钟）；只补某一套加 `cori` 等名字。
  注意参数要写在 `--` 后面；整个目录重做才会删掉内容里已经去掉的单词的旧文件。
- 想把默认声音换成 Piper 的：把 `scripts/voices.mjs` 里的 `default: true` 挪到那一套上，再运行 `npm run manifest`。

## 数据与隐私

- 不采集真实姓名、生日、位置或设备信息；昵称只存在本机，界面上一律按纯文字显示。
- 本地存档可能因为清除浏览器数据、隐私模式或换设备而丢失。家长中心可以导出 / 导入备份文件，请定期备份；游戏没有云同步。
- 家长中心的 PIN 只是防止孩子误入，不是安全认证。
- 浏览器禁用了本地存储时会明确提示「临时试玩」，关闭页面进度就会丢失。
