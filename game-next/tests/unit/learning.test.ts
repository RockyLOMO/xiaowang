/**
 * 自适应难度（docs/9 §4.5）和委托推荐。
 */
import { describe, expect, it } from 'vitest';
import type { Modality, Outcome } from '../../src/domain/model/base';
import type { Settings, SkillStats } from '../../src/domain/model/state';
import { canUnlock, preferEasier, recordEvidence, shouldRecommendEasier } from '../../src/domain/learning/adaptive';
import { buildOffers, canAcceptTier, type OfferReason } from '../../src/domain/learning/scope';
import { createCharacterState } from '../../src/domain/model/defaults';
import type { StepEvidence } from '../../src/domain/tasks/challenge';
import { loadCatalog } from './helpers';

type Attempt = [Outcome, string, Modality?];

async function run(skillId: string, attempts: readonly Attempt[], start: Record<string, SkillStats> = {}) {
  const catalog = await loadCatalog();
  let learning = start;
  const changes: Array<{ skillId: string; kind: string; tier: number }> = [];
  let now = 0;
  for (const [outcome, fingerprint, modality] of attempts) {
    // 听力题默认是真的听到了声音；需要模拟无声时在用例里显式传 reading
    const channel: Modality = modality ?? (skillId.startsWith('en.listen.') ? 'listening' : 'manipulation');
    const evidence: StepEvidence = { goalId: 'g', skillIds: [skillId], tier: 1, outcome, modality: channel, fingerprint, words: [] };
    const result = recordEvidence(learning, [evidence], catalog, (now += 60_000));
    learning = result.learning;
    changes.push(...result.changes);
  }
  return { stats: learning[skillId]!, changes, learning };
}

const eightIndependent: Attempt[] = ['f1', 'f2', 'f3', 'f4', 'f1', 'f2', 'f3', 'f4'].map((fingerprint) => ['independent', fingerprint]);
const I = (fingerprint: string): Attempt => ['independent', fingerprint];
const H = (fingerprint: string): Attempt => ['hinted', fingerprint];
const S = (fingerprint: string): Attempt => ['skipped', fingerprint];

describe('开放更高一档', () => {
  it('最近 8 次里 7 次以上独立、至少 4 种题目、最近 3 次都独立：开放 D2', async () => {
    const { stats, changes } = await run('math.count', eightIndependent);
    expect(stats).toMatchObject({ tier: 2, unlocked: 2, cooldown: 3 });
    expect(stats.current).toHaveLength(0);
    expect(changes).toEqual([{ skillId: 'math.count', kind: 'unlock', tier: 2 }]);
  });

  it('7 次独立加 1 次提示（提示在前面）：仍然开放', async () => {
    const { stats } = await run('math.count', [H('f1'), I('f1'), I('f2'), I('f3'), I('f4'), I('f1'), I('f2'), I('f3')]);
    expect(stats.unlocked).toBe(2);
  });

  it('最近 3 次里有一次提示：不开放', async () => {
    const { stats } = await run('math.count', [I('f1'), I('f2'), I('f3'), I('f4'), I('f1'), I('f2'), I('f3'), H('f4')]);
    expect(stats.unlocked).toBe(1);
    expect(stats.tier).toBe(1);
  });

  it('独立不足 7 次：不开放', async () => {
    const { stats } = await run('math.count', [I('f1'), I('f2'), I('f3'), I('f4'), H('f1'), H('f2'), I('f3'), I('f4')]);
    expect(stats.unlocked).toBe(1);
  });

  it('题目指纹不足 4 种：不开放', async () => {
    const { stats } = await run('math.count', ['f1', 'f2', 'f3', 'f1', 'f2', 'f3', 'f1', 'f2'].map((fingerprint) => ['independent', fingerprint]));
    expect(stats.unlocked).toBe(1);
  });

  it('同一个题目短期重复不算新的独立证据', async () => {
    const { stats } = await run('math.count', Array.from({ length: 8 }, () => ['independent', 'same']));
    expect(stats.current).toHaveLength(1);
    expect(stats.counts.independent).toBe(8);
    expect(stats.unlocked).toBe(1);
  });

  it('只实现到 D2 的技能族不会开放到 D3', async () => {
    const { stats } = await run('math.add20', [...eightIndependent, ...eightIndependent.map(([o, f]) => [o, `${f}x`] as Attempt), ...eightIndependent.map(([o, f]) => [o, `${f}y`] as Attempt)]);
    expect(stats.unlocked).toBe(2);
  });

  it('前置技能族没有练够：不开放', async () => {
    const stats: SkillStats = { ...newStats(), current: Array.from({ length: 8 }, (_, index) => ({ outcome: 'independent', fingerprint: `f${index % 4}`, at: 0 })) };
    const learning = { 'math.add20': { ...newStats(), counts: { independent: 2, hinted: 0, skipped: 0 } } };
    expect(canUnlock(stats, ['math.add20'], learning)).toBe(false);
    learning['math.add20']!.counts.independent = 3;
    expect(canUnlock(stats, ['math.add20'], learning)).toBe(true);
  });
});

