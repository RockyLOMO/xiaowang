# prototypes/ —— 体验优先与玩法原型探索

> 依据 [docs/prototypes/13-体验优先与玩法原型探索实施计划.md](../docs/prototypes/13-体验优先与玩法原型探索实施计划.md)。
> 这里是一个**独立的实验目录**：不接正式存档，不改 `game/`、`game-next/` 和根目录的原始 HTML，
> 也不动它们的启动脚本、端口和依赖。

## 1. 现在到哪一步（2026-12-02）

| 阶段 | 状态 | 记录 |
|---|---|---|
| E0 基线保护 | 做完 | [review/baseline.md](review/baseline.md)：三个已有版本在同样三个视口下的截图和数字 |
| E1 两套美术方向的小样 | 做完，**停在 G1，等用户确认** | [review/art-direction.md](review/art-direction.md)、[art-src/style-guide.md](art-src/style-guide.md) |
| E2 三个玩法原型（A / B / C） | **没有开始** | 用户在 G1 明确同意之前不做 |

- G1 确认表共六项，在入口页最下面（`#/`）和 `review/art-direction.md` 第 8 节，**都还没有打勾，只能由用户来勾**。
- 本轮的全部改动都在工作区里，**没有提交、没有推送**。
- `game/`、`game-next/` 的功能扩容按 docs/13 暂停；它们在这里只作只读参照。

## 2. 怎么启动

地址固定是 **http://127.0.0.1:4180/**，只在这台电脑上能打开。

**方式一：双击 `prototypes\start-prototypes.bat`**（推荐）
它会调用 `start-prototypes.ps1`（有 PowerShell 7 用 7，没有就用系统自带的 Windows PowerShell 5.1）：检查 Node → 安装依赖（只是第一次，或者 `package-lock.json` 变了的时候）→ 构建成静态页面 → 在本机启动 → 自动打开 Chrome、Edge 或 Firefox。关掉窗口或按 Ctrl+C，服务就停。

**方式二：在 PowerShell 里带参数**

```powershell
cd prototypes
.\start-prototypes.ps1                      # 同方式一
.\start-prototypes.ps1 -Dev                 # 开发模式：不构建，改了代码浏览器自动刷新
.\start-prototypes.ps1 -Port 4181 -NoOpen   # 换端口；不自动打开浏览器
```

**方式三：直接用 npm**

```powershell
cd prototypes
npm ci                 # 第一次
npm run dev            # 开发服务器 → http://127.0.0.1:4180/
# 或者看构建出来的静态页面（和评审截图是同一份产物）
npm run build
npm run preview        # → http://127.0.0.1:4180/
```

要注意的：

- **只监听本机回环地址，不对局域网开放。** 这台电脑的防火墙没有开；真机试玩要先由用户同意，再临时开放。手机竖屏的画面在页面里按真实尺寸看，不需要用真机连进来。
- **4180 被占用**：启动脚本会提示并建议 `-Port 4181`，不会去接管别人的服务；`npm run dev` / `npm run preview` 直接报错退出。`game-next` 的端到端测试也用 4180，不要同时跑。
- 依赖：Node 22.12 或更新（本机 24.22.2）。五个开发依赖的版本和 `game-next` 相同，运行时零依赖，不下载任何字体或脚本。

## 3. 有哪些页面

| 地址 | 看什么 | 能做什么 |
|---|---|---|
| `#/` | 入口：两套风格的说明和缩略图、「这些小样是怎么来的」、G1 确认表 | 点按钮进各页 |
| `#/scene/s1/desktop` | 带工具条的关键画面 | 切换风格（S1 / S2）、画面（桌面 / 手机 / 小屏）、显示比例（适应窗口 / 1:1）；画面里可以点、拖、撤销、送出 |
| `#/embed/s2/phone` | 只有画面，铺满窗口 | 同上，没有工具条。窗口和画面一样大就是 1:1；窗口小了整体等比缩小，不放大 |
| `#/characters` | 兔兔、小熊：一张大图 + 三种表情的小图，两套风格并排 | 按钮换表情（只换耳朵、表情、胳膊三张图） |
| `#/icons` | 九个核心图标按 48 / 64 / 80 CSS 像素；按钮的四个样子；食材的四个时刻 | 「正常」那个按钮可以按住试 |
| `#/compare/desktop` | 三个已有版本 + S1 + S2 排成一行（甜品店做订单、奖励反馈） | 切换视口；点「打开真实大小」 |

画面名：`desktop` 1280×800，`phone` 390×844（竖屏，走触摸事件），`small` 360×740。

### 关键画面里能操作什么

这不是玩法原型，只是让区域「真的能点」的一小段逻辑，全部只在内存里，刷新就重置：

