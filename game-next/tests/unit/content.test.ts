/**
 * 真实内容包（public/content）的校验，以及校验器本身能不能发现被改坏的内容。
 */
import { describe, expect, it } from 'vitest';
import { ContentCatalog } from '../../src/domain/content/catalog';
import { validateContent } from '../../src/domain/content/validate';
import { ContentError, loadContentBundle } from '../../src/app/contentLoader';
import { GENERATORS, generateGoals, hasGenerator } from '../../src/domain/generators';
import { canAcceptTier, buildOffers } from '../../src/domain/learning/scope';
import { newSkillStats } from '../../src/domain/model/defaults';
import { defaultSettings } from '../../src/domain/model/settings';
import type { Settings, SkillStats } from '../../src/domain/model/state';
import { Rng } from '../../src/domain/rng';
import type { ChallengeTemplate } from '../../src/domain/content/types';
import { loadCatalog, loadRawBundle } from './helpers';

const ALL_TIERS = [1, 2, 3, 4, 5] as const;

describe('真实内容包', () => {
  it('通过校验，能构造目录', async () => {
    const catalog = await loadCatalog();
    // 旧工程保留下来的内容数量
    expect(catalog.items.size).toBe(61);
    expect(catalog.furniture.size).toBe(28);
    expect(catalog.themes.size).toBe(3);
    expect(catalog.words.size).toBe(59);
    expect(catalog.npcs.size).toBe(6);
    expect(catalog.recipes.size).toBe(8);
    expect(catalog.stories.size).toBe(4);
    expect(catalog.professions.size).toBe(2);
  });

  it('旧工程的物品 ID 和价格没有变（docs/9 §9.4：原有商品 ID、价格、所有权暂不修改）', async () => {
    const catalog = await loadCatalog();
    expect(catalog.economy.startCoins).toBe(25);
    expect(catalog.items.get('dress_pink')).toMatchObject({ price: 0, slot: 'dress', en: 'pink dress' });
    expect(catalog.items.get('dress_purple')?.price).toBe(15);
    expect(catalog.items.get('dress_aurora')?.price).toBe(50);
    expect(catalog.items.get('shoes_glass')?.price).toBe(12);
    expect(catalog.furniture.get('bed')).toMatchObject({ w: 2, h: 3, price: 0 });
    expect(catalog.furniture.get('sofa')?.price).toBe(25);
    expect(catalog.themes.get('starry')?.price).toBe(50);
  });

  it('五档奖励与 docs/9 §9.2 一致', async () => {
    const { economy } = (await loadCatalog()).raw;
    expect(economy.tiers.map((tier) => [tier.baseCoins, tier.independentBonus, tier.townXP, tier.professionXP])).toEqual([
      [6, 2, 6, 5],
      [9, 3, 9, 7],
      [13, 4, 13, 10],
      [18, 5, 18, 14],
      [25, 7, 25, 19],
    ]);
    // 每一档的基础工资都高于前一档的满额，自然进阶更划算
    for (let index = 1; index < economy.tiers.length; index++) {
      expect(economy.tiers[index]!.baseCoins).toBeGreaterThan(economy.tiers[index - 1]!.baseCoins + economy.tiers[index - 1]!.independentBonus);
    }
    expect(economy.lengthFactors).toEqual([1, 1.3, 1.6]);
    expect(economy.townLevel).toEqual({ max: 30, base: 40, step: 15 });
    expect(economy.professionLevel).toEqual({ max: 10, base: 24, step: 12 });
  });

  it('委托模板的生成器都实现了，技能族都撑得起它的档位，活动类型和生成结果对得上', async () => {
    const catalog = await loadCatalog();
    const templates: ChallengeTemplate[] = catalog.raw.challenges.templates;
    expect(templates.length).toBeGreaterThanOrEqual(6);
    for (const template of templates) {
      expect(hasGenerator(template.generator), `${template.id} 的生成器`).toBe(true);
      if (hasGenerator(template.generator)) expect(GENERATORS[template.generator], `${template.id} 的生成器`).toBeTypeOf('function');
      for (const skill of template.skills) {
        expect(catalog.families.get(skill)!.maxImplementedTier, `${template.id} 用到的 ${skill}`).toBeGreaterThanOrEqual(template.tier);
      }
    }
  });

  it('没实现的档位如实标注，不虚构（docs/9 §4.3）', async () => {
    const catalog = await loadCatalog();
    const implemented = Object.fromEntries([...catalog.families.values()].map((family) => [family.id, family.maxImplementedTier]));
    expect(implemented).toEqual({
      'en.listen.clothes': 4,
      'en.listen.color': 4,
      'math.count': 2,
      'math.add20': 2,
    });
    for (const family of catalog.families.values()) {
      expect(family.tiers.map((tier) => tier.implemented)).toEqual(ALL_TIERS.map((tier) => tier <= family.maxImplementedTier));
    }
  });

  it('纸娃娃骨架覆盖了全部可穿戴物品', async () => {
    const catalog = await loadCatalog();
    const parts = new Map(catalog.characters.parts.map((part) => [part.itemId, part]));
    for (const item of catalog.items.values()) {
      if (item.slot === 'petAcc' || item.slot === 'hairColor') continue;
      expect(parts.has(item.id), `${item.id} 要有部件`).toBe(true);
      expect(parts.get(item.id)!.slot).toBe(item.slot);
    }
    expect(catalog.characters.bodies.map((body) => body.skin)).toEqual(['peach', 'cream', 'honey', 'cocoa']);
    expect(catalog.characters.hairColors.map((entry) => entry.key)).toEqual(['yellow', 'pink', 'brown', 'purple', 'blue', 'black']);
  });
});