function newStats(): SkillStats {
  return { tier: 1, unlocked: 1, current: [], recent: [], cooldown: 0, counts: { independent: 0, hinted: 0, skipped: 0 }, lastAt: 0 };
}

describe('推荐更低一档', () => {
  const atTier2: Record<string, SkillStats> = { 'en.listen.color': { ...newStats(), tier: 2, unlocked: 2 } };

  it('最近 5 次里 3 次需要提示：推荐 D1，已开放的 D2 不收回', async () => {
    const { stats, changes } = await run('en.listen.color', [H('f1'), I('f2'), H('f3'), H('f4'), I('f5')], {
      'en.listen.color': { ...atTier2['en.listen.color']! },
    });
    expect(stats).toMatchObject({ tier: 1, unlocked: 2, cooldown: 3 });
    expect(changes).toEqual([{ skillId: 'en.listen.color', kind: 'down', tier: 1 }]);
  });

  it('跳过不参与降档，也不算熟练', async () => {
    const { stats, changes } = await run('en.listen.color', [S('f1'), S('f2'), S('f3'), S('f4'), S('f5')], {
      'en.listen.color': { ...atTier2['en.listen.color']! },
    });
    expect(stats.tier).toBe(2);
    expect(stats.counts.skipped).toBe(5);
    expect(stats.unlocked).toBe(2);
    expect(changes).toEqual([]);
  });

  it('玩家主动选简单：推荐档降一格，已开放档不变', async () => {
    const learning: Record<string, SkillStats> = {
      'en.listen.color': { ...newStats(), tier: 4, unlocked: 4 },
      'en.listen.clothes': { ...newStats(), tier: 4, unlocked: 4 },
    };
    const next = preferEasier(learning, ['en.listen.color', 'en.listen.clothes']);
    expect(next['en.listen.color']).toMatchObject({ tier: 3, unlocked: 4, cooldown: 3 });
    expect(learning['en.listen.color']!.tier, '不就地修改传入的状态').toBe(4);
  });

  it('shouldRecommendEasier 的判定', () => {
    const stats = { ...newStats(), recent: [{ outcome: 'hinted', fingerprint: 'f', at: 0 }] };
    expect(shouldRecommendEasier(stats as SkillStats)).toBe(false);
  });
});

