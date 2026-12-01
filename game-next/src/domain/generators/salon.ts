/**
 * 美妆衣帽间的听选生成器（docs/9 §6.1）。
 * 每一档都保证：候选里只有一件符合指令；干扰项和目标不共用任何英文词；
 * 目标不是客人此刻已经穿着的那一件。找不到足够多互不混淆的候选时就减少候选，绝不生成无解的委托。
 */
import type { ContentCatalog } from '../content/catalog';
import type { ItemDef, ItemSlot } from '../content/types';
import { Rng } from '../rng';
import type { Tier } from '../model/base';
import type { Outfit, Slot } from '../model/look';
import type { GoalSnapshot, ListenSelectGoal, Prompt } from '../tasks/challenge';
import { capitalize, colorWordsOf, kindOfSlot, patternFits, renderPattern } from './english';

/** 可以作为换装目标的槽位。发型在 P1-A 先不进委托（客人不换发型）。 */
export const SALON_TARGET_SLOTS: readonly ItemSlot[] = ['dress', 'shoes', 'crown', 'bag', 'wings', 'wand'];

/** 可以穿在角色身上的物品（槽位是角色身上的 11 个之一，不是宠物饰品） */
export type WearableItem = ItemDef & { slot: Slot };

function isWearable(item: ItemDef): item is WearableItem {
  return item.slot !== 'petAcc';
}

/** 每一档的候选数量范围 */
const CANDIDATE_COUNT: Record<Tier, [number, number]> = { 1: [2, 3], 2: [2, 3], 3: [2, 3], 4: [2, 3], 5: [2, 3] };

export interface SalonContext {
  catalog: ContentCatalog;
  rng: Rng;
  tier: Tier;
  /** 客人此刻的造型，目标不能和它一样 */
  npcOutfit: Partial<Outfit>;
}

function sharesWords(a: ItemDef, b: ItemDef): boolean {
  return a.words.some((word) => b.words.includes(word));
}

/** 可作目标的物品：在目标槽位里、有英文说法、至少有一个词、不是「不戴」 */
export function salonTargets(catalog: ContentCatalog): WearableItem[] {
  return catalog.raw.items.items.filter(
    (item): item is WearableItem => SALON_TARGET_SLOTS.includes(item.slot) && !item.none && item.words.length > 0 && isWearable(item),
  );
}

/**
 * 挑候选：目标加上若干干扰项。干扰项不和目标共用英文词（所以不会也符合指令），
 * 优先从同一个槽位里挑（一排裙子里选一条），不够时再从别的槽位补。
 */
export function pickCandidates(rng: Rng, pool: readonly WearableItem[], target: WearableItem, excludeIds: readonly string[], size: number): WearableItem[] {
  const valid = pool.filter((item) => item.id !== target.id && !excludeIds.includes(item.id) && !sharesWords(item, target));
  const same = rng.shuffle(valid.filter((item) => item.slot === target.slot));
  const other = rng.shuffle(valid.filter((item) => item.slot !== target.slot));
  // 同槽位的排在前面：候选看起来是「同一类东西里挑一件」，对比清楚
  const ordered = [...same, ...other];
  const picked: WearableItem[] = [];
  for (const item of ordered) {
    if (picked.length >= size - 1) break;
    // 干扰项之间也不共用词，免得两件干扰项看起来是「同一类答案」
    if (picked.every((entry) => !sharesWords(entry, item))) picked.push(item);
  }
  return rng.shuffle([target, ...picked]);
}

function oneSlotPatterns(catalog: ContentCatalog, kinds: readonly string[], ids: readonly string[]) {
  return catalog.raw.skills.patterns.filter((pattern) => pattern.slots === 1 && ids.includes(pattern.id) && patternFits(pattern, kinds));
}

function twoSlotPatterns(catalog: ContentCatalog) {
  return catalog.raw.skills.patterns.filter((pattern) => pattern.slots === 2 && ['salon.two', 'wouldlike', 'want2', 'canhave'].includes(pattern.id));
}

