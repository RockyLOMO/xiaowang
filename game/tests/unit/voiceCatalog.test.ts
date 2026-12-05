/**
 * 统一语音目录（src/core/voice-catalog.mjs）的单测：
 * 1. 结构（id / 文本 / tier / kind / 排序）；
 * 2. 已入库的 344 段音频不改名、不多不少；
 * 3. 运行时规划器（整句优先、片段规则、兜底 null）；
 * 4. 和真正的运行时生成器对拍（makeEnglishWish、prepositionLine、renderPattern、generateMathTask、
 *    bouquetSentence、找物 / 拼图 / 钟面 / 盘子 / 分餐 / 花束规律 / 小屋 / 英语屋 / 任务步骤）；
 * 5. clipId / normalizeText / textHash 的已知值。
 *
 * 收银台的 instruction()、甜品屋的 orderEnglish()、精品店的购买提示都写在闭包里，没有导出；
 * 这里按源码重新拼出同样的字符串来对拍（见对应 describe 的注释），不改运行时代码。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { catalogEntries, clipId, createCatalog, normalizeText, textHash } from '../../src/core/voice-catalog.mjs';
import type { CatalogEntry } from '../../src/core/voice-catalog.mjs';
import phrases from '../../src/core/spoken-phrases.mjs';
// scripts/spoken-list.mjs 没有配套的 .d.mts（不在这次改动的文件范围内），按它实际返回的结构标注
// @ts-ignore
import { spokenEntries as spokenEntriesRaw } from '../../scripts/spoken-list.mjs';
import { makeEnglishWish, prepositionLine, renderPattern } from '../../src/core/english';
import { cardsOfTopic, ENGLISH_TOPICS } from '../../src/core/englishTopics';
import { bouquetSentence, FLOWERS, flowerEn, makeBouquetOrder } from '../../src/core/garden';
import { generateMathTask } from '../../src/core/mathgen';
import { bouquetSequence, plateMathRound, sharingTargets, SORT_THINGS, treasureTargets } from '../../src/core/playActivities';
import { hashSeed, Rng } from '../../src/core/rng';
import { CASHIER_MATH_TEMPLATE_IDS, MATH_TEMPLATE_IDS, type EnglishTarget, type MathTask, type Tier } from '../../src/core/types';
import { loadContent, PUBLIC, readJson } from '../helpers';

const raw = {
  items: readJson('content/items.json'),
  skills: readJson('content/skills.json'),
  recipes: readJson('content/recipes.json'),
  npcs: readJson('content/npcs.json'),
  economy: readJson('content/economy.json'),
  scenes: readJson('content/scenes.json'),
  quests: readJson('content/quests.json'),
};
const content = loadContent();
const entries = catalogEntries(raw);
const catalog = createCatalog(raw);
const { byId, plan } = catalog;
/** 整句文本 → id（物品名 / 食谱名 / 顶料名常常和词表重名，id 是词表那条的） */
const sentenceIdByText = new Map(entries.filter((e) => e.kind === 'sentence').map((e) => [normalizeText(e.text), e.id]));

const spokenEntries = spokenEntriesRaw as (content: { items: unknown; skills: unknown }) => Array<{ key: string; text: string; source: string }>;

const VOICE_ROOT = `${PUBLIC}assets/audio/voice/`;

/** 这段文本必须有计划，且计划里的每个 id 都真实存在 */
function expectPlan(text: string): string[] {
  const ids = plan(text);
  expect(ids, `「${text}」没有语音计划`).not.toBeNull();
  for (const id of ids as string[]) expect(byId.has(id), `「${text}」→ ${id} 不在目录里`).toBe(true);
  return ids as string[];
}

/**
 * 成千上万条文本一起核对（每条都 expect 一遍太慢）：返回没有计划、或者计划里有目录外 id 的那些。
 * 只留前几条，失败时好定位。
 */
function missingPlans(texts: Iterable<string>, limit = 8): string[] {
  const bad: string[] = [];
  for (const text of texts) {
    const ids = plan(text);
    if (!ids || !ids.length || ids.some((id) => !byId.has(id))) {
      bad.push(text);
      if (bad.length >= limit) break;
    }
  }
  return bad;
}

const NUMBER_WORDS = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen',
  'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'twenty-one', 'twenty-two', 'twenty-three', 'twenty-four',
  'twenty-five', 'twenty-six', 'twenty-seven', 'twenty-eight', 'twenty-nine', 'thirty', 'thirty-one', 'thirty-two', 'thirty-three',
  'thirty-four', 'thirty-five', 'thirty-six', 'thirty-seven', 'thirty-eight', 'thirty-nine', 'forty', 'forty-one', 'forty-two',
  'forty-three', 'forty-four', 'forty-five', 'forty-six', 'forty-seven', 'forty-eight', 'forty-nine', 'fifty', 'fifty-one',
  'fifty-two', 'fifty-three', 'fifty-four', 'fifty-five', 'fifty-six', 'fifty-seven', 'fifty-eight', 'fifty-nine', 'sixty',
  'sixty-one', 'sixty-two', 'sixty-three', 'sixty-four', 'sixty-five', 'sixty-six', 'sixty-seven', 'sixty-eight', 'sixty-nine',
  'seventy', 'seventy-one', 'seventy-two', 'seventy-three', 'seventy-four', 'seventy-five', 'seventy-six', 'seventy-seven',
  'seventy-eight', 'seventy-nine', 'eighty', 'eighty-one', 'eighty-two', 'eighty-three', 'eighty-four', 'eighty-five', 'eighty-six',
  'eighty-seven', 'eighty-eight', 'eighty-nine', 'ninety', 'ninety-one', 'ninety-two', 'ninety-three', 'ninety-four', 'ninety-five',
  'ninety-six', 'ninety-seven', 'ninety-eight', 'ninety-nine', 'one hundred',
];

