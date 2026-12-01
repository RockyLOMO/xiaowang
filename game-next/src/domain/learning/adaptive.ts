/**
 * 自适应难度（docs/9 §4.5）。每个角色、每个技能族各一份记录。
 * - 新技能从 D1 开始；
 * - 当前档最近 8 次有效尝试里至少 7 次独立完成、至少 4 种不同的题目指纹、最近 3 次都独立完成、前置没有缺口，就开放更高一档；
 * - 最近 5 次有效尝试里至少 3 次需要实质提示，或者玩家主动选了更简单的，就推荐低一档；已开放的档不收回；
 * - 升降之后冷却 3 个有效任务，避免来回跳；
 * - 跳过不算熟练，也不引起降档；
 * - 没有真正听到声音的听力题只记次数，不进难度窗口。
 */
import type { ContentCatalog } from '../content/catalog';
import { newSkillStats } from '../model/defaults';
import type { Modality, Outcome, Tier } from '../model/base';
import type { SkillAttempt, SkillStats } from '../model/state';
import type { StepEvidence } from '../tasks/challenge';
import type { SkillGate } from './scope';

/** 当前档的观察窗口和降档判断窗口 */
export const PROMOTION_WINDOW = 8;
export const DEMOTION_WINDOW = 5;
/** 升降档之后冷却多少个有效任务 */
export const COOLDOWN_TASKS = 3;
/** 开放更高一档需要的条件 */
export const PROMOTION_NEED = { independent: 7, distinctFingerprints: 4, recentIndependent: 3 };
export const DEMOTION_NEED = { hinted: 3 };
/** 前置技能族至少要有过这么多次独立完成，才算没有缺口 */
export const PREREQUISITE_INDEPENDENT = 3;

export interface LearningChange {
  skillId: string;
  kind: 'unlock' | 'down';
  tier: Tier;
}

/** 这种证据算不算这个技能族的「有效尝试」：听力必须真的听到了声音，阅读必须是读出来的 */
export function countsAsAttempt(skillId: string, modality: Modality): boolean {
  if (skillId.startsWith('en.listen.')) return modality === 'listening';
  if (skillId.startsWith('en.read.')) return modality === 'reading';
  return true;
}

const WORST_FIRST: readonly Outcome[] = ['skipped', 'hinted', 'independent'];

/**
 * 一次委托结算后，把各步的证据记进技能统计。同一个技能族在这次委托里只更新一次：
 * 多步都涉及它时取最弱的结果，指纹合并，避免「一句话里有 5 个词就升 5 次档」。
 */
export function recordEvidence(
  learning: Record<string, SkillStats>,
  evidence: readonly StepEvidence[],
  catalog: ContentCatalog,
  now: number,
): { learning: Record<string, SkillStats>; changes: LearningChange[] } {
  // 按技能族归并
  const merged = new Map<string, StepEvidence>();
  for (const step of evidence) {
    for (const skillId of step.skillIds) {
      const previous = merged.get(skillId);
      merged.set(skillId, previous ? mergeEvidence(previous, step) : step);
    }
  }
  const next: Record<string, SkillStats> = { ...learning };
  const changes: LearningChange[] = [];
  for (const [skillId, step] of merged) {
    if (!catalog.families.has(skillId)) continue;
    const previous = next[skillId] ?? newSkillStats();
    const counts = { ...previous.counts, [step.outcome]: previous.counts[step.outcome] + 1 };
    // 跳过：只记次数。不算熟练，也不参与降档
    if (step.outcome === 'skipped') {
      next[skillId] = { ...previous, counts, lastAt: now };
      continue;
    }
    if (!countsAsAttempt(skillId, step.modality)) {
      next[skillId] = { ...previous, counts, lastAt: now };
      continue;
    }
    let stats = withAttempt(previous, step, now);
    if (stats.cooldown > 0) {
      stats = { ...stats, cooldown: stats.cooldown - 1 };
    } else if (canUnlock(stats, catalog.families.get(skillId)!.prerequisites ?? [], next)) {
      const ceiling = Math.min(catalog.families.get(skillId)!.maxImplementedTier, 5) as Tier;
      if (stats.unlocked < ceiling) {
        const tier = (stats.unlocked + 1) as Tier;
        stats = { ...stats, unlocked: tier, tier, current: [], recent: [], cooldown: COOLDOWN_TASKS };
        changes.push({ skillId, kind: 'unlock', tier });
      }
    } else if (stats.tier > 1 && shouldRecommendEasier(stats)) {
      const tier = (stats.tier - 1) as Tier;
      stats = { ...stats, tier, current: [], recent: [], cooldown: COOLDOWN_TASKS };
      changes.push({ skillId, kind: 'down', tier });
    }
    next[skillId] = stats;
  }
  return { learning: next, changes };
}