- **点食材**：订单要的飞进碗里，订单行打勾；不要的（或者已经够数的）不进碗，兔兔变成困惑。连续点错两次，要的那一格会亮起来，并出现手势和文字提示。
- **拖食材**：拖到碗口松手进碗；放到别处弹回原位；拖到一半被打断（触摸被系统取消、窗口失去焦点）也回到原处。
- **撤销**：拿走最后放进去的一样。
- **送给兔兔**：齐了才能送。送出后蛋糕飞向兔兔，爱心和「+3」飘出，金币加 3，按钮变成「再做一份」。
- 这一份做好了或者已经送出去了以后，再点食材只会轻轻晃一下（现在用不上，但孩子没有点错）。
- 顶栏：返回、静音、金币。键盘：Tab 选中、Enter / 空格放进碗里。
- 订单是固定循环的三份（莓莓小蛋糕 → 蓝莓旋风 → 奶香草莓杯），截图、测试和试玩看到的是同一串。

## 4. 截图在哪

- **E1 小样**：[review/e1/](review/e1/)，82 张，都是真实浏览器里按真实操作截的（1280×800、390×844、360×740，1 像素 = 1 CSS 像素）。
  - `scene-<风格>-<画面>.png`：刚进店。后面加后缀是各个时刻：`-hint` 点错后的提示、`-pressed` 按住食材、`-progress` 放了三样、`-drag` 拖着奶油、`-ready` 做好了、`-give-pressed` 按住「送给兔兔」、`-reward` 蛋糕飞出去、`-thanks` 兔兔道谢、`-coins` 金币到账、`-served` 落定。
  - `scene-<风格>-phone@2x*.png`：竖屏的 2 倍像素图，看细节用。
  - `entry.png`、`frame-*.png`、`characters.png`、`icons.png`、`compare-*.png`：各个页面。
  - `capture.json`：每张截图对应的界面状态（金币、碗里几样、提示文字）；哪一步和预期对不上，脚本就以非 0 退出，那一次的截图不算数。
  - 竖屏的拖动截图里有一个灰色圆圈，是脚本画上去的「手指位置」示意，不属于游戏画面。
- **E0 基线**：[review/baseline/](review/baseline/)，说明见 [review/baseline.md](review/baseline.md)。

想先看结论：打开 `#/compare/desktop`，或者直接看 `review/e1/compare-desktop.png`、`compare-phone.png`、`compare-small.png`。

## 5. 目录

```
prototypes/
├── start-prototypes.bat / .ps1    启动入口
├── index.html、vite.config.ts、tsconfig.json、package.json
├── src/
│   ├── main.ts                    按地址栏 #/ 后面的部分切换页面，没有框架
│   ├── shared/                    版式 layout.ts、调色板 palette.ts、状态 prototypeState.ts、
│   │                              指针 pointer.ts、音效 audio.ts、素材登记 assetRegistry.ts
│   ├── styles/                    tokens.css（字号、圆角、线宽）、common.css
│   └── art-preview/               各个页面：entry、frame、scene、characters、icons、compare
├── art-src/
│   ├── style-guide.md             两套风格的视觉手册
│   ├── refs/                      参考素材的说明（现在没有放任何第三方图片）
│   └── working/                   画素材的源码：svgkit.mjs 是画笔，subjects-*.mjs、
│                                  scene-background.mjs 是各个素材的几何，build-art.mjs 负责生成
├── public/assets/                 生成好的图片 + manifest.json + CREDITS.md
├── scripts/                       validate-assets.mjs、capture-review.mjs、capture-baseline.mjs
├── tests/unit/、tests/e2e/        单元测试、端到端测试
└── review/                        baseline.md、baseline/（E0）；art-direction.md、e1/（E1）
```

`node_modules/`、`dist/`、`test-results/`、`art-src/working/.build/` 都在 `.gitignore` 里。

## 6. 命令

都在 `prototypes/` 里运行。

| 命令 | 做什么 | 需要 |
|---|---|---|
| `npm run dev` | 开发服务器，`http://127.0.0.1:4180/` | — |
| `npm run typecheck` | 类型检查 | — |
| `npm run build` | 类型检查 + 构建到 `dist/`（相对路径，放在站点根目录或任意子目录都能开） | — |
| `npm run preview` | 预览 `dist/`，同一个地址 | 先 `build` |
| `npm test` | 单元测试（Vitest） | — |
| `npm run test:e2e` | 素材校验 → 构建 → 端到端测试；`-- --headed` 可以看着它跑 | 系统 Chrome，约 2 分钟 |
| `npm run assets:build` | 重新生成两套风格的图片、`manifest.json`、`CREDITS.md` | 系统 Chrome |
| `npm run assets:check` | 核对素材清单：哈希、尺寸、透明边、锚点，代码用到的 id 都在 | — |
| `npm run capture` | 重新截 `review/e1/` 里的评审截图（先构建，临时服务在 127.0.0.1:4189） | 系统 Chrome |
| `npm run baseline` | 重新采集 E0 基线（三个已有版本；只读它们，产物放系统临时目录） | `game/`、`game-next/` 已各自 `npm ci` |

