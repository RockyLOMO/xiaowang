/**
 * 学习记录与自适应难度。只做本地记录，不贴任何标签。
 * 三类结果：independent（独立完成）、hinted（看了提示后完成）、skipped（跳过）。
 */
import type { MathTemplateId, Outcome, LearningRecord, SettingsRecord, SkillStat } from './types';
import { MATH_TEMPLATE_IDS } from './types';

const MAX_RECENT = 80;

export function emptyStat(): SkillStat {
  return { independent: 0, hinted: 0, skipped: 0 };
}

export function statOf(learning: LearningRecord, skillId: string): SkillStat {
  let s = learning.skills[skillId];
  if (!s) {
    s = emptyStat();
    learning.skills[skillId] = s;
  }
  return s;
}

export function recordLearning(
  learning: LearningRecord,
  skillIds: readonly string[],
  outcome: Outcome,
  now: number,
  label = '',
): void {
  for (const id of skillIds) statOf(learning, id)[outcome] += 1;
  if (skillIds.length) {
    learning.recent.push({ at: now, skillId: skillIds[0], outcome, label });
    if (learning.recent.length > MAX_RECENT) learning.recent.splice(0, learning.recent.length - MAX_RECENT);
  }
}

export function levelOf(learning: LearningRecord, key: string, cap = 2): number {
  return Math.max(0, Math.min(cap, learning.levels[key] ?? 0));
}

/**
 * 自适应难度：连续 5 次独立答对升一档；第一次就答错（后来靠提示完成）降一档。
 * 「跳过」不改变难度。
 */
export function adjustLevel(learning: LearningRecord, key: string, outcome: Outcome, cap = 2): number {
  if (outcome === 'skipped') return levelOf(learning, key, cap);
  if (outcome === 'independent') {
    const streak = (learning.streaks[key] ?? 0) + 1;
    learning.streaks[key] = streak;
    if (streak >= 5) {
      learning.streaks[key] = 0;
      learning.levels[key] = Math.min(cap, levelOf(learning, key, cap) + 1);
    }
  } else {
    learning.streaks[key] = 0;
    learning.levels[key] = Math.max(0, levelOf(learning, key, cap) - 1);
  }
  return learning.levels[key];
}

/**
 * 家长选择的课程范围对应的数学模板。
 * 一年级：凑十加、找零、数一数、认识图形；二年级：表内乘法、平均分、百以内加法、找零、厘米测量。
 */
export function templatesForCurriculum(curriculum: SettingsRecord['curriculum']): MathTemplateId[] {
  if (curriculum === 'g1') return ['add20', 'change', 'count', 'shape'];
  if (curriculum === 'g2') return ['mul', 'share', 'add100', 'change', 'measure'];
  return [...MATH_TEMPLATE_IDS];
}

export function curriculumAllows(curriculum: SettingsRecord['curriculum'], templateId: MathTemplateId): boolean {
  return templatesForCurriculum(curriculum).includes(templateId);
}

/** 一年级范围里「找零」只练 10 元 / 20 元 */
export function levelCapFor(curriculum: SettingsRecord['curriculum'], templateId: MathTemplateId): number {
  return curriculum === 'g1' && templateId === 'change' ? 1 : 2;
}

/** 某学科独立完成的次数（用于贴纸与报告） */
export function independentCount(learning: LearningRecord, skillIds: readonly string[]): number {
  let n = 0;
  for (const id of skillIds) n += learning.skills[id]?.independent ?? 0;
  return n;
}
