---
name: game-asset-pipeline
description: Add or change xiaowang game-next art, audio, atlases and the asset manifest - source files in art-src, transparent edges and anchors, WebP/PNG optimisation, atlas packing, manifest with sha256 and licence, and in-game screenshot review, per docs/9 §10.3–10.4 and §11.6 and docs/10 §6. Use for 新素材, 素材, 图集, atlas, manifest, 图片或语音文件, 背景去除, 占位图, ImageGen, game-asset-pipeline.
---

# 素材流水线（game-next）

规则来自 docs/9 §10.3–10.4、§11.6 和 docs/10 §6；有冲突以 docs/9 为准。

## 现状

- **尚未建立**：`art-src/`、`public/assets/`、图集打包脚本、manifest 生成脚本、CREDITS（P0-R 第 3 项）。这里目前只有规则；脚本和目录建好后，把确切的命令补到本文件。
- **本机工具（已实测）**：ImageMagick 7.1.2（`magick`，支持 WebP 和 alpha）、FFmpeg 8.1.2（含 libmp3lame、rubberband）、Pillow 13.0.0（在 `game-next/tools` 里，用 `uv run --locked python ...`）。
- **图像生成**：当前会话没有图像生成能力时，用明确标注的占位 SVG 加素材清单，不要假装素材已经生成。外部图像生成服务只在用户授权、明确预算和用途后接入，密钥放本机环境变量。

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

## 命令（本机实测可用）

```powershell
magick identify -verbose art-src\character.png
magick identify -format "alpha=%[channels] opaque=%[opaque] size=%wx%h\n" public\assets\common\character.webp
magick art-src\character.png -resize "512x512>" -quality 90 public\assets\common\character.webp
ffmpeg -i art-src\voice.wav -codec:a libmp3lame -q:a 4 public\assets\voice\word-dress.mp3
# 在 game-next/tools/ 里
uv sync --locked
uv run --locked python -c "from PIL import Image; print(Image.__version__)"
```

## 验收

- 转换后放大检查 alpha 通道和边缘；声音转换后请用户用人耳听一遍（Agent 听不了声音）。
- 在 Phaser 里实际加载，横屏和竖屏各截一张图；故意让一个资源 404，确认有占位和重试。
- 新增或更新素材后跑 `npm run test:all`，汇报里列出每个新资源的来源与许可。
