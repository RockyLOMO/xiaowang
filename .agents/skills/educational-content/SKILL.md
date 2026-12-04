---
name: educational-content
description: Add or change the learning content and question generators of the current xiaowang game/ - English wish sentences and the word list, maths templates with star tiers and difficulty levels, parent curriculum scope and wish ratio, seeded generation and solvability, evidence (independent / hinted / skipped), reward rules and the unit tests that pin them. Use for 英语、数学、题目、难度、星级、课程范围、家长设置、学习证据、奖励、题目生成、educational-content.
---

# 学习内容与题目生成（原版 game/）

## 1. 适用对象

原版 `game/` 的英语和数学内容：`game/src/core/english.ts`、`englishTopics.ts`、`mathgen.ts`、`playActivities.ts`、`learning.ts`、`tiers.ts`、`quests.ts`、`rules.ts`，内容包 `game/public/content/skills.json`、`quests.json`、`items.json`、`economy.json`，以及家长设置 `game/src/scenes/parent.ts`。难度是「星级 1–3」加「数学难度档 0–2」，没有 D1–D5，也没有 `learning-levels.json`。`game-next/`、`game-s1/` 已冻结，本 Skill 不适用于它们。

## 2. 什么时候用 / 不该用

- **用**：加或改单词、句型、英语屋主题、数学模板、难度档、心愿模板、奖励数值、家长课程范围与学科比例、学习记录。
- **不用**：素材、语音文件、清单 → `game-asset-pipeline`；界面排版与弹窗 → `game-ui-design`；装扮 → `paper-doll-system`；只想在浏览器里把题做一遍 → `game-playtest`。

## 3. 先读哪里

- `game/src/core/types.ts`：`Tier`、`MathTemplateId`、`MATH_TEMPLATE_IDS`、`CASHIER_MATH_TEMPLATE_IDS`、`Outcome`、`SkillStat`、`StepDef`、`SettingsRecord`
- `game/src/core/mathgen.ts`（`generateMathTask` + `validateMathTask`）、`tiers.ts`（`TIER_MATH`、`tierPool`、`tierLevel`）、`learning.ts`（`recordLearning`、`adjustLevel`、`templatesForCurriculum`、`levelCapFor`）
- `game/src/core/english.ts`（`makeEnglishWish`、`renderPattern`、`articleFor`、`prepositionLine`）、`englishTopics.ts`（英语屋的 14 个主题）
- `game/src/core/quests.ts`（`offerWishes`、`resolveParams`、`isQuestSolvable`）、`rules.ts`（`grantReward`、`grantBonus`、`completeQuest`，以及 `learning` / `orderServed` / `localOrder` / `englishSet` / `gardenBouquet` / `shopHelp` 分支）
- 内容与设置：`public/content/skills.json`（160 个单词、35 个句型，`verified: false`）、`quests.json`（61 个模板）、`economy.json`、`src/scenes/parent.ts`
- `../../../docs/game/17-P2原版玩法深化与内容扩容实施方案.md`、`../../../docs/game/19-P2后续玩法与英语优先双语交互实施方案.md`、`../../../docs/game/27-待实现事项与未验证清单.md`

## 4. 最小工作流

