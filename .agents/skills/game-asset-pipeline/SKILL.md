---
name: game-asset-pipeline
description: Add or change the assets of the current xiaowang game/ - inline SVG renderers, the generated asset manifest, English voice clips, and licence traceability for every assetId. Use for 新素材、素材、素材清单、manifest、渲染器、SVG、图标、语音、音频、声音包、许可、来源、CREDITS、game-asset-pipeline.
---

# 素材流水线（原版 game/）

## 1. 适用对象

原版 `game/` 的素材：运行时由 `game/src/renderers/*.ts` 生成的行内 SVG、脚本生成的 `game/public/assets/manifest.json`、三套英语朗读音频 `game/public/assets/audio/voice/<声音>/`，以及 `game/public/assets/CREDITS.md`。没有图集、没有 WebP / PNG 打包、没有 `art-src/`。`game-next/`、`game-s1/` 已冻结，本 Skill 不适用于它们。

## 2. 什么时候用 / 不该用

- **用**：加或改物品、家具、甜品、食材、居民、宠物、拍照背景、贴纸、界面图标的画法；改了 `public/content/*.json` 之后重建清单；加或补英语朗读片段、换声音包；核对来源与许可。
- **不用**：界面排版、按钮、弹窗 → `game-ui-design`；角色分层与换装 → `paper-doll-system`；题目与奖励 → `educational-content`；只想在浏览器里看素材 → `game-playtest`。不要为了「顺手」跑完整的 `npm run voice`（主声音 maisie 在线生成，整套约 70 分钟；只补缺失或过期的片段用 `npm run voice -- --only-missing`）。

## 3. 先读哪里

- `game/public/assets/CREDITS.md`（美术、音效、语音、字体、第三方代码的来源与授权）
- `game/scripts/gen-manifest.mjs`、`game/scripts/gen-voice.mjs`、`game/scripts/voices.mjs`、`game/scripts/check-voice.mjs`、`game/scripts/piper-batch.py`；语音目录 `game/src/core/voice-catalog.mjs`（要朗读的全部英文和拼句片段，单测和运行时逐项对拍）；`game/scripts/spoken-list.mjs` 是旧的 344 段基础名单（单测对拍用）
- `game/src/renderers/registry.ts`（`artSvg`：assetId → 渲染器）、`game/src/ui/art.ts`（`artNode` / `svgSpan`）、`game/src/renderers/uid.ts`（`scopeIds` / `svgUid`）
- `game/src/core/content.ts` 的 `validateContent` 与 `checkManifest`
- `../../../AGENTS.md` §2.8（素材同源、可追溯）；`../../../docs/game/27-待实现事项与未验证清单.md` §2（需要用户决定的事项）

## 4. 最小工作流

