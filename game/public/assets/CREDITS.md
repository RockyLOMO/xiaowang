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

- 清单里 `voice.en-US.*` 为 `pending` 状态：计划使用有适当授权的 TTS 工具批量生成或自行录制后放入 `assets/audio/voice/en-US/`。
- 语音文件入库前，游戏在朗读英语时退回到浏览器 / 系统自带的 `speechSynthesis`（**不保证离线可用**，不同设备效果不同），同时始终显示文字与图标，不阻塞游戏。
- 录制或生成语音后，请在清单中把对应条目改为 `status: "ready"` 并补充真实的 `license` 与 `source`。

## 字体

只使用系统字体回退链，不分发字体文件。

## 第三方代码

仅开发期依赖，全部 MIT 许可：Vite、TypeScript、Vitest、fake-indexeddb、Playwright。构建产物 `dist/` 不包含这些库的运行时代码。
