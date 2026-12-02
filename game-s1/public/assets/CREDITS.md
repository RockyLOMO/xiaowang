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

英语的单词和物品名（"strawberry"、"pink dress"）有三套声音，每段一个 MP3，放在 `assets/audio/voice/<声音>/`，由 `scripts/gen-voice.mjs` 生成。
家长可以在家长中心切换，也可以选「设备自带」。英语句子和中文朗读没有音频文件，用浏览器 / 系统自带的 `speechSynthesis`
（**不保证离线可用**，不同设备效果不同）；无论有没有声音，界面始终显示文字与图标，不阻塞游戏。

| 声音包 | 来源 | 授权 |
| --- | --- | --- |
| `maisie` 微软女童声（英音） | Microsoft Edge 在线语音 en-GB-MaisieNeural，经 edge-tts 生成 | **未确认**：微软没有明确说明这种语音输出能不能对外分发。自己家里用没有问题；对外公开发布前请先确认，或把默认声音换成下面两套（改 `scripts/voices.mjs` 里的 `default`，再运行 `npm run manifest`） |
| `cori` 英音女声（Piper） | 开源工具 Piper 1.8.0 + 声音模型 en_GB-cori-high（huggingface.co/rhasspy/piper-voices），在本机离线生成 | 可随项目分发：模型用 LibriVox 的公有领域录音训练（见模型卡 MODEL_CARD），Piper 本身是 MIT 许可 |
| `cori-bright` 英音女声·调亮（Piper） | 同 `cori`，再用 ffmpeg rubberband 把音调调高 15% | 同上 |

来源和授权同时登记在素材清单里（`manifest.json` 的 `voices` 和 `voice.<声音>.<片段>` 条目）。新增或替换声音时两边一起更新，单元测试会核对。

## 字体

只使用系统字体回退链，不分发字体文件。

## 第三方代码

仅开发期依赖，全部 MIT 许可：Vite、TypeScript、Vitest、fake-indexeddb、Playwright。构建产物 `dist/` 不包含这些库的运行时代码。