/**
 * 这道题考到的技能族。
 * en.listen.clothes 是每道题都考的主技能族（听懂关于衣物的英语要求），也是委托模板的门槛；
 * 目标带颜色词时另外记一份 en.listen.color 的证据，但它不单独设门槛。
 */
function skillsFor(catalog: ContentCatalog, target: ItemDef): string[] {
  const skills = ['en.listen.clothes'];
  if (colorWordsOf(catalog, target.words).length > 0) skills.push('en.listen.color');
  return skills;
}

function goalOf(
  catalog: ContentCatalog,
  rng: Rng,
  tier: Tier,
  id: string,
  target: WearableItem,
  prompt: Prompt,
  skillIds: string[],
  fingerprint: string,
  excludeIds: readonly string[],
): ListenSelectGoal {
  const [min, max] = CANDIDATE_COUNT[tier];
  const pool = salonTargets(catalog);
  // 候选不够 2 件时（内容太少）退化为只有目标本身——仍然可解
  let candidates = pickCandidates(rng, pool, target, excludeIds, rng.int(min, max));
  if (candidates.length < 2) candidates = pickCandidates(rng, pool, target, excludeIds.includes(target.id) ? [] : [target.id], 2);
  return {
    kind: 'listenSelect',
    id,
    skillIds,
    tier,
    prompt,
    fingerprint,
    words: target.words,
    slot: target.slot,
    candidates: candidates.map((item) => item.id),
    correct: [target.id],
  };
}

/** 生成一份换装委托的目标。返回的目标按先后顺序排列；无序的多目标由活动本身允许任意顺序完成。 */
export function generateSalonOutfit(ctx: SalonContext): GoalSnapshot[] {
  const { catalog, rng, tier, npcOutfit } = ctx;
  const pool = salonTargets(catalog);
  // 客人正穿着的那件不能当目标（选了也看不出变化）
  const fresh = pool.filter((item) => npcOutfit[item.slot] !== item.id);
  const targets = fresh.length ? fresh : pool;
  const worn = (item: WearableItem): string => npcOutfit[item.slot] ?? '';

  if (tier === 1) {
    const target = rng.pick(targets);
    const colors = colorWordsOf(catalog, target.words);
    // 多数时候念颜色词（Pink!），否则念名词（Dress!）
    const wordId = colors.length > 0 && rng.chance(0.6) ? rng.pick(colors) : rng.pick(target.words);
    const word = catalog.words.get(wordId)!;
    const isColor = word.theme === 'color';
    const prompt: Prompt = { text: `${capitalize(word.en)}!`, zh: isColor ? `要${word.zh}的！` : `要${word.zh}！` };
    // D1 只考念出来的那个词：念颜色才记颜色证据，念名词就只记衣物
    const skills = isColor ? ['en.listen.clothes', 'en.listen.color'] : ['en.listen.clothes'];
    return [goalOf(catalog, rng, tier, 'g1', target, prompt, skills, `listen:1:${wordId}:${target.id}`, [worn(target)])];
  }

  if (tier === 2) {
    const target = rng.pick(targets);
    const pattern = rng.pick(oneSlotPatterns(catalog, [kindOfSlot(target.slot)], ['salon.one', 'want', 'wear', 'like']));
    const sentence = renderPattern(pattern, [target.en], [target.zh]);
    const prompt: Prompt = { text: sentence.en, zh: sentence.zh };
    return [goalOf(catalog, rng, tier, 'g1', target, prompt, skillsFor(catalog, target), `listen:2:${pattern.id}:${target.id}`, [worn(target)])];
  }

  // D3、D4：两件不同槽位的物品
  const first = rng.pick(targets);
  const secondChoices = targets.filter((item) => item.slot !== first.slot);
  const second = secondChoices.length ? rng.pick(secondChoices) : rng.pick(targets.filter((item) => item.id !== first.id));

  if (tier === 3) {
    // 一句话里要两件东西，先后不限
    const pattern = rng.pick(twoSlotPatterns(catalog));
    const sentence = renderPattern(pattern, [first.en, second.en], [first.zh, second.zh]);
    const prompt: Prompt = { text: sentence.en, zh: sentence.zh };
    const fingerprint = `listen:3:${pattern.id}:${[first.id, second.id].sort().join('+')}`;
    return [
      goalOf(catalog, rng, tier, 'g1', first, prompt, skillsFor(catalog, first), `${fingerprint}:${first.id}`, [worn(first), second.id]),
      goalOf(catalog, rng, tier, 'g2', second, prompt, skillsFor(catalog, second), `${fingerprint}:${second.id}`, [worn(second), first.id]),
    ];
  }

  // D4：两步顺序指令，先做第一步再做第二步
  const firstSentence = renderPattern(catalog.patterns.get('salon.first')!, [first.en], [first.zh]);
  const thenSentence = renderPattern(catalog.patterns.get('salon.then')!, [second.en], [second.zh]);
  return [
    goalOf(catalog, rng, tier, 'g1', first, { text: firstSentence.en, zh: firstSentence.zh }, skillsFor(catalog, first), `listen:4:salon.first:${first.id}`, [worn(first), second.id]),
    goalOf(catalog, rng, tier, 'g2', second, { text: thenSentence.en, zh: thenSentence.zh }, skillsFor(catalog, second), `listen:4:salon.then:${second.id}`, [worn(second), first.id]),
  ];
}

