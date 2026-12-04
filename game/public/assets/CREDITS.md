# 素材来源与授权 / Credits

本项目只收录可合法分发的素材，不热链、不使用商业游戏提取资源。

## 美术（全部为项目内原创代码绘制的 SVG）

| 清单 renderer | 内容 | 来源 | 授权 |
| --- | --- | --- | --- |
| `character` | 320×400 分层角色（素体、表情、发型、服装、妆容、配饰） | 本仓库原创；基础造型沿用同仓库旧原型 `starlight_princess_dreamhouse.html` | 项目自有，可随项目分发 |
| `item` / `furniture` / `food` / `ingredient` | 衣饰图标、家具、甜品、配料 | 同上 | 项目自有 |
| `npc` / `pet` | 居民头像、宠物 | 本仓库原创 | 项目自有 |
| `background` / `roomTheme` / `stickerFrame` / `icon` | 拍照背景、房间主题、贴纸边框、界面图标 | 本仓库原创 | 项目自有 |

这些素材由 `src/renderers/` 在运行时生成，没有独立的图片文件；清单（`manifest.json`）里 `type` 为 `svg-inline`。
以后要换成手绘 / AI 生成的图片，只需在清单中把对应 `assetId` 的条目改成 `type: "image"` 并填写 `path`、宽高与授权信息，存档不受影响。

## 音效与背景音乐

全部由 Web Audio API 实时合成（`src/ui/audio.ts`），没有音频文件，无第三方版权。

## 语音

英语的单词、物品名和常用句子有预先生成的 MP3，每段一个，放在 `assets/audio/voice/<声音>/`，由 `scripts/gen-voice.mjs` 生成；
家长可以在家长中心切换，也可以选「设备自带」。声音包里没有的句子、播放失败时的兜底，以及中文朗读，用浏览器 / 系统自带的
`speechSynthesis`（**不保证离线可用**，不同设备效果不同）；无论有没有声音，界面始终显示文字与图标，不阻塞游戏。

| 声音包 | 来源 | 授权 |
| --- | --- | --- |
| `cori-bright` 英音女声·调亮（Piper）**默认** | 开源工具 Piper（`piper-tts` 1.9.0）+ 声音模型 en_GB-cori-high（huggingface.co/rhasspy/piper-voices），在本机离线生成，再用 ffmpeg rubberband 把音调调高 15% | 可随项目分发，依据见下面「Piper 声音的依据」 |
| `cori` 英音女声（Piper）**旧声音** | 同上，不调音调 | 同上。不再补新片段，已经生成的历史音频保留 |
| `maisie` 微软女童声（英音） | Microsoft Edge 在线语音 en-GB-MaisieNeural，经 edge-tts 生成 | **未获授权，不得公开发布**：`edge-tts` 是对微软 Edge 消费者版 Read Aloud 端点的非官方客户端，微软没有发布任何允许再分发这种音频的条款。仅限家庭自用；公开构建（`npm run build:public`）不含它的音频和菜单入口 |

### Piper 声音的依据（2026-12-04 核对）

- 模型卡（https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_GB/cori/high/MODEL_CARD）：训练数据 URL `https://librivox.org`，
  `License: public domain`，`Trained from scratch … All recordings came from LibriVox.org.`
- Piper 官方 COMMERCIAL_USE.md（https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md）：`en_GB-cori-high | Public domain`，
  归在「Voices trained from scratch」下；同页写明「Whether that reaches a trained model, or audio it produces, is one of the open questions above」。
- Piper 官方 LICENSING.md（https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md）：`The Piper project makes no license grant of its own over voice models`；
  `Whether a trained model is a derivative work of its training corpus is an unsettled legal question. Piper takes no position on it.`
  也就是说：训练数据是公有领域，上游对模型权重和生成音频不作授权表态。
- 生成工具 `piper-tts`：1.3.0 起是 GPL-3.0-or-later（1.2.0 是 MIT），只约束工具本身，不随音频分发。
- 后期处理：ffmpeg（LGPL v2.1+；带 rubberband 滤镜的构建按 GPL v2+）、Rubber Band（GPL v2+）、libmp3lame（LGPL），都是工具许可，没有对输出音频设限的条款。

来源和授权同时登记在素材清单里（`manifest.json` 的 `voices` 和 `voice.<声音>.<片段>` 条目）。新增或替换声音时两边一起更新，单元测试会核对。

## 字体

只使用系统字体回退链，不分发字体文件。

## 第三方代码

仅开发期依赖，不进入构建产物 `dist/` 的运行时代码：Vite（MIT）、TypeScript（Apache-2.0）、Vitest（MIT）、fake-indexeddb（MIT）、@types/node（MIT）、Playwright（Apache-2.0）。