describe('冷却和通道', () => {
  it('升降档后冷却 3 个有效任务，之后重新累计才会再升', async () => {
    const attempts: Attempt[] = [...eightIndependent];
    // 冷却中的 3 次：只计数、不触发调整
    attempts.push(I('c1'), I('c2'), I('c3'));
    // 再积累 8 次，加上冷却里的 3 次一共 11 次：第 5 次时窗口里已有 8 次，开放 D3
    for (const fingerprint of ['g1', 'g2', 'g3', 'g4', 'g1', 'g2', 'g3', 'g4']) attempts.push(I(fingerprint));
    const { stats, changes } = await run('en.listen.color', attempts, { 'en.listen.color': newStats() });
    expect(changes.map((change) => [change.kind, change.tier])).toEqual([['unlock', 2], ['unlock', 3]]);
    expect(stats).toMatchObject({ tier: 3, unlocked: 3 });
    // 升到 D3 之后的冷却被最后 3 次尝试消耗完
    expect(stats.cooldown).toBe(0);
  });

  it('冷却期间即使满足降档条件也不会降：先升后降之间至少隔 3 个任务', async () => {
    const { stats, changes } = await run('en.listen.color', [...eightIndependent, H('h1'), H('h2'), H('h3'), H('h4'), H('h5'), H('h6'), H('h7')], {
      'en.listen.color': newStats(),
    });
    // 第 8 次开放 D2 并清空记录；随后 3 次提示在冷却里；第 5 次提示时最近 5 次全是提示 → 推荐 D1
    expect(changes.map((change) => [change.kind, change.tier])).toEqual([['unlock', 2], ['down', 1]]);
    expect(stats).toMatchObject({ tier: 1, unlocked: 2, cooldown: 1 });
  });

  it('没有真正听到声音的听力题：只记次数，不进难度记录', async () => {
    const attempts: Attempt[] = Array.from({ length: 12 }, (_, index) => ['independent', `f${index % 4}`, 'reading']);
    const { stats } = await run('en.listen.color', attempts);
    expect(stats.counts.independent).toBe(12);
    expect(stats.current).toHaveLength(0);
    expect(stats.unlocked).toBe(1);
  });

  it('听到了声音的听力题才算听力证据', async () => {
    const attempts: Attempt[] = eightIndependent.map(([outcome, fingerprint]) => [outcome, fingerprint, 'listening'] as Attempt);
    const { stats } = await run('en.listen.color', attempts);
    expect(stats.unlocked).toBe(2);
  });

  it('一次任务里同一个技能族只更新一次，取最弱的结果', async () => {
    const catalog = await loadCatalog();
    const evidence: StepEvidence[] = [
      { goalId: 'g1', skillIds: ['en.listen.color', 'en.listen.clothes'], tier: 3, outcome: 'independent', modality: 'listening', fingerprint: 'a', words: ['pink'] },
      { goalId: 'g2', skillIds: ['en.listen.color', 'en.listen.clothes'], tier: 3, outcome: 'hinted', modality: 'listening', fingerprint: 'b', words: ['dress'] },
    ];
    const { learning, changes } = recordEvidence({}, evidence, catalog, 1);
    expect(learning['en.listen.color']!.counts).toEqual({ independent: 0, hinted: 1, skipped: 0 });
    expect(learning['en.listen.clothes']!.counts).toEqual({ independent: 0, hinted: 1, skipped: 0 });
    expect(learning['en.listen.color']!.current).toHaveLength(1);
    expect(changes).toEqual([]);
  });

  it('英数互不影响：数学升档不动英语', async () => {
    const { learning } = await run('math.count', eightIndependent, { 'en.listen.color': newStats() });
    expect(learning['en.listen.color']).toMatchObject({ tier: 1, unlocked: 1, counts: { independent: 0, hinted: 0, skipped: 0 } });
  });
});

