/**
 * 题目生成器：每个模板 300 个确定性种子（docs/9 §14.1）。
 * generateGoals 内部会用 validateGoals 自检，不合法的目标直接抛错，所以这里的循环本身就是断言。
 */
import { describe, expect, it } from 'vitest';
import type { ChallengeTemplate } from '../../src/domain/content/types';
import { articleFor, numberWord, plural, renderPattern } from '../../src/domain/generators/english';
import { generateGoals } from '../../src/domain/generators';
import type { ContentCatalog } from '../../src/domain/content/catalog';
import { Rng } from '../../src/domain/rng';
import type { CountObjectsGoal, ListenSelectGoal } from '../../src/domain/tasks/challenge';
import { loadCatalog } from './helpers';

const SEEDS = 300;
const SALON_TEMPLATES = ['salon.listen.word', 'salon.listen.phrase', 'salon.listen.two_items', 'salon.listen.sequence'];
const BAKERY_TEMPLATES = ['bakery.count.place', 'bakery.count.top_up', 'bakery.count.top_up_20'];

async function setup() {
  const catalog = await loadCatalog();
  const outfit = catalog.npcs.get('princess')!.look.outfit;
  return { catalog, outfit };
}

function templateOf(catalog: ContentCatalog, id: string): ChallengeTemplate {
  const template = catalog.challenges.get(id);
  if (!template) throw new Error(`没有模板 ${id}`);
  return template;
}

describe.each(SALON_TEMPLATES)('美妆听选 %s', (templateId) => {
  it(`${SEEDS} 个种子都生成合法、可解、不混淆的目标`, async () => {
    const { catalog, outfit } = await setup();
    const template = templateOf(catalog, templateId);
    const fingerprints = new Set<string>();
    const prompts = new Set<string>();
    for (let seed = 0; seed < SEEDS; seed++) {
      const goals = generateGoals(template, catalog, new Rng(seed), outfit);
      expect(goals.length).toBe(template.tier >= 3 ? 2 : 1);
      for (const goal of goals) {
        const listen = goal as ListenSelectGoal;
        expect(listen.candidates.length, `种子 ${seed} 的候选数`).toBeGreaterThanOrEqual(2);
        expect(listen.candidates.length).toBeLessThanOrEqual(3);
        expect(listen.correct).toHaveLength(1);
        expect(listen.candidates).toContain(listen.correct[0]);
        // 目标不是客人此刻已经穿着的那件，否则选了也看不出变化
        expect(outfit[listen.slot], `种子 ${seed} 的目标`).not.toBe(listen.correct[0]);
        // 候选里的每一件都有图标，界面上画得出来
        for (const id of listen.candidates) expect(catalog.items.get(id)!.assetId, `候选 ${id} 的图标`).toBeTruthy();
        expect(listen.prompt.text.length).toBeGreaterThan(0);
        expect(listen.prompt.text).not.toMatch(/\s{2,}/);
        fingerprints.add(listen.fingerprint);
        prompts.add(listen.prompt.text);
      }
    }
    // 题目要真的有变化，不能是同一道题换皮
    expect(fingerprints.size).toBeGreaterThanOrEqual(15);
    expect(prompts.size).toBeGreaterThanOrEqual(10);
  });

  it('同一个种子生成完全一样的目标', async () => {
    const { catalog, outfit } = await setup();
    const template = templateOf(catalog, templateId);
    for (const seed of [0, 7, 123, 299]) {
      expect(generateGoals(template, catalog, new Rng(seed), outfit)).toEqual(generateGoals(template, catalog, new Rng(seed), outfit));
    }
  });
});

describe('美妆听选：各档的指令形态', () => {
  it('D1 是单个词（或一个固定短语），候选里恰好一件物品对应这个词', async () => {
    const { catalog, outfit } = await setup();
    const template = templateOf(catalog, 'salon.listen.word');
    for (let seed = 0; seed < SEEDS; seed++) {
      const [goal] = generateGoals(template, catalog, new Rng(seed), outfit) as [ListenSelectGoal];
      expect(goal.prompt.text).toMatch(/^[A-Z][a-z ]+!$/);
      const spoken = goal.prompt.text.slice(0, -1).toLowerCase();
      const word = [...catalog.words.values()].find((entry) => entry.en.toLowerCase() === spoken);
      expect(word, `指令「${goal.prompt.text}」要能对上词表里的一个词`).toBeDefined();
      // 候选里恰好一件物品带这个词：不会有第二件也符合指令
      const matching = goal.candidates.filter((id) => catalog.items.get(id)!.words.includes(word!.id));
      expect(matching).toEqual(goal.correct);
      // 考到的技能族：主技能族是衣物；只有念颜色词时才另外记颜色
      expect(goal.skillIds).toEqual(word!.theme === 'color' ? ['en.listen.clothes', 'en.listen.color'] : ['en.listen.clothes']);
    }
  });

  it('D2 是一句话，答案的说法出现在句子里', async () => {
    const { catalog, outfit } = await setup();
    const template = templateOf(catalog, 'salon.listen.phrase');
    let withColor = 0;
    for (let seed = 0; seed < SEEDS; seed++) {
      const [goal] = generateGoals(template, catalog, new Rng(seed), outfit) as [ListenSelectGoal];
      expect(goal.prompt.text).toMatch(/^[A-Z].*[.!]$/);
      const answer = catalog.items.get(goal.correct[0]!)!;
      // 答案的说法（如 blue dress）原样出现在指令里
      expect(goal.prompt.text).toContain(answer.en);
      expect(goal.prompt.zh).toContain(answer.zh);
      expect(goal.skillIds).toContain('en.listen.clothes');
      const colored = answer.words.some((word) => catalog.words.get(word)?.theme === 'color');
      expect(goal.skillIds.includes('en.listen.color'), '带颜色的目标才记颜色').toBe(colored);
      if (colored) withColor += 1;
    }
    expect(withColor, '大多数目标带颜色').toBeGreaterThan(150);
  });

  it('D3 两步共用一句话；D4 是先 First 再 Then', async () => {
    const { catalog, outfit } = await setup();
    const two = templateOf(catalog, 'salon.listen.two_items');
    const sequence = templateOf(catalog, 'salon.listen.sequence');
    for (let seed = 0; seed < SEEDS; seed++) {
      const pair = generateGoals(two, catalog, new Rng(seed), outfit) as ListenSelectGoal[];
      expect(pair[0]!.prompt).toEqual(pair[1]!.prompt);
      expect(pair[0]!.slot).not.toBe(pair[1]!.slot);
      expect(pair[0]!.candidates).not.toContain(pair[1]!.correct[0]);
      const ordered = generateGoals(sequence, catalog, new Rng(seed), outfit) as ListenSelectGoal[];
      expect(ordered[0]!.prompt.text).toMatch(/^First, /);
      expect(ordered[1]!.prompt.text).toMatch(/^Then, /);
    }
  });
});