1. **清单是产物，不要手改**：改完内容或画法后运行 `npm run manifest`（= `node scripts/gen-manifest.mjs`）。`tests/unit/content.test.ts` 会核对内容、清单和真实文件三者一致。
2. **清单条目的真实字段**：内联 SVG（`type: 'svg-inline'`）是 `assetId`、`type`、`path`（`null`）、`renderer`、`key`、`width`、`height`、`anchor`、`license`、`source`、`version`、`status`；音频（`type: 'audio'`）只列已经入库的文件，除 `assetId`、`type`、`path`、`status`、`fallback`、`version` 外还带 `voice`、`category`、`tier`、`kind`、`bytes`（字节数）、`hash`（朗读文本的哈希）、`gen`（生成参数签名），`license` / `source` 是指向 `voices` 的引用。顶层还有 `version`、`note`、`catalog`（语音目录规模）、`voices`（每套声音的 `id`、`label`、`lang`、`default`、`sample`、`status`、`role`、`public`、`gen`、`license`、`source`）。语音目录里没有文件的片段不进清单，运行时查不到就退回设备语音。清单条目多，写成不带缩进的紧凑格式。`renderer` 的取值就是 `registry.ts` 里 `artSvg` 的 `case`（`character`、`item`、`furniture`、`roomTheme`、`food`、`ingredient`、`npc`、`pet`、`background`、`stickerFrame`、`icon`）；`anchor` 只有 `center`、`bottom-center`、`top-left`、`feet-center`。
3. **加一件物品 / 家具 / 甜品**：先在 `public/content/items.json`（或 `recipes.json`、`npcs.json`、`scenes.json`）里加定义并给 `assetId`（`item.<id>`、`furn.<id>`、`theme.<id>`、`food.<id>`、`ing.<id>`、`npc.<id>`、`pet.<id>`、`bg.<id>`、`sticker.<id>`、`ui.<图标>`），再在对应渲染器里画（`renderers/items.ts`、`furniture.ts`、`food.ts`、`npcs.ts`、`pets.ts`、`backgrounds.ts`、`icons.ts`；可复用的衣饰小件在 `wardrobe.ts`），最后 `npm run manifest`。
4. **画法要安全、不撞 id**：同一份图形一页出现多次时用 `scopeIds(markup, svgUid())` 给 `defs` 里的 id 加实例后缀；渲染器输出只走 `svgNode()` / `svgSpan()` / `artNode()`，不要把 SVG 字符串当 `h()` 的子节点。要换成手绘图片时只改清单条目（`type: 'image'` + `path` + 宽高 + 授权），`artNode` 会用 `<img>` 显示，存档不受影响——现在清单里还没有这种条目。
5. **语音**：要朗读的全部英文在 `src/core/voice-catalog.mjs`（`catalogEntries(raw)`；运行时 `Content.voicePlan(text)` 用同一份目录决定播哪些片段）。改了会朗读的英文后用 `npm run voice -- --only-missing`（按文本哈希和生成参数判断，只补缺失或过期的，已有的不重做），`--tier 1` 只处理第一批，`npm run voice -- cori-bright --only-missing` 换另一套；`npm run voice` 是整套重做。做完用 `npm run voice:check` 核对（主声音第一批必须齐全）。需要 Node 20+、`uvx`、`ffmpeg` / `ffprobe`；Piper（`piper-tts` 固定 1.9.0）离线生成，默认用 CPU，命令前加 `PIPER_ONNX_PROVIDER=dml` 用显卡（DirectML，不需要 CUDA；第一次用在 `game/.cache/piper-gpu-env/` 里建环境，比默认的 4 个 CPU 进程快约一倍，两种后端的输出一致），微软那套每次都要联网（默认 `--jobs 4` 并行，单段失败自动重试；中途断了再次运行 `--only-missing` 会接着上次做完的地方，断点记录在 `.cache/voice-progress.json`，不提交）。加声音包改 `scripts/voices.mjs` 的 `VOICES`。
6. **许可**：每个条目都要有 `license` 与 `source`（`checkManifest` 会查），`CREDITS.md` 与清单同步。默认（主）声音是 `maisie`（微软 Edge 在线语音 `en-GB-MaisieNeural`，声音表登记为 Female, Child，`edge-tts` 在线生成，随公开构建一起发布）；`cori-bright`（Piper，音调调高 15%，可随项目分发，依据见 `CREDITS.md`）是可选的第二套；`cori` 是旧声音，不再补新片段。
7. **运行时代码新增了会朗读的英文**（传给 `speakEn` / `speakAction` / `speakPrompt` 的句子，包括写死在界面代码里的文案表和拼出来的句子）：先在 `voice-catalog.mjs` 里登记，并在 `tests/unit/voiceCatalog.test.ts` 的「对拍」里加上（闭包里的文案按源码重新拼，或读源码逐条核对），再给主声音和 `cori-bright` 各补一次音频。漏了的话单测「主声音按语音目录做全」会失败，部署流水线跟着失败。新句子的 id 不要和已有的撞车：`It is 1 10.` 和 `It is 1:10.` 按文本生成的 id 相同，后登记的会被加后缀、已有片段被改名，这类用带前缀的显式 id。

## 5. 真实验收

- 在 `game/` 里 `npm test`：`tests/unit/content.test.ts` 校验 7 个内容文件与清单的结构和交叉引用、每个 assetId 都能在清单里找到、ready 的文件真实存在（含大小写）、每个内联 SVG 都能渲染出完整安全的图形且实例 id 不重名、图标与 `ICON_KEYS` 一致。
- `npm run typecheck`。
- 改了英文名或加了片段：跑完 `npm run voice -- --only-missing` 和 `npm run voice:check` 后，再跑 `npm run test:e2e -- tests/e2e/08-english.spec.ts` 和 `tests/e2e/23-voice-preload.spec.ts`（核对播放的片段、预加载后不再发请求）。
- 新画法必须在页面里真的出现并截图看过（`game-playtest`），不能只看渲染函数返回了字符串；`expectNoRawSvgText` / `expectUniqueIds` 用来抓 SVG 被当文字显示和 id 冲突。
- 声音只能机器检查（文件大小、时长、响度），请用户用人耳听一遍。

## 6. 失败出口

| 现象 | 怎么定位 | 报告什么 |
| --- | --- | --- |
| `validateContent` / `checkManifest` 报错 | 报错里的 `owner`（如「物品 X 引用了清单中不存在的素材 Y」） | 完整错误串 + 涉及的 `assetId` |
| 清单里 ready 的文件不存在 | 大小写或路径写错，或音频没生成 | `checkManifest` 的「素材文件不存在（注意大小写）」+ `path` |
| 画面出现占位图（`class="art-missing"`） | `registry.ts` 的 `artSvg` 找不到条目，或 `renderer` / `key` 对不上 | assetId + 清单条目 |
| 页面上出现 SVG 源码文字 | SVG 字符串被当成 `h()` 的子节点 | `expectNoRawSvgText` 抓到的片段 |
| `npm run voice` 失败 | 「找不到 uvx / ffmpeg」= 工具不在 PATH；下载校验不对 = Piper 模型缓存坏了（删 `game/.cache/piper/` 重试）；单段失败会打印 `失败 <key>（<text>）`；「合成中断」= 微软接口连续失败，已做完的保留 | 退出码 + 失败的片段名单；中断的过一会儿再运行 `--only-missing` 接着做 |

## 7. 报告格式

```text
改动：<内容文件 / 渲染器 / 脚本>
命令：<实际执行的命令与退出码>
清单：<新增或变化的 assetId、status、license / source>
验证：<npm test 结果、端到端 spec、截图路径 + 是否真的看过>
未验证：<项 + 原因；声音是否请人耳听过>
```
