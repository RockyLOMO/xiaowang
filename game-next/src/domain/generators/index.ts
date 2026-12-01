/**
 * 生成器的总入口。委托模板的 generator 字段对应这里的一个函数。
 * 所有生成器都是纯函数：同样的内容、同样的种子，生成完全一样的目标。
 */
import type { ContentCatalog } from '../content/catalog';
import type { ChallengeTemplate } from '../content/types';
import type { Tier } from '../model/base';
import type { Outfit } from '../model/look';
import type { Rng } from '../rng';
import type { GoalSnapshot } from '../tasks/challenge';
import { GENERATOR_IDS, type GeneratorId } from './registry';
import { generateBakeryCount, validateBakeryGoal } from './bakery';
import { generateSalonOutfit, validateSalonGoals } from './salon';

export interface GeneratorContext {
  catalog: ContentCatalog;
  rng: Rng;
  tier: Tier;
  templateId: string;
  /** 发出委托的居民此刻的造型（换装类生成器要避开客人已经穿着的物品） */
  npcOutfit: Partial<Outfit>;
}

export const GENERATORS: Record<GeneratorId, (ctx: GeneratorContext) => GoalSnapshot[]> = {
  'salon.outfit': generateSalonOutfit,
  'bakery.count': generateBakeryCount,
};

/** 模板的生成器 ID 是否在代码里真的实现了 */
export function hasGenerator(id: string): id is GeneratorId {
  return (GENERATOR_IDS as readonly string[]).includes(id);
}

export function generateGoals(template: ChallengeTemplate, catalog: ContentCatalog, rng: Rng, npcOutfit: Partial<Outfit>): GoalSnapshot[] {
  const generator = GENERATORS[template.generator as GeneratorId];
  if (!generator) throw new Error(`GENERATOR_NOT_IMPLEMENTED:${template.generator}`);
  const goals = generator({ catalog, rng, tier: template.tier, templateId: template.id, npcOutfit });
  // 生成器自己先校验一遍；不合格的目标不会进入存档
  const errors = validateGoals(template, goals, catalog);
  if (errors.length > 0) throw new Error(`GENERATED_GOALS_INVALID:${template.id}:${errors.join('; ')}`);
  return goals;
}

export function validateGoals(template: ChallengeTemplate, goals: readonly GoalSnapshot[], catalog: ContentCatalog): string[] {
  if (goals.length !== template.steps.length) return [`步骤数不对：模板 ${template.steps.length} 步，生成了 ${goals.length} 步`];
  const kinds = new Set(goals.map((goal) => goal.kind));
  if (kinds.size !== 1) return ['一份委托里的步骤必须是同一种活动'];
  for (const [index, goal] of goals.entries()) {
    if (goal.kind !== template.steps[index]!.kind) return [`第 ${index + 1} 步的活动类型不对`];
    // 模板列为门槛的技能族，每一步都必须真的考到，否则会出现「永远攒不够证据、永远升不了档」
    for (const skill of template.skills) {
      if (!goal.skillIds.includes(skill)) return [`第 ${index + 1} 步没有考到模板的门槛技能族 ${skill}`];
    }
  }
  // 听选要整份一起校验（多步之间的槽位、指令要互相吻合）；数物逐步校验
  if (kinds.has('listenSelect')) return validateSalonGoals(goals, catalog, template.tier);
  return goals.flatMap((goal) => validateBakeryGoal(goal, catalog, template.tier));
}