/** 校验生成的目标是否合法；返回问题列表（空数组表示合法）。单测对每个档位、每个种子都会调用它。 */
export function validateSalonGoals(goals: readonly GoalSnapshot[], catalog: ContentCatalog, tier: Tier): string[] {
  const errors: string[] = [];
  if (goals.length === 0) errors.push('没有目标');
  const answers: WearableItem[] = [];
  goals.forEach((goal, index) => {
    const path = `goals[${index}]`;
    if (goal.kind !== 'listenSelect') {
      errors.push(`${path}: 类型不对`);
      return;
    }
    if (goal.tier !== tier) errors.push(`${path}: 档位不对`);
    if (goal.correct.length !== 1) errors.push(`${path}: 应该恰好有一个正确答案`);
    for (const id of goal.candidates) {
      if (!catalog.items.has(id)) errors.push(`${path}: 候选 ${id} 不存在`);
    }
    for (const id of goal.correct) {
      if (!goal.candidates.includes(id)) errors.push(`${path}: 正确答案 ${id} 不在候选里`);
    }
    const answer = catalog.items.get(goal.correct[0] ?? '');
    if (!answer) return;
    answers.push(answer as WearableItem);
    if (answer.slot !== goal.slot) errors.push(`${path}: 答案不在槽位 ${goal.slot}`);
    if (goal.candidates.length < 2) errors.push(`${path}: 候选不足`);
    if (new Set(goal.candidates).size !== goal.candidates.length) errors.push(`${path}: 候选有重复`);
    // 除答案外，不能有别的候选也符合指令：它们不能和答案共用任何英文词
    for (const id of goal.candidates) {
      const other = catalog.items.get(id);
      if (other && other.id !== answer.id && other.words.some((word) => answer.words.includes(word))) {
        errors.push(`${path}: 干扰项 ${other.id} 和答案共用英文词，会同时符合指令`);
      }
    }
    if (goal.skillIds.length === 0) errors.push(`${path}: 没有技能族`);
    for (const skill of goal.skillIds) {
      if (!catalog.families.has(skill)) errors.push(`${path}: 技能族 ${skill} 不存在`);
    }
    if (!goal.prompt.text || !goal.prompt.zh) errors.push(`${path}: 缺少指令文本`);
    if (/\s\s/.test(goal.prompt.text) || /\s[.,!?]/.test(goal.prompt.text) || /[a-z]/.test(goal.prompt.text[0] ?? '')) errors.push(`${path}: 英文句子的空格或大小写不对`);
    if (!goal.fingerprint) errors.push(`${path}: 没有指纹`);
  });
  if (tier >= 3 && goals.length !== 2) errors.push('D3 及以上应该是两步');
  if (tier >= 3 && answers.length === 2 && answers[0].slot === answers[1].slot) errors.push('两步的目标应该在不同的槽位');
  return errors;
}