describe('语音目录结构', () => {
  it('id 唯一且只含小写字母数字和 - _', () => {
    const ids = entries.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of entries) expect(e.id, e.text).toMatch(/^[a-z0-9_-]+$/);
  });

  it('文本干净：非空、已去首尾空白、没有连续空格、没有占位符', () => {
    for (const e of entries) {
      expect(e.text.length, e.id).toBeGreaterThan(0);
      expect(e.text, e.id).toBe(e.text.trim());
      expect(e.text, e.id).not.toMatch(/\s{2,}/);
      expect(e.text, e.id).not.toMatch(/[{}]/);
      expect(e.text, e.id).not.toContain('$');
    }
  });

  it('同一段英文只有一个片段；跨 kind 只允许数字词（词表里的 one / two / three / four 同时也是数字片段）', () => {
    const sentence = new Set<string>();
    const fragment = new Set<string>();
    for (const e of entries) (e.kind === 'sentence' ? sentence : fragment).add(normalizeText(e.text));
    expect(sentence.size).toBe(entries.filter((e) => e.kind === 'sentence').length);
    expect(fragment.size).toBe(entries.filter((e) => e.kind === 'fragment').length);
    const shared = [...fragment].filter((t) => sentence.has(t)).sort();
    expect(shared).toEqual(['four', 'one', 'three', 'two']);
    for (const text of shared) expect(NUMBER_WORDS).toContain(text);
  });

  it('tier / kind 合法，按 id 排序，createCatalog 和 catalogEntries 结果一致', () => {
    for (const e of entries) {
      expect([1, 2], e.id).toContain(e.tier);
      expect(['sentence', 'fragment'], e.id).toContain(e.kind);
      expect(typeof e.category, e.id).toBe('string');
      expect(e.category.length, e.id).toBeGreaterThan(0);
    }
    const sorted = [...entries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    expect(entries.map((e) => e.id)).toEqual(sorted.map((e) => e.id));
    expect(catalog.entries).toEqual(entries);
    expect([...byId.keys()].sort()).toEqual(entries.map((e) => e.id));
  });

  it('片段：数字 0..100 + 问句语调变体、运算词、句框，以及多件心愿 / 点单的拼句片段', () => {
    const fragments = entries.filter((e) => e.kind === 'fragment');
    // 207（第一批）+ 458（第二批：多件心愿的句框和「冠词 + 物品名」425 段、点单 11 段……见下面的逐条断言）
    expect(fragments.length).toBe(665);
    for (let n = 0; n <= 100; n++) {
      expect(byId.get(`num-${n}`)).toMatchObject({ text: NUMBER_WORDS[n], category: 'number', tier: 1, kind: 'fragment' });
      expect(byId.get(`num-${n}-q`)).toMatchObject({ text: `${NUMBER_WORDS[n]}?`, category: 'number', tier: 1, kind: 'fragment' });
    }
    expect(byId.get('op-plus')).toMatchObject({ text: 'plus', category: 'fragment' });
    expect(byId.get('op-minus')).toMatchObject({ text: 'minus', category: 'fragment' });
    expect(byId.get('fr-what-is')).toMatchObject({ text: 'What is', category: 'fragment' });
    expect(byId.get('fr-you-earned')).toMatchObject({ text: 'You earned', category: 'fragment' });
    expect(byId.get('fr-coins')).toMatchObject({ text: 'coins.', category: 'fragment' });
    // 第二批都是 tier 2：新加的片段一个 mp3 都还没有
    for (const e of fragments.filter((x) => x.tier === 2)) expect(['salon-wish', 'fragment'], e.id).toContain(e.category);
  });

  it('第二批片段：多件心愿的句框、「冠词 + 物品名」和点单的拼句片段', () => {
    const frag = (id: string, text: string, category = 'salon-wish') =>
      expect(byId.get(id), id).toMatchObject({ text, category, tier: 2, kind: 'fragment' });
    // 句框（句型里写死的那几个词）
    frag('fr-wish-please-give-me', 'Please give me');
    frag('fr-wish-look-at-my', 'Look at my');
    frag('fr-wish-i-would-like', 'I would like');
    frag('fr-wish-put-on', 'Put on');
    frag('fr-wish-i-want', 'I want');
    frag('fr-wish-for-the-party-i-want', 'For the party I want');
    frag('fr-wish-and-my', 'and my');
    frag('fr-wish-please-dot', 'please.');
    frag('fr-wish-for-the-party', 'for the party!');
    frag('fr-wish-for-the-garden-party', 'for the garden party!');
    // 两种拼法共用
    frag('fr-and', 'and', 'fragment');
    frag('fr-can-i-have', 'Can I have', 'fragment');
    // 冠词 + 物品名；结尾标点跟着最后一件物品走（单独一段标点合成出来太短，生成脚本会判失败）
    frag('fr-wish-a-pink-dress', 'a pink dress');
    frag('fr-wish-a-orange-dress', 'an orange dress');
    frag('fr-wish-a-bang-pink-dress', 'a pink dress!');
    frag('fr-wish-bang-pink-wings', 'pink wings!');
    frag('fr-wish-ask-pink-wings', 'pink wings?');
    frag('fr-wish-comma-pink-dress', 'a pink dress,');
    frag('fr-wish-comma-long-hair', 'long hair,');
    // 没有冠词的物品（头发、翅膀、鞋子……）直接用物品那一条，不另外做片段
    expect(byId.has('fr-wish-a-pink-wings')).toBe(false);
    expect(byId.has('fr-wish-a-long-hair')).toBe(false);
    // 发型永远不会排在最后一位（临时客人的池子里没有发型，wish_full_look 里它排第一），所以用不到结尾标点
    expect(byId.has('fr-wish-bang-long-hair')).toBe(false);
    expect(byId.has('fr-wish-ask-long-hair')).toBe(false);
    // 点单
    frag('fr-servings-1', 'one serving of', 'fragment');
    frag('fr-servings-2', 'two servings of', 'fragment');
    frag('fr-servings-9', 'nine servings of', 'fragment');
    frag('fr-with', 'with', 'fragment');
    frag('fr-order-please', ', please?', 'fragment');
  });

  it('构建很快（启动时在浏览器里跑）：几千条，不能有平方级行为', () => {
    const started = Date.now();
    for (let i = 0; i < 5; i++) catalogEntries(raw);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('已入库的音频不改名', () => {
  const voices = readdirSync(VOICE_ROOT).filter((name) => existsSync(`${VOICE_ROOT}${name}/`));
  const spoken = spokenEntries({ items: raw.items, skills: raw.skills });

  it('每套声音里每个 mp3 的文件名都是目录里一条条目（整句或拼句片段）的 id（没有孤儿文件）', () => {
    expect(voices.length).toBeGreaterThanOrEqual(3);
    for (const voice of voices) {
      const files = readdirSync(`${VOICE_ROOT}${voice}/`).filter((f) => f.endsWith('.mp3'));
      // 原来只有 344 段；主声音补齐第一批之后会多出几千段，这里只要求原有的都在、且没有目录外的文件
      expect(files.length, voice).toBeGreaterThanOrEqual(344);
      for (const file of files) {
        const entry = byId.get(file.slice(0, -4));
        expect(entry, `${voice}/${file} 在目录里找不到`).toBeDefined();
        // 这一条以前写死 tier 1；主声音里已经有 1888 段 tier 2 整句的音频（garden 1120 / bakery-order 756 /
        // salon-wish 12，都是这次改动之前就有的条目），所以这里只核对「文件在目录里、且是整句或拼句片段」
        expect([1, 2], `${voice}/${file}`).toContain((entry as CatalogEntry).tier);
        expect(['sentence', 'fragment']).toContain((entry as CatalogEntry).kind);
      }
    }
  });

  it('后来加的 tier 2 片段（多件心愿、甜品屋多份订单）不顶掉最早 344 段已有的文件名', () => {
    // 这 458 段是第二批才加的，文件名不能和最早入库的 344 段重名（重名会让旧音频被换掉内容）
    const first = new Set(spoken.map((clip) => clip.key));
    const added = entries.filter((e) => e.tier === 2 && e.kind === 'fragment');
    expect(added.length).toBe(458);
    for (const e of added) expect(first.has(e.id), `${e.id} 和最早的 344 段重名`).toBe(false);
  });

  it('344 段的 id 和文本与 scripts/spoken-list.mjs 完全一致，也和运行时 Content.clipKey 一致', () => {
    expect(spoken.length).toBe(344);
    for (const clip of spoken) {
      expect(byId.get(clip.key)?.text, clip.key).toBe(clip.text);
      expect(content.clipKey(clip.text), clip.text).toBe(clip.key);
    }
  });

  it('14 句固定短语的 id 规则：小写文本，非字母数字换成 -，去掉结尾的 -', () => {
    expect(phrases.length).toBe(14);
    for (const phrase of phrases) {
      expect(plan(phrase)).toEqual([phrase.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/-$/, '')]);
    }
  });

  it('词表用 word.id 做文件名（"magic wand" → wand），物品和家具用英文名', () => {
    expect(plan('magic wand')).toEqual(['wand']);
    expect(plan('Ice Cream')).toEqual(['ice-cream']);
    expect(plan('Pink Dress')).toEqual(['pink-dress']);
    expect(plan("You're welcome!")).toEqual(['you-re-welcome']);
    expect(plan('bathtub')).toEqual(['tub']);
  });
});

describe('运行时规划器', () => {
  it('整句优先于片段', () => {
    // 临时目录里放一句和片段规则同形的整句：必须整句优先
    const custom = createCatalog({ skills: { words: [{ id: 'what-is-1-plus-2', en: 'What is 1 plus 2?' }] } });
    expect(custom.plan('What is 1 plus 2?')).toEqual(['what-is-1-plus-2']);
    expect(custom.plan('What is 3 plus 4?')).toEqual(['fr-what-is', 'num-3', 'op-plus', 'num-4-q']);
  });

  it('加法 / 减法题干用片段拼', () => {
    expect(plan('What is 3 plus 4?')).toEqual(['fr-what-is', 'num-3', 'op-plus', 'num-4-q']);
    expect(plan('What is 20 minus 5?')).toEqual(['fr-what-is', 'num-20', 'op-minus', 'num-5-q']);
    expect(plan('  What   is 0 plus 100? ')).toEqual(['fr-what-is', 'num-0', 'op-plus', 'num-100-q']);
    for (let a = 0; a <= 100; a += 7) {
      expect(plan(`What is ${a} plus ${100 - a}?`)).toEqual(['fr-what-is', `num-${a}`, 'op-plus', `num-${100 - a}-q`]);
      expect(plan(`What is ${100 - a} minus ${a}?`)).toEqual(['fr-what-is', `num-${100 - a}`, 'op-minus', `num-${a}-q`]);
    }
  });

  it('「You earned N coins.」用片段拼；奖励弹窗的「标题 + 星星币」也用片段拼', () => {
    expect(plan('You earned 6 coins.')).toEqual(['fr-you-earned', 'num-6', 'fr-coins']);
    expect(plan('You earned 0 coins.')).toEqual(['fr-you-earned', 'num-0', 'fr-coins']);
    expect(plan('You earned 100 coins.')).toEqual(['fr-you-earned', 'num-100', 'fr-coins']);
    expect(plan('Task complete! You earned 6 coins.')).toEqual(['task-complete', 'fr-you-earned', 'num-6', 'fr-coins']);
    expect(plan('New milestone! You earned 22 coins.')).toEqual(['new-milestone', 'fr-you-earned', 'num-22', 'fr-coins']);
    expect(plan('New sticker! You earned 2 coins.')).toEqual(['new-sticker', 'fr-you-earned', 'num-2', 'fr-coins']);
  });

  it('超出 0..100、带前导零、或者句子里多了别的东西：不给计划，交给系统 TTS', () => {
    expect(plan('You earned 101 coins.')).toBeNull();
    expect(plan('You earned 007 coins.')).toBeNull();
    expect(plan('You earned 6 coins')).toBeNull();
    expect(plan('You earned 6 coins!')).toBeNull();
    expect(plan('You earned six coins.')).toBeNull();
    expect(plan('What is 101 plus 2?')).toBeNull();
    expect(plan('What is 2 plus 101?')).toBeNull();
    expect(plan('What is 01 plus 2?')).toBeNull();
    expect(plan('What is 2 times 3?')).toBeNull();
    expect(plan('What is 2 plus 3')).toBeNull();
    expect(plan('What is 2 plus 3?')).toEqual(['fr-what-is', 'num-2', 'op-plus', 'num-3-q']);
  });

  it('昵称、宠物名、空串、带占位符的文本：没有计划', () => {
    expect(plan('')).toBeNull();
    expect(plan('   ')).toBeNull();
    expect(plan('棉花糖')).toBeNull();
    expect(plan('Mimi')).toEqual(['mimi']);
    expect(plan('Hello, 棉花糖!')).toBeNull();
    expect(plan('Feed {petName}, please!')).toBeNull();
    expect(plan('I want $dress!')).toBeNull();
    expect(plan('Hello, I am Cotton Candy. Nice to meet you!')).toBeNull();
  });

  it('计划里出现的 id 一定在目录里；整句一定能查到，片段只通过规则出现', () => {
    const sentenceByText = new Map(entries.filter((e) => e.kind === 'sentence').map((e) => [normalizeText(e.text), e]));
    for (const e of entries) {
      const ids = plan(e.text);
      // 有整句就只播整句；片段自己不单独读（和词表重名的 one / two / three / four 查到的是那条单词）
      const sentence = sentenceByText.get(normalizeText(e.text));
      if (sentence) expect(ids, e.id).toEqual([sentence.id]);
      else expect(ids, e.id).toBeNull();
      for (const id of ids ?? []) expect(byId.has(id), `${e.text} → ${id}`).toBe(true);
    }
  });
});

describe('对拍：美妆间心愿句（makeEnglishWish）', () => {
  const targetsOf = (item: { id: string; slot: string; en: string; zh: string }): EnglishTarget[] => [
    { slot: item.slot, itemId: item.id, en: item.en, zh: item.zh },
  ];

  it('单件心愿：每件物品 × 每个候选句型都有片段', () => {
    for (const item of content.raw.items.items) {
      if (item.none || item.slot === 'petAcc') continue;
      const patterns = new Set<string>();
      for (let i = 0; i < 12; i++) {
        const wish = makeEnglishWish(targetsOf(item), { pick: (list) => list[Math.min(i, list.length - 1)] }, content);
        patterns.add(wish.patternId);
        expectPlan(wish.sentence);
      }
      expect(patterns.size, item.id).toBeGreaterThan(0);
    }
  });

  it('单件心愿：随机种子抽样（临时客人 / 心愿板都走这条路）', () => {
    const pool = content.raw.items.items.filter((i) => !i.none && i.slot !== 'petAcc' && i.slot !== 'hairStyle');
    for (let seed = 0; seed < 300; seed++) {
      const rng = new Rng(`wish:${seed}`);
      const item = rng.pick(pool);
      expectPlan(makeEnglishWish(targetsOf(item), rng, content).sentence);
    }
  });

  it('任务里写死两件东西的心愿（wish_p2_pet_outfit / wish_p2_color_outfit）', () => {
    const fixed = content.raw.quests.templates.filter((t) =>
      t.steps.some((s) => s.type === 'dress' && (s.items ?? []).length >= 2 && (s.items ?? []).every((id) => !id.startsWith('$'))));
    expect(fixed.map((t) => t.id).sort()).toEqual(['wish_p2_color_outfit', 'wish_p2_pet_outfit']);
    for (const template of fixed) {
      const step = template.steps.find((s) => s.type === 'dress') as Extract<typeof template.steps[number], { type: 'dress' }>;
      const targets = (step.items ?? []).map((id) => {
        const item = content.item(id)!;
        return { slot: item.slot, itemId: item.id, en: item.en, zh: item.zh };
      });
      for (let i = 0; i < 12; i++) {
        expectPlan(makeEnglishWish(targets, { pick: (list) => list[Math.min(i, list.length - 1)] }, content).sentence);
      }
    }
  });

  it('多件且带参数的心愿：三个模板 × 每个部位的全部物品 × 每个候选句型都有片段', () => {
    const open = content.raw.quests.templates
      .filter((t) => t.steps.some((s) => s.type === 'dress' && (s.items ?? []).length >= 2 && (s.items ?? []).some((id) => id.startsWith('$'))));
    expect(open.map((t) => t.id).sort()).toEqual(['wish_dress_two', 'wish_full_look', 'wish_hair_look']);
    for (const template of open) {
      const step = template.steps.find((s) => s.type === 'dress') as Extract<typeof template.steps[number], { type: 'dress' }>;
      // 模板里每个 $参数 对应哪个部位：wish_dress_two = 裙子 + 配饰，wish_hair_look = 发色 + 配饰，wish_full_look = 发型 + 裙子 + 配饰
      const pools = (step.items ?? []).map((ref) => {
        const param = (template.params ?? []).find((p) => `$${p.name}` === ref);
        expect(param, `${template.id} ${ref}`).toBeDefined();
        const pick = param!.pick as { slot?: string; category?: string };
        return content.raw.items.items.filter(
          (i) => !i.none && i.slot !== 'petAcc' && (pick.slot ? i.slot === pick.slot : content.categoryOf(i.slot) === pick.category),
        );
      });
      expect(pools.every((pool) => pool.length > 0), template.id).toBe(true);
      // 真实运行时只取玩家拥有的、且对方没穿在身上的；这里按全集覆盖（拥有的只会是它的子集）
      const sentences: string[] = [];
      const walk = (depth: number, chosen: typeof content.raw.items.items) => {
        if (depth === pools.length) {
          const targets = chosen.map((item) => ({ slot: item.slot, itemId: item.id, en: item.en, zh: item.zh }));
          // 候选句型都试一遍：pick 按下标轮流取
          for (let i = 0; i < 12; i++) {
            sentences.push(makeEnglishWish(targets, { pick: (list) => list[Math.min(i, list.length - 1)] }, content).sentence);
          }
          return;
        }
        for (const item of pools[depth]) walk(depth + 1, [...chosen, item]);
      };
      walk(0, []);
      expect(sentences.length, template.id).toBeGreaterThan(1000);
      expect(missingPlans(sentences), template.id).toEqual([]);
      // 片段拼起来正好是原句，一个词不多、一个词不少
      const wrong = sentences
        .map((text) => [text, (plan(text) ?? []).map((id) => byId.get(id)!.text).join(' ')] as const)
        .filter(([text, joined]) => normalizeText(joined) !== normalizeText(text))
        .slice(0, 5);
      expect(wrong, template.id).toEqual([]);
    }
  });

  it('临时客人（2 件 / 3 件）：按 scenes/salon.ts makeLocalCustomer 的取法抽真实目标，每个句型都有片段', () => {
    // makeLocalCustomer 写在 salon.ts 的闭包里没有导出；这里只照它挑目标的规则重写一遍（挑完仍然交给真正的 makeEnglishWish）
    const pool = content.raw.items.items.filter((i) => !i.none && i.slot !== 'petAcc' && i.slot !== 'hairStyle');
    for (const tier of [2, 3] as const) {
      const sentences: string[] = [];
      for (let seed = 0; seed < 400; seed++) {
        const rng = new Rng(`local:${tier}:${seed}`);
        const targets: EnglishTarget[] = [];
        for (const item of rng.shuffle(pool)) {
          if (targets.length >= tier) break;
          if (!targets.some((t) => t.slot === item.slot)) targets.push({ slot: item.slot, itemId: item.id, en: item.en, zh: item.zh });
        }
        expect(targets.length, `seed ${seed}`).toBe(tier);
        for (let i = 0; i < 12; i++) {
          sentences.push(makeEnglishWish(targets, { pick: (list) => list[Math.min(i, list.length - 1)] }, content).sentence);
        }
      }
      // 再把「每个部位 × 每个部位」的组合扫一遍（同一件不会出现在两个部位上）
      const bySlot = new Map<string, typeof pool>();
      for (const item of pool) bySlot.set(item.slot, [...(bySlot.get(item.slot) ?? []), item]);
      const slots = [...bySlot.keys()];
      for (let a = 0; a < slots.length; a++) {
        for (let b = 0; b < slots.length; b++) {
          if (a === b) continue;
          const listA = bySlot.get(slots[a])!;
          const listB = bySlot.get(slots[b])!;
          const targets = [
            { slot: listA[0].slot, itemId: listA[0].id, en: listA[0].en, zh: listA[0].zh },
            { slot: listB[0].slot, itemId: listB[0].id, en: listB[0].en, zh: listB[0].zh },
          ];
          if (tier === 3) {
            for (let c = 0; c < slots.length; c++) {
              if (c === a || c === b) continue;
              const listC = bySlot.get(slots[c])!;
              sentences.push(makeEnglishWish([...targets, { slot: listC[0].slot, itemId: listC[0].id, en: listC[0].en, zh: listC[0].zh }], new Rng(`slot:${a}:${b}:${c}`), content).sentence);
            }
          } else {
            sentences.push(makeEnglishWish(targets, new Rng(`slot:${a}:${b}`), content).sentence);
          }
        }
      }
      expect(sentences.length, `tier ${tier}`).toBeGreaterThan(2000);
      expect(missingPlans(sentences), `tier ${tier}`).toEqual([]);
    }
  });
});

describe('对拍：方位小任务（prepositionLine）', () => {
  it('每只小伙伴 × 每件能待的家具 × 上 / 下', () => {
    for (const pet of content.raw.scenes.pets) {
      for (const furniture of content.raw.items.furniture.filter((f) => f.canHoldPet)) {
        for (const relation of ['on', 'under'] as const) {
          const wish = prepositionLine(pet.id, pet.defaultName, furniture.en, furniture.name, relation, content);
          expectPlan(wish.sentence);
        }
      }
    }
  });
});

describe('对拍：收银台题干与结果句（generateMathTask + 重新拼出的 instruction()）', () => {
  /** activities/cashier.ts 的 instruction() 写在类里没有导出，这里按源码重新拼一遍 */
  const instruction = (task: MathTask): string => {
    const hint = task.hint;
    switch (hint.kind) {
      case 'change':
        return `The customer paid ${hint.paid}. The price is ${hint.total}. How much change?`;
      case 'share':
        return `Share ${hint.total} treats among ${hint.groups} friends. How many does each friend get?`;
      case 'count':
        return `You have ${hint.have} treats. You need ${hint.need}. How many more?`;
      case 'add100':
      case 'make10':
        return `What is ${hint.a} plus ${hint.b}?`;
      case 'mul':
        return `There are ${hint.qty} treats. Each costs ${hint.unit} coins. How much altogether?`;
      case 'shape':
        return `Count the ${hint.ask.join(' and ')} shapes.`;
      case 'measure':
        return 'How many centimeters long is the ribbon?';
      case 'compare':
        return 'Which plate has more treats?';
      case 'sub':
        return `What is ${hint.counts[0]} minus ${hint.counts[1]}?`;
      case 'pattern':
        return 'Look at the flower pattern. What comes next?';
      case 'time':
        return 'What time is it?';
    }
  };

  it('全部模板 × 全部难度 × 大量种子：题干都有计划', () => {
    for (const templateId of MATH_TEMPLATE_IDS) {
      for (let level = 0; level <= 2; level++) {
        for (let seed = 0; seed < 150; seed++) {
          const task = generateMathTask(templateId, new Rng(`${templateId}:${level}:${seed}`), level);
          expectPlan(instruction(task));
        }
      }
    }
  });

  it('收银台会用到的模板：答对之后读答案的整句也有计划', () => {
    for (const templateId of CASHIER_MATH_TEMPLATE_IDS) {
      for (let level = 0; level <= 2; level++) {
        for (let seed = 0; seed < 150; seed++) {
          const task = generateMathTask(templateId, new Rng(`result:${templateId}:${level}:${seed}`), level);
          expect(task.answer, `${templateId} ${level} ${seed}`).toBeLessThanOrEqual(98);
          expectPlan(`Well done! The answer is ${task.answer}.`);
        }
      }
    }
  });

  it('带真实订单的题目（单价、数量来自订单）也在范围内', () => {
    const menu = content.raw.recipes.recipes;
    for (const templateId of CASHIER_MATH_TEMPLATE_IDS) {
      for (let seed = 0; seed < 60; seed++) {
        const rng = new Rng(`order:${templateId}:${seed}`);
        const [a, b] = rng.shuffle(menu);
        const task = generateMathTask(templateId, rng, seed % 3, { names: [a.name, b.name], prices: [a.price, b.price], qty: 2 + (seed % 8) });
        expectPlan(instruction(task));
      }
    }
  });
});

describe('对拍：星光英语屋', () => {
  it('每张卡片的整句（句型渲染或卡片自带台词）和单词都有计划', () => {
    let cards = 0;
    for (const topic of ENGLISH_TOPICS) {
      for (const card of cardsOfTopic(topic)) {
        cards += 1;
        const word = content.word(card.word)!;
        const pattern = card.pattern ? content.pattern(card.pattern) : undefined;
        expectPlan(pattern ? renderPattern(pattern, [word.en]).sentence : card.line);
        expectPlan(word.en);
      }
    }
    expect(cards).toBe(87);
  });

  it('英语屋里和金额有关的文案：金额来自 economy.json 的 englishRound', () => {
    for (const mode of ['word', 'sentence'] as const) {
      const coins = raw.economy.englishRound[mode].coins[0];
      expectPlan(`You did it yourself! You earned ${coins} star coins.`);
      expectPlan(`Hints used. Earn ${coins} coins next round by listening without hints.`);
      expectPlan(`Earn ${coins} star coins by listening without hints.`);
    }
  });
});

describe('对拍：魔法花园花束（bouquetSentence）', () => {
  it('单色花束（2–4 朵）', () => {
    for (const flower of FLOWERS) {
      for (let count = 2; count <= 4; count++) {
        expectPlan(bouquetSentence({ id: 'gb', npc: 'fox', tier: 1, lines: [{ flower, count }], total: count }, content));
      }
    }
  });

  it('双色花束（第一种 2–6 朵，第二种 2–5 朵）', () => {
    for (const a of FLOWERS) {
      for (const b of FLOWERS) {
        if (a.id === b.id) continue;
        for (const countA of [2, 6]) {
          for (const countB of [2, 5]) {
            const lines = [{ flower: a, count: countA }, { flower: b, count: countB }];
            expectPlan(bouquetSentence({ id: 'gb', npc: 'fox', tier: 2, lines, total: countA + countB }, content));
          }
        }
      }
    }
  });

  it('真实生成的订单（两种星级 × 大量种子）', () => {
    for (let seed = 0; seed < 200; seed++) {
      const order = makeBouquetOrder(new Rng(`bouquet:${seed}`), seed % 2 === 0 ? 1 : 2);
      expectPlan(bouquetSentence(order, content));
    }
  });
});

describe('对拍：任务步骤与居民台词', () => {
  it('每个任务模板的英文步骤文案（" / " 前半句）都有计划，且没有占位符', () => {
    let halves = 0;
    const unique = new Set<string>();
    for (const template of content.raw.quests.templates) {
      for (const text of template.stepTexts ?? []) {
        const cut = text.indexOf(' / ');
        if (cut <= 0) continue;
        const en = text.slice(0, cut);
        expect(en, template.id).not.toMatch(/[{}]|\$/);
        expectPlan(en);
        halves += 1;
        unique.add(en);
      }
    }
    // 62 处里有两处重复（Make a fruit salad. / Put your pet on the bed.），目录里按文本去重后是 60 条
    expect(halves).toBe(62);
    expect(unique.size).toBe(60);
    expect(entries.filter((e) => e.category === 'quest').length).toBe(60);
  });

  it('每个居民都有一句固定台词（ui/kit.ts 的 linesEn 没导出，按条数核对）', () => {
    const lines = entries.filter((e) => e.category === 'npc-line');
    expect(lines.length).toBe(content.raw.npcs.npcs.length);
    for (const line of lines) expectPlan(line.text);
    expectPlan('Hello! I am Mimi, your town guide. Tap me if you need help.');
    expectPlan('Hello! I love cake. Let’s bake something together!');
  });

  it('小镇居民的台词（scenes/town.ts 的 RESIDENTS）', () => {
    expectPlan('My magic picture fell apart. Can you help me put it back together?');
    expectPlan('Can you help me make and share treats at the bakery?');
    expectPlan('My toys are all mixed up. Can you help me tidy up?');
    expectPlan('Can you help me make a flower pattern in the garden?');
    expectPlan('Your pet wants to play! Can you bring a ball?');
    expectPlan('Thank you for fixing my picture! Shall we play again?');
  });
});

describe('对拍：小屋（activities/roomEditor.ts）', () => {
  it('家具互动：开关门 / 坐下起身 / 挪动 / 摆放 / 小伙伴待的位置', () => {
    for (const furniture of content.raw.items.furniture) {
      expectPlan(`Move the ${furniture.en}`);
      expectPlan(`Place the ${furniture.en}`);
      if (furniture.canHoldPet) {
        expectPlan(`on the ${furniture.en}`);
        expectPlan(`under the ${furniture.en}`);
      }
      const key = furniture.interactive?.[0];
      if (key === 'open') {
        expectPlan(`Open the ${furniture.en}`);
        expectPlan(`Close the ${furniture.en}`);
      }
      if (key === 'sit') {
        expectPlan(`Sit on the ${furniture.en}`);
        expectPlan(`Stand up from the ${furniture.en}`);
      }
    }
  });

  it('固定台词', () => {
    for (const text of [
      'Time for bed.', 'Wake up!', 'Turn on the light.', 'Turn off the light.', 'Put it away.', 'On the floor', 'No accessory',
      'Feed me, please!', 'Pat me, please!', 'Play ball with me!', 'Brush my fur, please!', 'Give me a bath!',
      'Feed the pet.', 'Pat the pet.', "Let's play ball!", 'Brush its fur.', 'Give it a bath.',
    ]) {
      expectPlan(text);
    }
  });

  it('时段、天气、人物动作：roomEditor.ts 里 TIME_INFO / WEATHER_INFO / CHAR_INFO 每一项的英文都有音频（改了文案没补音频时会红）', () => {
    const source = readFileSync(new URL('../../src/activities/roomEditor.ts', import.meta.url), 'utf8');
    for (const name of ['TIME_INFO', 'WEATHER_INFO', 'CHAR_INFO']) {
      const start = source.indexOf(`const ${name}`);
      expect(start, `roomEditor.ts 里找不到 ${name}`).toBeGreaterThan(-1);
      const block = source.slice(start);
      const stop = Math.min(...['};', '];'].map((tail) => block.indexOf(tail)).filter((at) => at > 0));
      const lines = [...block.slice(0, stop).matchAll(/\ben:\s*(['"])((?:\\.|(?!\1).)*)\1/g)].map((match) => match[2]);
      expect(lines.length, `${name} 里没有读到英文`).toBeGreaterThan(0);
      for (const text of lines) expectPlan(text);
    }
  });

  it('墙上的挂钟：12 小时 × 60 分钟的报时（整点读 o’clock，不到十分钟读 oh 几分）', () => {
    const lines: string[] = [];
    for (let hour = 1; hour <= 12; hour++) {
      lines.push(`It is ${hour} o'clock!`);
      for (let minute = 1; minute <= 59; minute++) lines.push(`It is ${hour} ${minute < 10 ? `oh ${minute}` : minute}.`);
    }
    expect(lines).toHaveLength(720);
    expect(missingPlans(lines)).toEqual([]);
    // 挂钟的句子用显式 id，不能按文本生成：It is 1 10. 和茶会钟面的 It is 1:10. 会生成同一个 id（it-is-1-10），
    // 已有的片段就被改名了。茶会钟面的句子保持原来的 id
    expect(plan("It is 1 o'clock!")).toEqual(['wall-clock-1-00']);
    expect(plan('It is 1 oh 5.')).toEqual(['wall-clock-1-05']);
    expect(plan('It is 1 10.')).toEqual(['wall-clock-1-10']);
    expect(plan('It is 1:10.')).toEqual(['it-is-1-10']);
    expect(byId.get('it-is-1-10')?.text).toBe('It is 1:10.');
    expect(entries.filter((e) => e.category === 'clock' && /^wall-clock-/.test(e.id))).toHaveLength(720);
  });

  it('切换房间主题的欢迎语：运行时读的是主题 id（只把第一个下划线换成空格）', () => {
    const themes = content.raw.items.roomThemes;
    expect(themes.length).toBeGreaterThan(0);
    expect(missingPlans(themes.map((theme) => `Welcome to ${theme.id.replace('_', ' ')} room!`))).toEqual([]);
  });
});

describe('对拍：整理玩具与找物（activities/sorting.ts）', () => {
  it('9 件东西 × 三个难度 + 结果句', () => {
    for (const thing of SORT_THINGS) {
      const lower = thing.en.toLowerCase();
      expectPlan(thing.en);
      expectPlan(`Find the ${lower}.`);
      for (const where of ['on the left', 'in the middle', 'on the right']) expectPlan(`Find the ${lower} ${where}.`);
      expectPlan(`You found the ${lower}!`);
      expectPlan(`Put the ${lower} here. Well done!`);
    }
    expectPlan('Find two plants.');
    expectPlan('You found two plants!');
    expectPlan('Look again.');
    expectPlan('One more plant.');
    expectPlan('You found it!');
    expectPlan('Try a different place.');
    expectPlan('All tidy!');
    expectPlan('Some toys need a different place.');
    expectPlan('Some toys still need a place.');
    expectPlan('Pick a toy, then put it in a box.');
    expectPlan('Listen, then tap the object.');
  });
});

describe('对拍：魔法拼图（activities/puzzle.ts）', () => {
  it('寻宝提示、行 / 列位置、完成句', () => {
    for (const flower of FLOWERS) expectPlan(`Find the ${flower.colorEn} ${flower.en}.`);
    for (const row of ['top', 'middle', 'bottom']) {
      for (let piece = 1; piece <= 4; piece++) expectPlan(`${row} row, piece ${piece}.`);
    }
    for (const count of [4, 9, 12]) expectPlan(`Puzzle complete! You matched ${count} pieces.`);
    expectPlan('Tap two pieces to swap them.');
    expectPlan('Swap the pieces.');
    expectPlan('Try the picture again.');
    expectPlan('Treasure found!');
    for (let seed = 0; seed < 60; seed++) {
      for (const id of treasureTargets((1 + (seed % 3)) as Tier, new Rng(`treasure:${seed}`))) {
        const flower = FLOWERS.find((f) => f.id === id)!;
        expectPlan(`Find the ${flower.colorEn} ${flower.en}.`);
      }
    }
  });
});

describe('对拍：茶会时间（activities/teaClock.ts）', () => {
  const clockText = (minutes: number): string => `${Math.floor(minutes / 60) || 12}:${String(minutes % 60).padStart(2, '0')}`;

  it('全部难度 × 大量种子：问句和「It is …」都有计划', () => {
    for (let level = 0; level <= 2; level++) {
      for (let seed = 0; seed < 200; seed++) {
        const time = clockText(generateMathTask('time', new Rng(`clock:${level}:${seed}`), level).answer);
        expectPlan(`Which clock shows ${time}?`);
        expectPlan(`It is ${time}.`);
      }
    }
    expectPlan('It is tea time!');
  });
});

describe('对拍：数一数盘子（activities/plateMath.ts）', () => {
  it('比一比 / 减一减 × 三档难度 × 大量种子', () => {
    for (const kind of ['compare', 'sub'] as const) {
      for (let level = 1; level <= 3; level++) {
        for (let seed = 0; seed < 150; seed++) {
          const counts = plateMathRound(kind, level as Tier, new Rng(`plates:${kind}:${level}:${seed}`));
          if (kind === 'compare') {
            expectPlan('Which plate has more, or are they the same?');
            expectPlan('That is right!');
          } else {
            expectPlan(counts[1] === 1 ? 'Give away one portion. How many are left?' : `Give away ${counts[1]} portions. How many are left?`);
            expectPlan(`${counts[0] - counts[1]} left.`);
          }
        }
      }
    }
    expectPlan('Give ten.');
    expectPlan('Give one.');
    for (let n = 1; n <= 9; n++) expectPlan(`Give ${n}.`);
  });
});

describe('对拍：朋友分餐（activities/sharing.ts）', () => {
  it('各档的心愿、还剩几份、分给谁', () => {
    for (const level of ['free', 1, 2, 3] as const) {
      for (const alternate of [false, true]) {
        const targets = sharingTargets(level, alternate);
        const total = targets.reduce((sum, count) => sum + count, 0);
        for (const want of targets) expectPlan(`I want ${want}.`);
        for (let left = 0; left <= total; left++) expectPlan(`${left} left`);
      }
    }
    for (const friend of ['Mimi', 'Bear', 'Kitty']) expectPlan(`One for ${friend}.`);
    expectPlan('Take one back.');
    expectPlan('Thank you for sharing!');
    expectPlan('Count the plates again.');
  });
});

describe('对拍：彩虹规律花束（activities/bouquetPattern.ts）', () => {
  it('「Add 1 red rose.」这类句子（只数一朵，所以永远是单数）', () => {
    expectPlan('Take out the flower.');
    for (const flower of FLOWERS) expectPlan(`Add ${flowerEn(flower, 1)}.`);
    for (let seed = 0; seed < 60; seed++) {
      for (const id of bouquetSequence((1 + (seed % 3)) as Tier, new Rng(`pattern:${seed}`)).target) {
        expectPlan(`Add ${flowerEn(FLOWERS.find((f) => f.id === id)!, 1)}.`);
      }
    }
    expectPlan('Your bouquet is ready!');
  });
});

describe('对拍：甜品屋点单与精品店购买（闭包里的字符串按源码重新拼）', () => {
  const recipeEn = (id: string): string => content.recipes.get(id)?.en ?? id;
  const item = (recipe: string, qty: number, toppings: string[]): string => {
    const tops = toppings.map((id) => content.ingredients.get(id)?.en).filter(Boolean).join(' and ');
    return `${qty} ${qty === 1 ? 'serving' : 'servings'} of ${recipeEn(recipe)}${tops ? ` with ${tops}` : ''}`;
  };
  const orderLine = (parts: string[]): string => `Can I have ${parts.join(' and ')}, please?`;

  it('单份、多份、加顶料', () => {
    for (const recipe of content.raw.recipes.recipes) {
      expectPlan(orderLine([item(recipe.id, 1, [])]));
      for (let qty = 2; qty <= 9; qty++) expectPlan(orderLine([item(recipe.id, qty, [])]));
      for (const topping of content.raw.recipes.toppings) expectPlan(orderLine([item(recipe.id, 1, [topping])]));
    }
  });

  it('任务里写死顶料的订单', () => {
    const fixed = content.raw.quests.templates.flatMap((template) =>
      template.steps.filter((step) => step.type === 'cook' && step.toppings?.length && step.recipe && !step.recipe.startsWith('$')));
    expect(fixed.length).toBe(5);
    for (const step of fixed) {
      if (step.type !== 'cook') continue;
      expectPlan(orderLine([item(step.recipe as string, 1, step.toppings ?? [])]));
    }
  });

  it('两份甜品（顺序不同句子不同）', () => {
    const menu = content.raw.recipes.recipes;
    for (const a of menu) {
      for (const b of menu) {
        if (a.id === b.id) continue;
        expectPlan(orderLine([item(a.id, 1, []), item(b.id, 1, [])]));
      }
    }
  });

  it('三份甜品、以及「其中一份要好几份」的两份订单：用片段拼（穷举会爆炸）', () => {
    const menu = content.raw.recipes.recipes;
    const toppings = content.raw.recipes.toppings;
    const texts: string[] = [];
    for (let a = 0; a < menu.length; a++) {
      for (let b = 0; b < menu.length; b++) {
        // story_starlight_party：三个 cook 步骤连在一起（distinct 只在做完之后才生效，所以三份可能是同一道）
        texts.push(orderLine([item(menu[a].id, 1, []), item(menu[b].id, 1, []), item(menu[(a + b) % menu.length].id, 1, [])]));
        // wish_bakery_party_big 走乘法时第一份会变成 2–9 份
        for (let qty = 2; qty <= 9; qty++) texts.push(orderLine([item(menu[a].id, qty, []), item(menu[b].id, 1, [])]));
      }
      for (const topping of toppings) {
        texts.push(orderLine([item(menu[a].id, 1, [topping])]));
        texts.push(orderLine([item(menu[a].id, 3, [topping])]));
      }
      texts.push(orderLine([item(menu[a].id, 2, ['cream', 'candle'])]));
      texts.push(orderLine([item(menu[a].id, 1, ['strawberry', 'cream', 'candle'])]));
    }
    expect(texts.length).toBeGreaterThan(5000);
    expect(missingPlans(texts)).toEqual([]);
  });

  it('点单片段的顺序：Can I have → 份数 → 甜品 → with 顶料 → and → … → , please?', () => {
    const menu = content.raw.recipes.recipes;
    for (let a = 0; a < menu.length; a += 3) {
      for (let b = 0; b < menu.length; b += 5) {
        const text = orderLine([item(menu[a].id, 4, ['cream', 'candle']), item(menu[b].id, 1, [])]);
        expect(plan(text), text).toEqual([
          'fr-can-i-have',
          'fr-servings-4',
          sentenceIdByText.get(normalizeText(recipeEn(menu[a].id))),
          'fr-with',
          sentenceIdByText.get('cream'),
          'fr-and',
          sentenceIdByText.get('candle'),
          'fr-and',
          'fr-servings-1',
          sentenceIdByText.get(normalizeText(recipeEn(menu[b].id))),
          'fr-order-please',
        ]);
      }
    }
  });

  it('随机散客 / 心愿订单（真实形状：1–3 份、每份 1–9 份、顶料 0–3 种）都有片段', () => {
    const menu = content.raw.recipes.recipes;
    const toppings = content.raw.recipes.toppings;
    for (let seed = 0; seed < 1500; seed++) {
      const rng = new Rng(`order:${seed}`);
      // 散客的已知食谱是全部食谱的子集，这里按全集抽（子集只会更少）
      const count = 1 + (seed % 3);
      const parts = [];
      for (let i = 0; i < count; i++) {
        const tops = Array.from({ length: seed % 4 }, () => rng.pick(toppings));
        parts.push(item(rng.pick(menu).id, rng.int(1, 9), [...new Set(tops)]));
      }
      expectPlan(orderLine(parts));
    }
  });

  it('份数超出 1–9、或者语法不对（1 servings）：不给计划，交给系统 TTS', () => {
    const cake = content.raw.recipes.recipes[0].id;
    expect(plan(`Can I have 10 servings of ${recipeEn(cake)}, please?`)).toBeNull();
    expect(plan(`Can I have 0 servings of ${recipeEn(cake)}, please?`)).toBeNull();
    expect(plan(`Can I have 1 servings of ${recipeEn(cake)}, please?`)).toBeNull();
    expect(plan(`Can I have 2 serving of ${recipeEn(cake)}, please?`)).toBeNull();
    expect(plan(`Can I have 1 serving of ${recipeEn(cake)} and 1 serving of ${recipeEn(cake)} and 1 serving of ${recipeEn(cake)} and 1 serving of ${recipeEn(cake)}, please?`)).toBeNull();
    // 美妆间的心愿不会被点单规则误伤，反过来也一样
    expect(plan('Can I have pink dress and gold crown?')).toEqual(['fr-can-i-have', 'pink-dress', 'fr-and', 'fr-wish-ask-gold-crown']);
    // 两份各一份的订单已经穷举成整句：整句优先，不走片段
    expect(plan('Can I have 1 serving of strawberry cake and 1 serving of cupcake, please?')).toEqual([
      'can-i-have-1-serving-of-strawberry-cake-and-1-serving-of-cupcake-please',
    ]);
    // 三份的没有整句，走片段
    expect(plan('Can I have 1 serving of strawberry cake and 1 serving of cupcake and 1 serving of macaron, please?')).toEqual([
      'fr-can-i-have', 'fr-servings-1', 'strawberry-cake', 'fr-and', 'fr-servings-1', 'cupcake', 'fr-and', 'fr-servings-1', 'macaron', 'fr-order-please',
    ]);
  });

  it('精品店：买下之后读的那句', () => {
    for (const good of content.raw.items.items.filter((i) => !i.none && i.price > 0)) expectPlan(`You bought the ${good.en}!`);
    for (const good of content.raw.items.furniture) expectPlan(`You bought the ${good.en}!`);
    expectPlan('It is yours now!');
  });
});

describe('对拍：陪小伙伴玩（activities/petPlay.ts）', () => {
  const TOYS = ['Teddy Bear', 'Bow', 'Toy Phone', 'Flower', 'Toy Kitchen', 'Plant'];

  it('玩具名、它开口要玩具的那句、方向', () => {
    for (const toy of TOYS) {
      expectPlan(toy);
      expectPlan(`Can I have the ${toy.toLowerCase()}?`);
    }
    for (const direction of ['Up', 'Down', 'Left', 'Right', 'Move']) expectPlan(direction);
    expectPlan('Turn over two cards.');
    expectPlan('Help your pet reach the toy.');
    expectPlan('All toys delivered!');
    expectPlan('Well done!');
    expectPlan('You got it!');
    expectPlan('Try again.');
  });
});

describe('对拍：界面固定文案', () => {
  it('页签、按钮、提示、反馈（照运行时源码抄的固定英文）', () => {
    const fixed = [
      // 外壳与页签
      'Dream Town', 'My Secret House', 'Dress-Up Salon', 'Magic Bakery', 'Magic Garden', 'Town Boutique', 'My Album', 'English Room', 'Town',
      'Play', 'Arrange', 'Room', 'Care', 'Accessories', 'Location', 'Orders', 'Free Kitchen', 'Decorate the Bakery', 'Flower Beds',
      'Bouquet Stand', 'Stickers', 'Photos', 'Recipes', 'Friends', 'Town Guide', 'Dress Up', 'Help a Guest', 'Fashion Show',
      'Take a Photo', 'Furniture', 'Room Themes', 'Hair', 'Dresses', 'Shoes', 'Accessories', 'Makeup', 'Pet Accessories',
      // 通用按钮
      'Listen', 'Listen Again', 'Close', 'Play Again', 'Free Play', 'Wish Round', 'Check', 'OK', 'Show Words', 'Next', 'Goodbye!',
      'Later', 'Great!', 'Play Challenges', 'Task complete!', 'New milestone!', 'New sticker!',
      // 活动
      'Toy Sorting', 'Find Objects', 'Magic Puzzle', 'Puzzle', 'Treasure Hunt', 'Tea Time', 'Count the Plates', 'Compare', 'Take Away',
      'Share with Friends', 'Rainbow Bouquet', 'Outfit Memory', 'Match Pairs', 'Give Toys', 'Follow the Path', 'Wrap Bouquet',
      'Me', 'Pet', 'Click an item to dress up!', 'Thank you! I love it!', 'Try On', 'Preview', 'It is yours now!',
      // 提示与反馈
      'Tap furniture to try it.', 'Choose All to see more furniture.', 'Your pet looks happy!', 'Pick a toy, then put it in a box.',
      'Pick a toy, then tap its box, or drag it.', 'Listen, then tap the object.', 'Well Done!', 'Try Again', 'Tap two pieces to swap them.',
      'It is tea time!', 'That is right!', 'Count again.', 'Thank you for sharing!', 'Count the plates again.',
      'Look at the first flowers. Continue the pattern.', 'Your bouquet is ready!', 'Nearly there. Try again.',
      'Stir the mixture.', 'Put it in the oven.', 'Delicious! Thank you for the treats.', 'Well done!', 'You got it!', 'Try again.',
      'The outfits match!', 'Outfit saved.', 'Dress your friend.', 'Remember this outfit.',
      'Listen, choose, and say it with us.', 'Listen and choose a picture.', 'Tap Listen to hear the question.',
      'Well done! Say it with us.', 'Round complete! Listen without hints next time to earn star coins.',
      'The sound did not play. Read the words and choose.',
    ];
    for (const text of fixed) expectPlan(text);
  });
});

describe('clipId / normalizeText / textHash', () => {
  it('clipId 的已知值', () => {
    expect(clipId("Let's play ball!")).toBe('let-s-play-ball');
    expect(clipId('Ice Cream')).toBe('ice-cream');
    expect(clipId('On the floor')).toBe('on-the-floor');
    expect(clipId('  Feed   the pet. ')).toBe('feed-the-pet');
    expect(clipId('What is 3 plus 4?')).toBe('what-is-3-plus-4');
    expect(clipId('')).toBe('');
  });

  it('normalizeText：去首尾空白、空白统一成单个空格、转小写', () => {
    expect(normalizeText('  Ice   Cream ')).toBe('ice cream');
    expect(normalizeText('On the floor')).toBe('on the floor');
    expect(normalizeText('')).toBe('');
    expect(normalizeText('Hello!')).toBe('hello!');
  });

  it('textHash：稳定、区分不同文本，算法和 core/rng.ts 的 hashSeed 相同', () => {
    expect(textHash('strawberry')).toBe(textHash('strawberry'));
    expect(textHash('strawberry')).toBe(textHash('  Strawberry '));
    expect(textHash('strawberry')).not.toBe(textHash('strawberries'));
    expect(textHash('')).toMatch(/^[0-9a-f]{8}$/);
    expect(textHash('strawberry')).toMatch(/^[0-9a-f]{8}$/);
    expect(textHash('I want a pink dress!')).toBe(hashSeed('i want a pink dress!').toString(16).padStart(8, '0'));
  });
});
