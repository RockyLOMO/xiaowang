/** 领域层共用的基础类型。这里只放纯数据定义，不放任何行为。 */

/** 难度档位：D1–D5 是「某个技能族」的难度，不是年级（docs/9 §4.3）。 */
export type Tier = 1 | 2 | 3 | 4 | 5;
export const TIERS: readonly Tier[] = [1, 2, 3, 4, 5];

export function isTier(value: unknown): value is Tier {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}

/** 学习证据的三种结果（docs/9 §4.5） */
export type Outcome = 'independent' | 'hinted' | 'skipped';
export const OUTCOMES: readonly Outcome[] = ['independent', 'hinted', 'skipped'];

/**
 * 完成时借助的通道：
 * - listening：真的听到了声音（本地语音或系统朗读成功播出）；
 * - reading：只看到英文文字或图片，没有声音，不能计作独立听力；
 * - manipulation：数学、摆放这类动手操作，没有听读通道。
 */
export type Modality = 'listening' | 'reading' | 'manipulation';

export type Subject = 'en' | 'math';
export const SUBJECTS: readonly Subject[] = ['en', 'math'];

/** 家长选择的课程范围：g1 一年级、g2 二年级、both 两者都学 */
export type Curriculum = 'g1' | 'g2' | 'both';
export const CURRICULA: readonly Curriculum[] = ['g1', 'g2', 'both'];

/** P1-A 已经实现、可以进入的场景。没实现的区域不在里面，也不显示成可以进入。 */
export const SCENE_IDS = ['town', 'home', 'salon', 'bakery', 'shop'] as const;
export type SceneId = (typeof SCENE_IDS)[number];
