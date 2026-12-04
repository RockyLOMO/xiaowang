---
name: paper-doll-system
description: Build or change the dress-up and character system of the current xiaowang game/ (纸娃娃) - the layered inline-SVG character renderer, outfit slots and item categories, wardrobe tiles, try-on versus committed outfit, pets and their accessories, and photo and album snapshots. Use for 角色、换装、纸娃娃、衣服、发型、妆容、配饰、鞋子、试衣间、试穿、宠物饰品、拍照、paper-doll-system.
---

# 纸娃娃与装扮系统（原版 game/）

## 1. 适用对象

原版 `game/` 的装扮系统：`game/src/scenes/salon.ts`（自由装扮 / 接待客人 / 时装秀 / 拍照）、`game/src/renderers/character.ts`（分层角色）、`game/src/renderers/wardrobe.ts`（衣饰小件）、`game/src/renderers/items.ts`（衣橱图标）、`game/src/renderers/pets.ts`（宠物与饰品）、`game/public/content/items.json`。没有图集、没有 `rig.json`、没有 `characters.json`、没有 `coverTags`。`game-next/` 的 Phaser 纸娃娃已冻结，本 Skill 不适用于它。

## 2. 什么时候用 / 不该用

- **用**：加或改物品、槽位、分类、衣橱格子、试衣间、时装秀、拍照、角色或宠物的画法。
- **不用**：素材清单、语音、许可 → `game-asset-pipeline`；界面排版、按钮、弹窗 → `game-ui-design`；英语听选题目、奖励、难度 → `educational-content`；明确要改 `game-next/` 的纸娃娃时才读 `references/history-game-next-phaser.md`（仅历史参考）。

## 3. 先读哪里

- `game/src/core/types.ts`：`SLOTS`（11 个槽位）、`Outfit = Record<Slot, string>`、`Look`、`Appearance`、`Expression`、`Pose`、`Species`、`ItemCategory`、`ItemDef`
- `game/public/content/items.json`：`categories`（`hair` / `dress` / `makeup` / `accessory` / `shoes` / `pet` 及其 `slots`）、`items`（`id`、`slot`、`en`、`zh`、`price`、`words`、`tags`、`assetId`，可选 `color` / `accent` / `shade` / `hairStyle` / `trim` / `gradient` / `glass` / `variant` / `none`）、`furniture`、`roomThemes`
- `game/src/renderers/character.ts` 与 `wardrobe.ts`；`game/src/scenes/salon.ts`；`game/src/core/default.ts` 的 `normalizeOutfit`；`game/src/core/progress.ts` 的 `fashionMatch` / `fashionReachable`
- `../../../docs/game/27-待实现事项与未验证清单.md`（衣柜搭配记忆等未实现项）
- 历史 Phaser 纸娃娃（骨架、锚点、coverTags、图集裁边）见 `references/history-game-next-phaser.md`，只在明确做 `game-next/` 时读。

## 4. 最小工作流

