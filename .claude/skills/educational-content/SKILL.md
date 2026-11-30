---
name: educational-content
description: Add or change xiaowang game-next learning content and question generators - English and maths skill families with D1–D5 tiers, parent curriculum scope, seeded generation, solvability, evidence (independent/hinted/skipped), reward tiers and the required seed-sample unit tests, per docs/9 §4, §6, §11.4–11.5 and §14.1. Use for 英语/数学题目, 难度, D1–D5, 技能族, generator, validator, 课程范围, 家长设置, 学习证据, 题目生成.
---

# 学习内容与题目生成（game-next）

规则来自 docs/9 §4（学习模型与五级难度）、§5–§7（各场景玩法）、§11.4（活动与题目引擎）、§11.5（证据与结算）、§14.1（测试）；有冲突以 docs/9 为准。

## 现状

`src/domain/generators/`、`src/domain/learning/`、`public/content/learning-levels.json` 等尚未实现（P0-R 第 5–6 项）。本文件目前只有规则。

## 动手前先确认

1. 这道题属于哪个**技能族**、哪一档。D1–D5 是「这个技能族」的难度，不是年级；例如计数的 D4 可以是百以内按组计数，不要求乘法。
2. **家长范围**：`curriculum`（g1 / g2 / both）、技能白名单、难度上限。它必须在订单生成、任务可解性、答题、奖励四处用同一套规则。
3. 这个技能族的 `maxImplementedTier`。没实现的档位不出现，也不展示高额奖励。

## 生成规则

- **通用**：用 seed 加技能族参数生成；题目指纹按目标和语义参数计算，不能用随机实例 ID 伪装新题。
- **数学**：先选合法的操作数和目标。找零金额必须能由面额表示；乘除先构造「组数 × 每组数量」，平均分必须整除；不出现超纲的负数、小数或除零。时间用 0–1439 的整数分钟，长度用整数毫米。订单的数量 × 单价与显示的单据一致。
- **英语**：按 wordId、主题、词性、可数性、冠词、复数、数量规则组合；优先用人工审核过的短句；禁止随机单词无语义拼接。听音题的候选里至少有一个可区分的干扰项，不能同时出现两张都符合指令的图。英文指令和道具的实际标签一致。
- **没有真实音频时**：换成听读或阅读题，并记录 `modality`，不能记作独立听力。跟读只鼓励，不做语音识别，不采集麦克风。

## 证据与奖励

- 三种结果：`independent`（首次提交正确，没看答案类提示）、`hinted`（错误后改正，或看了实质提示）、`skipped`。重听和允许的辅助操作不算提示。
- 一次任务里同一个技能族只更新一次难度；英数互不影响；混合科目按真实子步骤分别记录。
- 奖励按 docs/9 §9.2 的五档报价，接单时冻结档位、基础币、XP 和奖励版本。视图不能传金额或 `independent` 标记。

## 测试

- 每个生成器 × 每一档 × 每种课程范围，至少 300 个确定性 seed 样本：正确答案、唯一目标或全部合法解、无超纲、素材引用有效、所有权或借用规则成立。
- 单测放 `tests/unit/`，不 import Phaser。
- 改了题目后用 game-playtest 实际做一遍：关声音、用提示、跳过各来一次。
