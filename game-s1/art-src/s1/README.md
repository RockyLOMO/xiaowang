# S1「精致柔和绘本」素材生成器（game-s1/art-src/s1）

`game-s1/` 美术重制（docs/14，R1）用的图片素材，全部是**本项目原创、程序绘制的矢量图**：代码画 SVG → 本机 Chrome 栅格化成透明 PNG。
不是 AI 生成图，不是手绘，也没有第三方素材。来源和许可在清单里每一项都写着（`source: original-vector-program`、`license: original`）。

来源：`prototypes/art-src/working/` 里 E1 小样的同名文件，按 docs/14 第 6.4 节搬过来（只搬生成器、调色板、锚点和源文件，不搬实验页面的固定视口和 Demo 状态）。
`prototypes/` 里的那一份从现在起只读，作为历史小样留着；要改画法改这里的。

## 怎么生成

```powershell
cd game-s1
npm run s1:build                       # 生成 public/assets/s1/** 和清单 src/renderers/s1/s1-assets.json，再把这些素材登记进 public/assets/manifest.json
node art-src/s1/build.mjs --no-sheet   # 不出检查用的拼图
node art-src/s1/build.mjs --out=某目录 # 生成到别处试画法，不动 public/ 和清单
npm run s1:coverage                    # 资源覆盖表（Markdown）
```

- 需要 `game-s1/node_modules` 里的 playwright 和本机安装的 Chrome（`chromium.launch({ channel: 'chrome' })`，无头、临时的 profile，不碰你平时用的浏览器）。
- 同一台机器上重复生成，文件逐字节相同（清单里的 sha256 不变）。单测 `tests/unit/s1.test.ts` 会核对每个文件的哈希、尺寸和清单一致。
- 输出像素是设计尺寸的 2 倍（高分屏清楚，普通屏缩小了也柔和）。

## 文件

| 文件 | 内容 |
| --- | --- |
| `palette.mjs`（+ `palette.d.mts` 给 TypeScript 看类型） | S1 的调色板、风格参数、表情和角色名单。场景运行时也从这里取颜色（写成 `--s1-*` 变量），所以图片和界面是同一套色 |
| `svgkit.mjs` | 画图的原语：路径、渐变、描边、软阴影、水滴形 `blob` |
| `subjects-food.mjs` | 16 样食材、12 样顶料、容器（盘子 / 杯子 / 玻璃杯的前后层）、勺子、烤箱的三个状态、蛋糕的面糊和蛋糕胚 |
| `subjects-characters.mjs` | 兔兔、小熊：身体 + 耳朵 / 脸 / 胳膊 × 3 种表情（期待、开心、困惑），同一张 440×600 的画布、同一个脚点 |
| `subjects-scene.mjs` | 橱窗、置物架；能平铺的底纹（墙纸、护墙板、腰线、台面、垂幔、柜身面板、格子） |
| `subjects-ui.mjs` | 界面小图：声音、拿回、勾、星星、爱心 |
| `build.mjs` | 生成器 + 清单 + 检查用的拼图（输出到 `game-s1/.cache/s1-sheets/`，不入库） |

画法的规矩（比例、描边、光照、颜色辨识）以 docs/14 第 6 节和 `prototypes/art-src/style-guide.md` 为准。

## 清单和 id

`src/renderers/s1/s1-assets.json` 是**唯一的一份** S1 素材清单（不要手改）：每个素材的 id、文件、设计尺寸、像素尺寸、锚点、字节数、sha256，
外加「蛋糕怎么合成」的规则和「哪种居民用哪个 S1 角色」。代码只认 id（`s1.ing.flour`、`s1.top.strawberry`、`s1.char.bunny.face.happy` …），不写文件路径。

- id 规则和 `public/assets/manifest.json` 一样：`s1.<组>.<名字>`；文件在 `public/assets/s1/<组>/<名字，点换成横线>.png`。
- `scripts/gen-manifest.mjs` 把这份清单原样合并进 `public/assets/manifest.json`（多带 `anchor`、`css`、`sha256`），不再另写第二份。`s1:build` 生成完会顺手跑它。
- 现在有哪些：`s1.ing.*`（16）、`s1.top.*`（12）、`s1.kitchen.*`（容器、勺子、烤箱、蛋糕的面糊 / 蛋糕胚）、`s1.char.bunny|bear.*`、`s1.decor.*`、`s1.tile.*`、`s1.ui.*`。一共 73 个，约 4.4 MB（角色占一大半：两张身体图就将近 1 MB，R1-D 再瘦身）。

## 现在画到哪了（R1-A，V1 确认之前只做这些）

- 画全的：全部 16 样食材、12 样顶料、三种容器的图层、勺子和烤箱、**草莓蛋糕**的合成（面糊 → 蛋糕胚 → 顶料）、兔兔和小熊、甜品店的墙和柜台。
- 没画、运行时走原版的：其余 11 种食谱的合成、其余 4 位居民（桔桔狐、星星小猫咪、云朵羊、冰雪小公主）。
  完整的表用 `npm run s1:coverage` 生成（docs/15 里贴了一份）。

## 加一种东西的时候

1. 在对应的 `subjects-*.mjs` 里画，登记进 `build.mjs` 的清单（id、设计尺寸、锚点、用途都要写）。
2. `npm run s1:build`，看 `.cache/s1-sheets/` 里的拼图。
3. `npm test`：`tests/unit/s1.test.ts` 核对文件、尺寸、哈希、清单和代码里写死的 id。
4. 甜品要能「按真实顶料合成」才算画全：在 `build.mjs` 的 `recipes` 里登记合成规则（容器、面糊、蛋糕胚、顶料位置），运行时 `s1RecipeArt(id)` 才认它；没登记的食谱自动走原版厨房，不会少一种。