1. **数据**：槽位是固定的 11 个（`hairStyle`、`hairColor`、`dress`、`shoes`、`crown`、`bag`、`wings`、`wand`、`lips`、`blush`、`eyeshadow`），宠物饰品是第 12 个 `slot: 'petAcc'`（在 `ItemDef` 里，但不在 `SLOTS` 里）。`words` 必须是 `skills.json` 里存在的单词 id（`content.ts` 会校验），`tags` 用于时装秀主题（`fashionMatch` 按 `item.tags` 与 `theme.tags` 的交集计数）。加物品就往 `items.json` 的 `items` 里加，然后 `npm run manifest`。
2. **画法**：`renderCharacterSVG(look, content, opts)` 输出一个 `viewBox="0 0 320 400"` 的 SVG，层序固定——影子 → 翅膀 → 后发 → 耳朵 → 裙子 / 鞋 / 腿 / 手臂 → 脸与妆容 → 妆容细节 → 前发 → 头饰 → 手持物；每个实例的 `defs` id 带 `ch<n>` 前缀。P2 的新衣饰在 `wardrobe.ts`（`newDressSVG`、`newHairBack`、`NEW_BANGS`、`newCrownSVG`、`newShoeSVG`、`newBagSVG`、`newWingsSVG`、`newWandHead`、`newPetAccessory`），`character.ts` 先试这些再回退到内置画法。衣橱格子里的缩略图是 `renderItemIconSVG`（60×60），宠物是 `renderPetSVG`（100×100，脚底对齐）。
3. **试穿和提交分开**：`salon.ts` 里 `tryOn` + `overlay: Partial<Outfit>` 只改界面上的 `shownLook()`，不写存档；点「离开试衣间（恢复原样）」清空 `overlay`。不在试衣间时点已拥有的物品才 `game.do({ type: 'setOutfit', subject, outfit })`；未拥有的物品先弹 `unlockModal`（「先试试看」进试衣间、「去精品店」）。宠物饰品走 `petAccessory` 动作 + `petTry`。
4. **存档只存物品 id**：`Outfit` 是 `Record<Slot, string>`；读档时 `normalizeOutfit` 把不认识的 id 记进 `unknownIds` 并回退到默认造型。照片存的是 `look` 快照 + `svg` + 可选 `png`（`AlbumRecord`，画面由 `renderers/backgrounds.ts` 的 `composePhotoSVG` 拼）。
5. 改完先跑 `npm run typecheck` 和 `npm test`（`tests/unit/content.test.ts` 校验物品引用与渲染，`tests/unit/p1.test.ts` 校验新衣饰画得出来且不是拿别的图形顶替）。

## 5. 真实验收

- 端到端 `game/tests/e2e/02-salon-album.spec.ts`：自由装扮、试穿没买的衣服不写存档且离开即恢复、随机穿搭和卸妆只动已拥有的物品、接待客人、照片入册。
- `game/tests/e2e/22-ui-polish.spec.ts` 的美妆间部分：衣橱网格不出现半截卡片、桌面视口不滚动。
- 自己用浏览器走一遍并真的看截图：层序、遮挡、锚点、缩略图与上身是否一致；刷新后已提交的装扮保持、未提交的预览消失。
- `expectNoRawSvgText` / `expectUniqueIds`（`game/tests/e2e/helpers.ts`）确认 SVG 没被当文字显示、id 不冲突。

## 6. 失败出口

| 现象 | 怎么定位 | 报告什么 |
| --- | --- | --- |
| 身上出现默认件或「不戴」 | `normalizeOutfit` 拒绝了 id（清单里没有，或 `item.slot !== slot`） | 物品 id + 槽位 |
| 衣橱格子或舞台出现占位图（`art-missing`） | 清单里没有这条 `assetId` | assetId + `npm run manifest` 的输出 |
| 新衣服画成了旧蓬蓬裙 | `wardrobe.ts` 里 `DRESS_SHAPES[item.variant]` 与 `DRESS_BADGES[item.id]` 必须同时命中，否则 `newDressSVG` 返回空串回退 | 物品 id + `variant` |
| 试穿后刷新还在，或离开试衣间没恢复 | `tryOn` / `overlay` 泄漏进了 `setOutfit` | 复现步骤 + 存档里的 `outfit` |
| 同页多个角色渐变串色、id 重复 | 新加的 `defs` id 没带实例前缀 | `expectUniqueIds` 列出的 `id×次数` |
| 点物品不读英语 | 物品 `en` 改了但没补音频 | `npm run voice -- --only-missing` 的输出 |

## 7. 报告格式

```text
改动：<内容文件 / 渲染器 / 场景>
命令：<实际执行的命令与退出码>
验证：<单测与端到端 spec、截图路径 + 是否真的看过>
存档：<提交 / 试穿 / 刷新后的实际表现>
未验证：<项 + 原因>
```