测试用的端口：端到端 4187，截图 4189，都只听 127.0.0.1，和 4180 错开。

## 7. 素材是怎么来的

**这台机器上没有可用的图像生成能力**（没有 ImageGen，本地没有扩散模型），所以小样里的图片全部是**程序绘制的原创矢量图**——不是 AI 生成图，不是手绘，也不是第三方素材，入口页和 `CREDITS.md` 里都写明了。它们是用来比较两个方向的小样；如果用户要手绘或 AI 生成的质感，选定方向后可以按素材 id 整套替换，版式和交互不用动。

- 颜色只有一个来源：`src/shared/palette.ts`。生成图片时读它，页面运行时也读它，所以图片和界面用的是同一套颜色。
- 两套风格共用同一套几何（姿态、构图、食材形状都一样），区别只在怎么上色、描边多粗、形体多鼓——这样比较的才是风格，而不是两张不相干的图。规定见 [art-src/style-guide.md](art-src/style-guide.md)。
- 代码只认素材 id（`food.strawberry`、`character.bunny.face.happy`、`scene.back.phone` …），不写文件路径。`public/assets/manifest.json` 记着每个素材的文件、像素尺寸、锚点、用途、来源、许可和 sha256。
- 改了源码或调色板后：`npm run assets:build` → `npm run assets:check` → `npm run capture`。
- **S1 的生成器在这里已经冻结（2026-12-02 起）**：按 docs/14 第 6.4 节迁到了 `game-s1/art-src/s1/`，那边是唯一还在改的正式源（`art-src/working/build-art.mjs` 开头也写明了）。这里不要再改 S1 的画法——改了不会影响 `game-s1/` 的素材，只会让两处对不上；这里的页面只是 E1 小样的历史记录。

## 8. 边界

- **不碰存档**：状态只在内存里。端到端测试会真的做完一份订单、拿到金币，然后检查本机存储、数据库、Cookie 都是空的。
- **不联网**：运行时不访问任何外部地址（字体用系统自带的）。端到端测试把任何跨域的 http(s) 请求都算失败。
- **不改正式工程**：`game/`、`game-next/`、根目录的 `starlight_princess_dreamhouse.html`、它们的启动脚本（`start-game.*`、`start-game-next.*`）、各自的 `package-lock.json` 和端口都没动。采集基线时用 `git show` 和它们自己的构建，产物放系统临时目录。
- **不用真实浏览器**：测试和截图用的都是无头 Chrome 的临时配置，用完即弃。
- **没有语音**：E1 没有做语音，也没有引用任何已有语音文件。几个短音效是 WebAudio 现场合成的占位。

## 9. 已知不足

- 画风是程序绘制的矢量小样，质感上达不到手绘绘本或 AI 生成图的层次（细节、笔触、材质都偏简单）。这一点由用户在 G1 判断够不够用。
- S1 里奶油、面团、鸡蛋都是浅色，靠形状区分，不像草莓、蓝莓那样一眼分开。
- 小样只有一个场景（甜品店）。进了关键画面的顾客只有兔兔，小熊只在角色页；做好的蛋糕是一张固定的成品图，不随放进碗里的东西变化。
- 没有真机、没有儿童试玩；音效没有用耳朵听过（测试只验证了静音开关和「不报错」）。
- 体积：素材约 4.8 MB，E1 截图约 22 MB（真彩色 PNG，为了看渐变不失真），E0 基线截图约 5 MB。入库前是否精选由用户决定。

详细的对照和差距在 [review/art-direction.md](review/art-direction.md)。

## 10. 接着做之前

1. 先读 docs/13、`AGENTS.md`、本页和 `review/art-direction.md`。
2. G1 没有确认：只改小样。不建 `a-shop/`、`b-shop/`、`c-cake-studio/`，不改正式工程，不批量生成服装和家具。
3. 用户选定方向后，按 docs/13 第 8–12 节做 E2：一个原型一个目录、一个入口；进 E2 之后再把试玩记录表、决策记录补进 `review/`。
4. 用户没有说可以，就不提交、不推送。

`docs/13` 第 5.2 节目录树里的 `review/test-report.md`、`playtest-form.md`、`decision-template.md`、`approved/` 现在还没有建：验证记录写在 `review/baseline.md` 和 `review/art-direction.md` 里，另外三样要到 E2 的试玩和 G2 才用得上，不先放空文件。