describe('校验器能发现被改坏的内容', () => {
  it('结构问题：字段类型不对、必填字段缺失、多出拼错的字段', async () => {
    const bundle = await loadRawBundle();
    (bundle.challenges.templates[0] as unknown as { tier: string }).tier = '2';
    delete (bundle.economy as Partial<typeof bundle.economy>).lifeThanksCoins;
    (bundle.stories as unknown as { oops: number }).oops = 1;
    const issues = validateContent(bundle);
    const paths = issues.map((issue) => issue.path).join('\n');
    expect(paths).toContain('challenges.templates[0].tier');
    expect(paths).toContain('economy.lifeThanksCoins');
    expect(paths).toContain('stories.oops');
  });

  it('引用问题：不存在的单词、技能族、职业、故事分支', async () => {
    const bundle = await loadRawBundle();
    bundle.items.items[0]!.words.push('nosuchword');
    bundle.challenges.templates[0]!.skills.push('math.nosuch');
    bundle.challenges.templates[0]!.profession = 'nobody';
    bundle.stories.stories[0]!.steps[3] = { type: 'choice', prompt: '去哪？', options: [
      { label: 'A', scene: 'salon', story: 'story_missing' },
      { label: 'B', scene: 'bakery', story: 'story_new_home_cook' },
    ] };
    const messages = validateContent(bundle).map((issue) => `${issue.path}: ${issue.message}`).join('\n');
    expect(messages).toContain('nosuchword');
    expect(messages).toContain('math.nosuch');
    expect(messages).toContain('nobody');
    expect(messages).toContain('story_missing');
  });

  it('档位造假：技能族只实现到 D2，却给它排 D3 的委托', async () => {
    const bundle = await loadRawBundle();
    const template = bundle.challenges.templates.find((entry) => entry.id === 'bakery.count.top_up_20')!;
    template.tier = 3;
    const issues = validateContent(bundle);
    expect(issues.some((issue) => issue.message.includes('撑不起 D3'))).toBe(true);
  });

  it('maxImplementedTier 与实际实现的档不一致时会被拒绝', async () => {
    const bundle = await loadRawBundle();
    bundle.learning.families[0]!.tiers[4]!.implemented = true;
    expect(validateContent(bundle).some((issue) => issue.message.includes('maxImplementedTier'))).toBe(true);
  });

  it('结构有问题时 loadContentBundle 和 ContentCatalog 都拒绝工作', async () => {
    const bundle = await loadRawBundle();
    bundle.economy.tiers[0]!.baseCoins = -1;
    await expect(loadContentBundle(async (fileName) => (fileName === 'economy' ? bundle.economy : bundle[fileName as keyof typeof bundle]))).rejects.toBeInstanceOf(ContentError);
    expect(() => new ContentCatalog(bundle)).toThrow('内容校验没有通过');
  });
});

describe('家长范围：生成、可解性、答题、奖励用的是同一套规则', () => {
  it('新角色在默认设置下每个学科都有能接的委托', async () => {
    const catalog = await loadCatalog();
    const learning = { 'math.add20': newSkillStats() };
    for (const [templateId, tier] of [
      ['salon.listen.word', 1],
      ['bakery.count.place', 1],
      ['bakery.count.top_up', 1],
    ] as const) {
      const gate = canAcceptTier(catalog, defaultSettings(15), learning, catalog.challenges.get(templateId)!, tier);
      expect(gate.ok, `${templateId}`).toBe(true);
    }
  });

  it('没开放的档不能选；家长降低上限后连已经开放的档也接不了', async () => {
    const catalog = await loadCatalog();
    const settings = defaultSettings(15);
    const template = catalog.challenges.get('salon.listen.phrase')!;
    expect(canAcceptTier(catalog, settings, {}, template, 2).ok).toBe(false);
    const opened: Record<string, SkillStats> = { 'en.listen.clothes': { ...newSkillStats(), unlocked: 2 } };
    expect(canAcceptTier(catalog, settings, opened, template, 2).ok).toBe(true);
    const capped: Settings = { ...settings, tierCap: { en: 1, math: 5 } };
    const cappedGate = canAcceptTier(catalog, capped, opened, template, 2);
    expect(cappedGate.ok).toBe(false);
    if (!cappedGate.ok) expect(cappedGate.code).toBe('NOT_UNLOCKED');
  });

  it('家长把数学技能族移出白名单后，甜品屋的委托不再推荐', async () => {
    const catalog = await loadCatalog();
    const state = {
      settings: { ...defaultSettings(15), skillWhitelist: ['en.listen.clothes'] },
      learning: {},
    } as unknown as Parameters<typeof buildOffers>[0];
    expect(buildOffers(state, catalog, 'bakery', 0).length).toBe(0);
    expect(buildOffers(state, catalog, 'salon', 0).length).toBe(1);
    const gate = canAcceptTier(catalog, state.settings, {}, catalog.challenges.get('bakery.count.place')!, 1);
    expect(gate.ok).toBe(false);
    if (!gate.ok) expect(gate.code).toBe('NOT_ALLOWED');
  });

  it('模板列为门槛的技能族，每一档的每一道题都会考到（否则永远攒不够升档证据）', async () => {
    const catalog = await loadCatalog();
    for (const template of catalog.raw.challenges.templates) {
      const target = template.npc === 'princess' ? catalog.npcs.get('princess')!.look.outfit : {};
      for (let seed = 0; seed < 50; seed++) {
        for (const goal of generateGoals(template, catalog, new Rng(seed), target)) {
          for (const skill of template.skills) expect(goal.skillIds, `${template.id} 种子 ${seed}`).toContain(skill);
        }
      }
    }
  });
});
