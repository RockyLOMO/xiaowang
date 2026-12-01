/**
 * 家长范围在生成、可解性、答题、奖励四处的同一套规则（docs/9 §4.4）。
 * 任何「这个技能族现在能不能练、最高能到第几档」的判断都必须从这里取，不在别处另写一份。
 */
import type { ContentCatalog } from '../content/catalog';
import type { ChallengeTemplate } from '../content/types';
import { fail, ok, type Result } from '../errors';
import { isTier, type Curriculum, type SceneId, type Subject, type Tier } from '../model/base';
import type { CharacterState, Settings, SkillStats } from '../model/state';
import { quoteRange, rewardQuote } from '../economy/rewards';

/** 课程范围：g1 只练 g1 的内容，g2 只练 g2 的内容，both 两者都练（沿用旧工程的取值） */
export function curriculumAllows(familyCurriculum: Curriculum, parentCurriculum: Curriculum): boolean {
  if (parentCurriculum === 'both') return true;
  return familyCurriculum === parentCurriculum;
}

/** 技能族是否在家长的主题白名单里；白名单为空表示全部允许 */
export function whitelisted(settings: Settings, familyId: string): boolean {
  return settings.skillWhitelist.length === 0 || settings.skillWhitelist.includes(familyId);
}

export interface SkillGate {
  allowed: boolean;
  /** 现在能用的最高档；allowed 为 false 时没有意义 */
  ceiling: Tier;
}

/** 某个技能族在当前设置下能不能练、最高到第几档（内容实现与家长上限取小） */
export function skillGate(catalog: ContentCatalog, settings: Settings, familyId: string): SkillGate {
  const family = catalog.families.get(familyId);
  if (!family || !curriculumAllows(family.curriculum, settings.curriculum) || !whitelisted(settings, familyId)) {
    return { allowed: false, ceiling: 1 };
  }
  return { allowed: true, ceiling: Math.min(family.maxImplementedTier, settings.tierCap[family.subject]) as Tier };
}

/** 委托模板用到的所有技能族都要被允许，可用档位取其中最小的 */
export function templateGate(catalog: ContentCatalog, settings: Settings, template: ChallengeTemplate): SkillGate {
  let ceiling: Tier = 5;
  for (const skill of template.skills) {
    const gate = skillGate(catalog, settings, skill);
    if (!gate.allowed) return { allowed: false, ceiling: 1 };
    ceiling = Math.min(ceiling, gate.ceiling) as Tier;
  }
  return { allowed: true, ceiling };
}

/** 某个技能族对这个角色实际可用的最高档：已开放档、家长上限、内容实现三者取小 */
export function effectiveTier(stats: SkillStats | undefined, gate: SkillGate): Tier {
  return Math.min(stats?.unlocked ?? 1, gate.ceiling) as Tier;
}

/** 模板的「主学科」：第一个技能族的学科 */
export function subjectOf(catalog: ContentCatalog, template: ChallengeTemplate): Subject {
  return catalog.families.get(template.skills[0])?.subject ?? 'math';
}

/** 能不能按这个档位接这份委托：技能族都在允许范围，档位不超过已经开放的档 */
export function canAcceptTier(
  catalog: ContentCatalog,
  settings: Settings,
  learning: Record<string, SkillStats>,
  template: ChallengeTemplate,
  tier: number,
): Result<{ unlocked: Tier }> {
  const gate = templateGate(catalog, settings, template);
  if (!gate.allowed) return fail('NOT_ALLOWED', '家长设置里没有开放这类练习');
  if (!isTier(tier) || tier !== template.tier) return fail('NOT_ALLOWED', '这份委托没有这个难度');
  let unlocked: Tier = 5;
  for (const skill of template.skills) {
    unlocked = Math.min(unlocked, effectiveTier(learning[skill], skillGate(catalog, settings, skill))) as Tier;
  }
  if (tier > unlocked) return fail('NOT_UNLOCKED', '这个难度还没有开放，先在低一点的难度练一练');
  return ok({ unlocked });
}

export type OfferReason = 'current' | 'review' | 'challenge';

export interface Offer {
  templateId: string;
  tier: Tier;
  reason: OfferReason;
  subject: Subject;
  title: string;
  label: string;
  /** 能拿到的星星币区间 */
  coins: { min: number; max: number };
  steps: number;
  npc: string;
  weight: number;
}

/** 内容采样的默认权重（docs/9 §4.5）：约 60% 当前推荐、30% 已学复习、10% 已开放挑战 */
export const OFFER_WEIGHTS: Record<OfferReason, number> = { current: 0.6, review: 0.3, challenge: 0.1 };
/** 离上次练这个技能超过这么久，复习的权重会适当提高。只影响推荐，不要求每天登录 */
const REVIEW_AFTER_MS = 20 * 60 * 60 * 1000;

/** 这个场景现在能接的委托，带推荐权重。不改变任何状态。 */
export function buildOffers(state: CharacterState, catalog: ContentCatalog, scene: SceneId, now: number): Offer[] {
  const settings = state.settings;
  const offers: Offer[] = [];
  for (const template of catalog.raw.challenges.templates) {
    if (template.scene !== scene) continue;
    const gate = templateGate(catalog, settings, template);
    if (!gate.allowed || template.tier > gate.ceiling) continue;
    // 任何一个技能族都还没开放到这一档的，不推荐
    const opened = Math.min(
      ...template.skills.map((skill) => effectiveTier(state.learning[skill], skillGate(catalog, settings, skill))),
    ) as Tier;
    if (template.tier > opened) continue;
    const primary = state.learning[template.skills[0]];
    const recommended = primary?.tier ?? 1;
    let reason: OfferReason = 'current';
    if (template.tier < recommended) reason = 'review';
    else if (template.tier > recommended) reason = 'challenge';
    // 比推荐高出两档以上的不出现，避免刚上手就被推太难的内容
    if (template.tier > recommended + 1) continue;
    const subject = subjectOf(catalog, template);
    let weight = OFFER_WEIGHTS[reason];
    if (reason === 'review' && (primary?.lastAt ?? 0) > 0 && now - (primary?.lastAt ?? 0) >= REVIEW_AFTER_MS) weight *= 1.5;
    if (settings.subjectRatio === 'math' && subject === 'math') weight *= 2;
    if (settings.subjectRatio === 'english' && subject === 'en') weight *= 2;
    offers.push({
      templateId: template.id,
      tier: template.tier,
      reason,
      subject,
      title: template.title,
      label: template.label,
      coins: quoteRange(rewardQuote(catalog, template.tier, template.lengthFactor, 'standard')),
      steps: template.steps.length,
      npc: template.npc,
      weight,
    });
  }
  // 权重大的排在前面；权重相同的保持内容里的先后顺序
  return offers.sort((a, b) => b.weight - a.weight);
}

/** 心愿板上最多展示的委托数 */
export const MAX_OFFERS = 3;
