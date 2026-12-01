/**
 * 甜品魔法屋的数物生成器（docs/9 §6.2 的 D1、D2）。
 * 数量都是正整数，盘子容量足够，目标一定摆得下；「添满」类订单的起点和目标都在范围内。
 */
import type { ContentCatalog } from '../content/catalog';
import { Rng } from '../rng';
import type { Tier } from '../model/base';
import type { GoalSnapshot } from '../tasks/challenge';
import { capitalize, numberWord, plural } from './english';

/** 可以一颗一颗放到盘子上的水果（都是 recipes.json 里的顶料） */
export const COUNTABLE_ITEMS = ['strawberry', 'blueberry', 'peach', 'cherry'] as const;

/** 十格阵：一个盘子 10 格；二十以内用两个十格阵 */
export const TRAY_CAPACITY = 10;

export interface BakeryContext {
  catalog: ContentCatalog;
  rng: Rng;
  tier: Tier;
  templateId: string;
}

/** 每种水果的量词：桃子论「个」，其余论「颗」 */
function measure(itemId: string): string {
  return itemId === 'peach' ? '个' : '颗';
}

export function generateBakeryCount(ctx: BakeryContext): GoalSnapshot[] {
  const { catalog, rng } = ctx;
  const items = catalog.raw.recipes.ingredients.filter((ingredient) => (COUNTABLE_ITEMS as readonly string[]).includes(ingredient.id));
  if (items.length === 0) throw new Error('CONTENT_NO_COUNTABLE_ITEMS');
  const pick = (): (typeof items)[number] => rng.pick(items);
  const base = { kind: 'countObjects' as const, id: 'g1', tier: ctx.tier, words: [] as string[] };

  if (ctx.templateId === 'bakery.count.place') {
    // D1：按数量装盘。一份或两份水果
    const lines = rng.chance(0.5) ? 1 : 2;
    const chosen = rng.sample(items, lines);
    const targets = chosen.map((item, index) => ({ tray: `t${index + 1}`, item: item.id, count: lines === 1 ? rng.int(2, 9) : rng.int(1, 6) }));
    const line = (item: (typeof items)[number], count: number): string => `${count}${measure(item.id)}${item.zh}`;
    const zh = lines === 1 ? `请在盘子里放 ${line(chosen[0], targets[0].count)}。` : `一号盘子放 ${line(chosen[0], targets[0].count)}，二号盘子放 ${line(chosen[1], targets[1].count)}。`;
    const english = (item: (typeof items)[number], count: number): string => `${numberWord(count)} ${count === 1 ? item.en : plural(item.en)}`;
    const text = lines === 1 ? `${capitalize(english(chosen[0], targets[0].count))}, please.` : `${capitalize(english(chosen[0], targets[0].count))} and ${english(chosen[1], targets[1].count)}, please.`;
    return [
      {
        ...base,
        skillIds: ['math.count'],
        prompt: { text, zh },
        fingerprint: `count:${ctx.templateId}:${targets.map((target) => `${target.item}x${target.count}`).sort().join('+')}`,
        trays: targets.map((target) => ({ id: target.tray, capacity: TRAY_CAPACITY })),
        prePlaced: [],
        targets,
      },
    ];
  }

  // D1 / D2：盘子里已经有几个，再添几个凑到需要的数量
  const item = pick();
  const wide = ctx.templateId === 'bakery.count.top_up_20';
  const have = wide ? rng.int(5, 9) : rng.int(3, 7);
  const need = wide ? rng.int(Math.max(11, have + 3), Math.min(18, have + 10)) : rng.int(have + 2, TRAY_CAPACITY);
  const count = `${need}${measure(item.id)}${item.zh}`;
  // 主技能族是 20 以内凑数（模板的门槛）；往二十以内添同时也练了 11–20 的计数，另外记一份证据
  const skills = wide ? ['math.add20', 'math.count'] : ['math.add20'];
  return [
    {
      ...base,
      skillIds: skills,
      prompt: {
        text: `I need ${numberWord(need)} ${plural(item.en)}, please.`,
        zh: `做蛋糕需要 ${count}，盘子里已经有 ${have}${measure(item.id)}啦，再放几颗呢？`,
      },
      fingerprint: `count:${ctx.templateId}:${item.id}:${have}>${need}`,
      trays: [{ id: 't1', capacity: wide ? TRAY_CAPACITY * 2 : TRAY_CAPACITY }],
      prePlaced: [{ tray: 't1', item: item.id, count: have }],
      targets: [{ tray: 't1', item: item.id, count: need }],
    },
  ];
}

/** 校验生成的目标；返回问题列表（空数组表示合法） */
export function validateBakeryGoal(goal: GoalSnapshot, catalog: ContentCatalog, tier: Tier): string[] {
  const errors: string[] = [];
  if (goal.kind !== 'countObjects') return ['类型不对'];
  if (goal.tier !== tier) errors.push('档位不对');
  const trayIds = new Set(goal.trays.map((tray) => tray.id));
  if (goal.trays.length === 0) errors.push('没有盘子');
  for (const tray of goal.trays) {
    if (tray.capacity <= 0 || !Number.isInteger(tray.capacity)) errors.push(`盘子 ${tray.id} 容量不对`);
  }
  const totals = new Map<string, number>();
  for (const target of goal.targets) {
    if (!trayIds.has(target.tray)) errors.push(`目标引用了不存在的盘子 ${target.tray}`);
    if (!catalog.ingredients.has(target.item)) errors.push(`目标引用了不存在的食材 ${target.item}`);
    if (!Number.isInteger(target.count) || target.count <= 0) errors.push(`目标数量必须是正整数：${target.count}`);
    totals.set(target.tray, (totals.get(target.tray) ?? 0) + target.count);
  }
  for (const [tray, total] of totals) {
    const capacity = goal.trays.find((entry) => entry.id === tray)?.capacity ?? 0;
    if (total > capacity) errors.push(`盘子 ${tray} 装不下 ${total} 个（容量 ${capacity}）`);
  }
  const targetOf = (tray: string, item: string): number => goal.targets.find((target) => target.tray === tray && target.item === item)?.count ?? 0;
  for (const pre of goal.prePlaced) {
    if (!trayIds.has(pre.tray)) errors.push(`预置引用了不存在的盘子 ${pre.tray}`);
    if (pre.count < 0 || pre.count > targetOf(pre.tray, pre.item)) errors.push(`预置数量 ${pre.count} 超过目标`);
  }
  if (goal.skillIds.length === 0) errors.push('没有技能族');
  for (const skill of goal.skillIds) {
    if (!catalog.families.has(skill)) errors.push(`技能族 ${skill} 不存在`);
  }
  if (!goal.prompt.text || !goal.prompt.zh) errors.push('缺少指令文本');
  if (!goal.fingerprint) errors.push('没有指纹');
  return errors;
}