1. **先定位置**：英语听选在美妆间（`salon.ts` 调 `makeEnglishWish`）；数学在收银台（`generateMathTask`）；六个小游戏在 `playActivities.ts` + `validActivityProof`；英语屋在 `englishTopics.ts` + `englishSet` 动作。
2. **技能 id 只有四种前缀**：`en.word.<skills.json 里的单词 id>`（来自物品 / 家具的 `words`）、`en.pattern.<句型 id>`（英语屋短句模式）、`en.pet.<动作>`、`math.<templateId>`。星级是 `Tier = 1 | 2 | 3`；数学另有难度档 `level 0–2`（`clampLevel`），实际出题档位 = `tierLevel(tier, templateId, level)`，受 `TIER_MATH` 的 `floor` / `cap` 和 `levelCapFor(curriculum, templateId)` 限制。
3. **家长范围**：`curriculum`（`g1` / `g2` / `both`）决定可用模板（一年级 `add20` / `change` / `count` / `shape`，二年级 `mul` / `share` / `add100` / `change` / `measure`）；`subjectRatio`（`even` / `math` / `english`）只影响心愿板的排序（`offerWishes` 的 `prefer`）。出题、可解性、答题、奖励四处必须用同一套规则。
4. **生成与可解**：所有随机走 `Rng`（`src/core/rng.ts`，种子是字符串，例如 `${characterId}:${cursor}:${templateId}`、`activityRng` 的 `${questId}:${stepIndex}`），不要用 `Math.random` 出题。数学题生成后必须过 `validateMathTask`（答案非负整数、面额可凑、平均分整除、图形与测量数据自洽）；心愿上板前过 `isQuestSolvable`；小游戏提交过 `validActivityProof`。
5. **证据与奖励**：结果只有 `independent` / `hinted` / `skipped`（`Outcome`）。`recordLearning` 记进 `LearningRecord.skills`，`adjustLevel` 连续 5 次独立升一档、`hinted` 降一档、`skipped` 不动。奖励在 `rules.ts` 的 `grantReward`（按事件 id 幂等，`localOrder` / `gardenBouquet` 另有 `assertFresh`，重复提交抛 `ORDER_DONE`），数值在 `economy.json`（`tierRewards`、`listenBonus`、`englishRound`、`gardenBouquet`、`shopHelp`）。视图不传金额；`englishSet` 只传「这一组是否全部独立完成」的布尔值，发多少、同一组发几次都由规则决定。
6. **口径不一致的地方先确认再改**：英语屋用 `VoiceEngine.canSpeakEnglish` 判定能不能听，不能听时题目直接显示英文且一定记 `hinted`；美妆间的 `readFirst`（没有语音时显示英文）不改 `hinted`，仍可能记 `independent`。要统一口径就改代码并补测试。
7. 改完跑 `npm test` 和 `npm run typecheck`。

## 5. 真实验收

- `npm test`：`tests/unit/content.test.ts`（内容结构与交叉引用）、`mathgen.test.ts`（每个模板 × 每档 1000 个固定种子全部合法、可复现、与真实订单一致、课程范围）、`p1.test.ts`（三档 × 三种课程范围 × 300 个种子、星级奖励、图形与测量模板）、`p2.test.ts`、`n0.test.ts`、`playActivities.test.ts`（活动生成稳定可解、验证真实交换且只领奖一次）、`quests.test.ts`（每个模板 1000 个种子的可解性）、`rules.test.ts`（奖励幂等、学习记录与设置）。
- 端到端（在 `game/` 里 `npm run test:e2e -- <spec>`）：`tests/e2e/08-english.spec.ts`、`10-p1-tiers-english.spec.ts`、`17-n3-english.spec.ts`（英语屋与星级奖励）、`03-bakery-shop.spec.ts`（收银台各输入方式）、`12-p2-content.spec.ts`、`18-play-quests.spec.ts`（小游戏）、`05-parent-center.spec.ts`（家长范围与比例）。
- 真实做题：关声音、看提示、跳过各走一遍，用 `helpers.ts` 的 `skillsOf` 直接读 IndexedDB，确认记下的 `independent` / `hinted` / `skipped` 与界面一致。
- 报告里写清哪些只过了单测、哪些实际跑过。

## 6. 失败出口

| 现象 | 怎么定位 | 报告什么 |
| --- | --- | --- |
| `validateContent` 报「物品 X 引用了不存在的单词 Y」 | `items.json` 的 `words` 与 `skills.json` 不同步 | 完整错误串 |
| `validateMathTask` 返回非空 | 抄下错误串（如「平均分数据不一致」「面额无法凑出答案」） | `templateId`、`level`、`hint` 与错误串 |
| 心愿上不了板 | `canStart` 或 `isQuestSolvable` 拒绝，看是哪一步（`dress` 缺物品、`catwalk` 主题单品不够、`petPlace` 家具不能放宠物） | 模板 id + 步骤类型 |
| 同一单发两次奖励 | 事件 id 不唯一（`grantReward` 靠 `claimedEventIds` 幂等） | 事件 id 与 `claimedEventIds` |
| 难度不升不降 | `adjustLevel` 的 key 必须是 `math.<templateId>`；`levelCapFor` 会把一年级的「找零」限制在 1 档 | key + 当前 `levels` / `streaks` |
| 英文句子和中文提示对不上 | `makeEnglishWish` 的句型槽位数或 `kinds` 与目标不匹配，会退回 `joinAll` | `patternId`、`targets` |
| 没有语音却记成独立听力 | 看 `canSpeakEnglish` / `readFirst` 两条判定 | 当时的声音来源与记录的 `outcome` |

## 7. 报告格式

```text
改动：<内容文件 / 规则核心文件>
命令：<实际执行的命令与退出码>
验证：<单测与端到端 spec、种子数、实际做题的结果>
数值：<涉及的星级 / 难度档 / 奖励数值与来源文件>
未验证：<项 + 原因>
```