/** 两次证据合并成一次：取较弱的结果，指纹和单词并起来 */
function mergeEvidence(a: StepEvidence, b: StepEvidence): StepEvidence {
  return {
    ...a,
    outcome: WORST_FIRST.indexOf(a.outcome) <= WORST_FIRST.indexOf(b.outcome) ? a.outcome : b.outcome,
    fingerprint: a.fingerprint === b.fingerprint ? a.fingerprint : `${a.fingerprint}+${b.fingerprint}`,
    words: [...new Set([...a.words, ...b.words])],
  };
}

function withAttempt(stats: SkillStats, step: StepEvidence, now: number): SkillStats {
  const attempt: SkillAttempt = { outcome: step.outcome, fingerprint: step.fingerprint, at: now };
  // 同一个题目指纹的短期重复不算新的独立证据：不进升档记录
  const recentRepeat = stats.current.slice(-3).some((entry) => entry.outcome === 'independent' && entry.fingerprint === step.fingerprint);
  const current = step.outcome === 'independent' && recentRepeat ? stats.current : [...stats.current, attempt].slice(-PROMOTION_WINDOW);
  return {
    ...stats,
    current,
    recent: [...stats.recent, attempt].slice(-DEMOTION_WINDOW),
    counts: { ...stats.counts, [step.outcome]: stats.counts[step.outcome] + 1 },
    lastAt: now,
  };
}

/** 是否满足开放更高一档的全部条件 */
export function canUnlock(stats: SkillStats, prerequisites: readonly string[], learning: Record<string, SkillStats>): boolean {
  const current = stats.current;
  if (current.length < PROMOTION_WINDOW) return false;
  const independent = current.filter((entry) => entry.outcome === 'independent');
  if (independent.length < PROMOTION_NEED.independent) return false;
  if (new Set(independent.map((entry) => entry.fingerprint)).size < PROMOTION_NEED.distinctFingerprints) return false;
  if (!current.slice(-PROMOTION_NEED.recentIndependent).every((entry) => entry.outcome === 'independent')) return false;
  return prerequisites.every((id) => (learning[id]?.counts.independent ?? 0) >= PREREQUISITE_INDEPENDENT);
}

/** 最近几次是否总是需要提示，应该推荐低一档（跳过不计入） */
export function shouldRecommendEasier(stats: SkillStats): boolean {
  if (stats.recent.length < DEMOTION_WINDOW) return false;
  return stats.recent.filter((entry) => entry.outcome === 'hinted').length >= DEMOTION_NEED.hinted;
}

/** 玩家主动选了更简单的委托：推荐档降一格，已开放的档不变 */
export function preferEasier(learning: Record<string, SkillStats>, skillIds: readonly string[]): Record<string, SkillStats> {
  const next = { ...learning };
  for (const skillId of skillIds) {
    const stats = next[skillId];
    if (!stats || stats.tier <= 1) continue;
    next[skillId] = { ...stats, tier: (stats.tier - 1) as Tier, current: [], recent: [], cooldown: COOLDOWN_TASKS };
  }
  return next;
}

/** 技能统计给界面看的摘要：当前档、已开放档、上限 */
export function tierSummary(stats: SkillStats | undefined, gate: SkillGate): { tier: Tier; unlocked: Tier; ceiling: Tier } {
  return { tier: stats?.tier ?? 1, unlocked: Math.min(stats?.unlocked ?? 1, gate.ceiling) as Tier, ceiling: gate.ceiling };
}