describe.each(BAKERY_TEMPLATES)('甜品数物 %s', (templateId) => {
  it(`${SEEDS} 个种子都生成合法、摆得下的目标`, async () => {
    const { catalog, outfit } = await setup();
    const template = templateOf(catalog, templateId);
    const fingerprints = new Set<string>();
    for (let seed = 0; seed < SEEDS; seed++) {
      const [goal] = generateGoals(template, catalog, new Rng(seed), outfit) as [CountObjectsGoal];
      expect(goal.kind).toBe('countObjects');
      expect(goal.targets.length).toBeGreaterThanOrEqual(1);
      let total = 0;
      for (const target of goal.targets) {
        expect(Number.isInteger(target.count) && target.count > 0, '数量是正整数').toBe(true);
        expect(target.count).toBeLessThanOrEqual(10 + (templateId === 'bakery.count.top_up_20' ? 10 : 0));
        total += target.count;
        expect(catalog.ingredients.has(target.item)).toBe(true);
      }
      for (const pre of goal.prePlaced) {
        const target = goal.targets.find((entry) => entry.tray === pre.tray && entry.item === pre.item)!;
        expect(pre.count).toBeLessThan(target.count);
        // 十以内的添满：起点和目标都不超过 10；二十以内：要跨过十
        if (templateId === 'bakery.count.top_up') expect(target.count).toBeLessThanOrEqual(10);
        if (templateId === 'bakery.count.top_up_20') {
          expect(pre.count).toBeLessThanOrEqual(9);
          expect(target.count).toBeGreaterThanOrEqual(11);
          expect(target.count - pre.count).toBeGreaterThanOrEqual(3);
        }
      }
      if (templateId === 'bakery.count.place') expect(total).toBeLessThanOrEqual(12);
      fingerprints.add(goal.fingerprint);
      expect(goal.prompt.zh).toMatch(/\d/);
    }
    expect(fingerprints.size).toBeGreaterThanOrEqual(15);
  });

  it('同一个种子生成完全一样的目标', async () => {
    const { catalog, outfit } = await setup();
    const template = templateOf(catalog, templateId);
    expect(generateGoals(template, catalog, new Rng(42), outfit)).toEqual(generateGoals(template, catalog, new Rng(42), outfit));
  });
});

describe('英语语法规则', () => {
  it('冠词：a / an / 不加', () => {
    expect(articleFor('pink dress')).toBe('a');
    expect(articleFor('gold crown')).toBe('a');
    expect(articleFor('orange dress')).toBe('an');
    expect(articleFor('ice cream')).toBe('an');
    expect(articleFor('white shoes')).toBe('');
    expect(articleFor('pink wings')).toBe('');
  });

  it('句型渲染：不加冠词时不会留下双空格，zh 里的占位换成中文说法', () => {
    const pattern = { id: 't', en: "I'd like {art} {a}, please.", zh: '我想要{a}。', slots: 1 };
    expect(renderPattern(pattern, ['white shoes'], ['白色小皮鞋'])).toEqual({ en: "I'd like white shoes, please.", zh: '我想要白色小皮鞋。' });
    expect(renderPattern(pattern, ['orange dress'], ['橘子裙'])).toEqual({ en: "I'd like an orange dress, please.", zh: '我想要橘子裙。' });
    expect(renderPattern({ id: 't2', en: 'Look! {artA} {a}!', zh: '看！{a}！', slots: 1 }, ['pink bow'], ['蝴蝶结']).en).toBe('Look! A pink bow!');
    const two = renderPattern(
      { id: 't3', en: 'I would like {art} {a} and {art} {b}, please.', zh: '我想要{a}和{b}。', slots: 2 },
      ['pink dress', 'white shoes'],
      ['粉裙', '白鞋'],
    );
    expect(two.en).toBe('I would like a pink dress and white shoes, please.');
    expect(two.zh).toBe('我想要粉裙和白鞋。');
  });

  it('数词和复数', () => {
    expect(numberWord(0)).toBe('zero');
    expect(numberWord(13)).toBe('thirteen');
    expect(numberWord(20)).toBe('twenty');
    expect(numberWord(21)).toBe('21');
    expect(plural('strawberry')).toBe('strawberries');
    expect(plural('peach')).toBe('peaches');
    expect(plural('cookie')).toBe('cookies');
    expect(plural('cat')).toBe('cats');
  });
});
