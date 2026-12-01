---
name: game-asset-pipeline
description: Add or change xiaowang game-next art, audio, atlases and the asset manifest - source files in art-src, transparent edges and anchors, WebP/PNG optimisation, atlas packing, manifest with sha256 and licence, and in-game screenshot review, per docs/9 §10.3–10.4 and §11.6 and docs/10 §6. Use for 新素材, 素材, 图集, atlas, manifest, 图片或语音文件, 背景去除, 占位图, ImageGen, game-asset-pipeline.
---

# 素材流水线（game-next）

规则来自 docs/9 §10.3–10.4、§11.6 和 docs/10 §6；有冲突以 docs/9 为准。

## 现状

流水线已经建立：

- **源文件**在 `game-next/art-src/`，**产物**在 `game-next/public/assets/`（图集 `packs/`、界面用的 `svg/`、音效 `audio/sfx/`、`manifest.json`、`CREDITS.md`）。产物随时可以重新生成，不要手改。
- **纸娃娃**：`art-src/character/rig.json`（骨架、层序、每个槽位用哪个模板）加 `art-src/character/templates/*.mjs`（矢量渲染函数）。`scripts/lib/character-spec.mjs` 把它们和 `items.json` 组合成帧列表，同时生成 `public/content/characters.json`。
- **其余素材**：从旧工程 `game/src/renderers` 一次性导出的独立 SVG，放在 `art-src/imported/<组>/`，组有 `items`、`npcs`、`pets`、`furniture`、`food`、`town`。文件名就是 assetId。常规构建只需要 `art-src/`，不需要旧工程源码。
- **做法**：系统 Chrome（由项目里的 Playwright 驱动）把每帧栅格化 → 量出内容外接矩形、裁掉透明边 → 首适应货架装箱 → Pillow 转无损 WebP。没有新增 npm 依赖。
- **音效**：`art-src/audio/sfx.json` 定义，ffmpeg 合成。
- **核对**：`scripts/assets-check.mjs` 检查文件、大小、SHA-256、许可、帧的范围，以及内容和代码用到的素材都在。
- **本机工具（已实测）**：ImageMagick 7.1.2（`magick`，支持 WebP 和 alpha）、FFmpeg 8.1.2（含 libmp3lame、libwebp）、Pillow 13.0.0（在 `game-next/tools` 里，用 `uv run --locked python ...`）。
- **图像生成**：当前会话没有图像生成能力时，用明确标注的占位 SVG 加素材清单，不要假装素材已经生成。外部图像生成服务只在用户授权、明确预算和用途后接入，密钥放本机环境变量。
- **还没有的素材**：英语语音文件、背景音乐。英语题在没有语音时显示英文文字，并按阅读记证据。

## 流程（docs/10 §6.3）

源图和生成记录 → 去背景并检查透明边缘 → 对齐锚点和角色遮挡 → WebP / PNG / SVG 优化 → 图集、manifest、许可 → Phaser 实际加载并截图 → 达标后入库；不达标就回到去背景那一步。

## 规则

- 源图放 `art-src/`，运行文件放 `public/assets/`。同一个 `assetId` 对应版本化的文件；JSON 只引用逻辑 ID，不写硬编码 URL。
- manifest 里每个资源记录：`assetId`、`packId`、`kind`、`relativePath`、`sha256`、`size`、`licenseId`、`atlasFrame` / `anchor`。构建期检查文件存在、大小、哈希、重复 ID、帧引用、音频引用、来源授权。
- 图集不超过 2048×2048，padding 2–4px 并做 extrusion；保留 `sourceSize`、trim、anchor。一张 2048² 的 RGBA 纹理解码后约 16 MiB，不能把下载大小当成显存占用。
- 分组：`common`、`town`、`home`、`salon`、`bakery`、`shop`、`garden`、`petpark`、`jewel`、`party`、`library`、`adventure`、`voice`。`common` 常驻，其余按包懒加载。
- 源素材和模型缓存不进 `dist/`。大文件确实需要 Git LFS 时，发布产物必须是真实文件，不能是 LFS 指针。
- 运行时不调用图像生成 API，不使用外链或 CDN。不使用未许可的 IP 形象；保留生成提示、源图、编辑记录和授权。儿童照片不用于训练或生成。
- 语音用本地审核过的 MP3。分发授权未确认的声音（例如 Microsoft Maisie）不作为公开发布的默认音频；Piper 的模型授权和输出权利也要逐个核对。
- 输入和输出用不同路径，不覆盖原图。不要批量自动裁切纸娃娃图层后丢掉相对锚点，见 paper-doll-system。
- rembg、OpenCV 等只有在出现明确需求时才加进 `game-next/tools`，加之前先列出「包加版本」给用户确认。

## 命令（在 `game-next/` 里）

```powershell
npm run assets:build                  # 完整构建：展开模板 → 栅格化 → 打包图集 → 转 WebP → 音效 → manifest 和 CREDITS
npm run assets:build -- --rig-only    # 只重新生成 public/content/characters.json，不碰图片
npm run assets:build -- --no-sfx      # 完整构建，但不重新合成音效
npm run assets:check                  # 核对清单和引用
npm run content:check                 # 内容的结构和交叉引用
# 素材工具的 Python 环境
cd tools; uv sync --locked
```

## 常见改动的流程

- **加一件可穿戴物品或妆容**：在 `public/content/items.json` 里加物品 → 需要新的画法时在 `art-src/character/templates/` 加渲染函数并登记到 `index.mjs`，在 `rig.json` 的 `wear` 里让这个槽位用上它 → `npm run assets:build` → `npm run assets:check` → `npm run content:check`。
- **发型**：样式和颜色定义在 `rig.json`（`hairStyles`、`hairColors`），发色还要在 `items.json` 里有对应的 `hairColor` 物品。帧名带 `{style}` `{color}`，每个发型 × 每种发色各出一帧。改完 `npm run assets:build`。
- **加一件家具、食材、建筑、居民、宠物**：把 SVG 源文件放进 `art-src/imported/<组>/`（根元素要有 `width`、`height`）→ 在对应的内容 JSON 里登记（家具在 `items.json` 的 `furniture`，`rooms` 里含 `bakery` 的进甜品屋的素材包，其余进小屋的）→ `npm run assets:build` → `npm run assets:check`。
- **加一个素材包**（新场景）：在 `scripts/lib/assets-build-lib.mjs` 的 `IMPORTED_PACKS` 里指定目录归哪个包，在 `src/engine/SceneRegistry.ts` 的 `SCENE_PACKS` 里让场景加载它。

辅助检查（本机实测可用）：

```powershell
magick identify -format "alpha=%[channels] opaque=%[opaque] size=%wx%h\n" public\assets\packs\home-0.webp
ffmpeg -i art-src\voice.wav -codec:a libmp3lame -q:a 4 public\assets\voice\word-dress.mp3
# 在 game-next/tools/ 里
uv run --locked python -c "from PIL import Image; print(Image.__version__)"
```

## 验收

- `npm run assets:check` 通过；`public/assets/CREDITS.md` 随构建一起更新。
- 转换后放大检查 alpha 通道和边缘；声音转换后请用户用人耳听一遍（Agent 听不了声音）。
- 在 Phaser 里实际加载，横屏和竖屏各截一张图；故意让一个资源 404，确认有占位和重试。
- 新增或更新素材后跑 `npm run test:all`，汇报里列出每个新资源的来源与许可。