describe('委托推荐（内容采样）', () => {
  async function newCharacterState() {
    const catalog = await loadCatalog();
    return { catalog, state: createCharacterState({ id: 'c1', nickname: '小莓', look: null, pet: { kind: 'cat', name: '' } }, catalog, 0) };
  }

  it('新角色：美妆只有 D1，甜品有两份 D1；没开放的档不出现', async () => {
    const { catalog, state } = await newCharacterState();
    const salon = buildOffers(state, catalog, 'salon', 0);
    expect(salon.map((offer) => offer.templateId)).toEqual(['salon.listen.word']);
    const bakery = buildOffers(state, catalog, 'bakery', 0).map((offer) => offer.templateId).sort();
    expect(bakery).toEqual(['bakery.count.place', 'bakery.count.top_up']);
    expect(buildOffers(state, catalog, 'shop', 0)).toEqual([]);
    expect(buildOffers(state, catalog, 'home', 0)).toEqual([]);
  });

  it('报价区间随档位增加：D1 是 6–8，D2 是 9–12', async () => {
    const { catalog, state } = await newCharacterState();
    const opened: Record<string, SkillStats> = { 'en.listen.clothes': { ...newStats(), tier: 2, unlocked: 2 } };
    const offers = buildOffers({ ...state, learning: opened }, catalog, 'salon', 0);
    const byId = Object.fromEntries(offers.map((offer) => [offer.templateId, offer]));
    expect(byId['salon.listen.phrase']).toMatchObject({ tier: 2, reason: 'current', coins: { min: 9, max: 12 } });
    // 低一档的变成复习；D3 还没开放，不出现
    expect(byId['salon.listen.word']).toMatchObject({ tier: 1, reason: 'review' });
    expect(byId['salon.listen.two_items']).toBeUndefined();
    // 副技能（颜色）练到多高都不影响门槛
    const colorExpert: Record<string, SkillStats> = { 'en.listen.clothes': newStats(), 'en.listen.color': { ...newStats(), unlocked: 4, tier: 4 } };
    expect(buildOffers({ ...state, learning: colorExpert }, catalog, 'salon', 0).map((offer) => offer.templateId)).toEqual(['salon.listen.word']);
  });

  it('推荐档被调低之后，已开放的更高档以「挑战」出现（约 10%）', async () => {
    const { catalog, state } = await newCharacterState();
    const lowered: Record<string, SkillStats> = { 'en.listen.clothes': { ...newStats(), tier: 1, unlocked: 2 } };
    const reasons = Object.fromEntries(buildOffers({ ...state, learning: lowered }, catalog, 'salon', 0).map((offer) => [offer.templateId, offer.reason]));
    expect(reasons).toEqual({ 'salon.listen.word': 'current', 'salon.listen.phrase': 'challenge' });
  });

  it('家长上限和学科偏好', async () => {
    const { catalog, state } = await newCharacterState();
    const opened: Record<string, SkillStats> = { 'math.add20': { ...newStats(), tier: 2, unlocked: 2 }, 'math.count': { ...newStats(), tier: 2, unlocked: 2 } };
    // 推荐档是 D2：二十以内的那份是当前推荐，两份 D1 变成复习
    const all = buildOffers({ ...state, learning: opened }, catalog, 'bakery', 0);
    expect(all.map((offer) => [offer.templateId, offer.reason])).toEqual([
      ['bakery.count.top_up_20', 'current'],
      ['bakery.count.place', 'review'],
      ['bakery.count.top_up', 'review'],
    ]);
    // 家长把数学上限降到 D1：D2 的那份不再推荐，也不能接
    const capped: Settings = { ...state.settings, tierCap: { en: 5, math: 1 } };
    expect(buildOffers({ ...state, learning: opened, settings: capped }, catalog, 'bakery', 0).map((offer) => offer.templateId)).not.toContain('bakery.count.top_up_20');
    const gate = canAcceptTier(catalog, capped, opened, catalog.challenges.get('bakery.count.top_up_20')!, 2);
    expect(gate.ok).toBe(false);
  });

  it('推荐权重：当前 0.6、复习 0.3、挑战 0.1；隔久了复习加权；学科偏好加倍', async () => {
    const { catalog, state } = await newCharacterState();
    const stats: SkillStats = { ...newStats(), tier: 2, unlocked: 2 };
    const learning: Record<string, SkillStats> = { 'en.listen.clothes': stats };
    const weightOf = (reason: OfferReason): number | undefined => buildOffers({ ...state, learning }, catalog, 'salon', 0).find((offer) => offer.reason === reason)?.weight;
    expect(weightOf('current')).toBeCloseTo(0.6, 10);
    expect(weightOf('review')).toBeCloseTo(0.3, 10);
    // 隔了 20 小时以上：复习 0.3 × 1.5
    const aged: Record<string, SkillStats> = { 'en.listen.clothes': { ...stats, lastAt: 1_000 } };
    const agedOffers = buildOffers({ ...state, learning: aged }, catalog, 'salon', 1_000 + 20 * 60 * 60 * 1000);
    expect(agedOffers.find((offer) => offer.reason === 'review')?.weight).toBeCloseTo(0.45, 10);
    const mathBias = buildOffers({ ...state, settings: { ...state.settings, subjectRatio: 'math' } }, catalog, 'bakery', 0);
    expect(mathBias.every((offer) => offer.weight === 1.2)).toBe(true);
  });
});
