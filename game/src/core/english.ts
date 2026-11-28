/**
 * 英语愿望句生成：用真实的穿搭目标填入句型，顺便得到需要练习的词。
 * 中文提示始终可用；听不懂只会重复或缩小选项，不扣奖励。
 */
import type { Content } from './content';
import type { EnglishPart, EnglishTarget, EnglishWish, PatternDef, PetKind } from './types';

/** 这些名词是不可数或复数，前面不加 a / an */
const NO_ARTICLE = new Set(['wings', 'lips', 'cheeks', 'shoes', 'tails', 'buns', 'hair']);

export function articleFor(phrase: string): '' | 'a' | 'an' {
  const words = phrase.trim().toLowerCase().split(/\s+/);
  if (NO_ARTICLE.has(words[words.length - 1])) return '';
  return /^[aeiou]/.test(words[0] ?? '') ? 'an' : 'a';
}

/** 把句型里的 {a} {b} {art} {artA} 换成真实内容，同时标出哪些片段是关键词 */
export function renderPattern(pattern: PatternDef, phrases: string[], extra: Record<string, string> = {}): { sentence: string; parts: EnglishPart[] } {
  const parts: EnglishPart[] = [];
  let buf = '';
  let slot = 0;
  const push = (text: string, key: boolean) => {
    if (!text) return;
    const last = parts[parts.length - 1];
    if (last && last.key === key) last.text += text;
    else parts.push({ text, key });
  };
  const template = pattern.en;
  for (let i = 0; i < template.length; ) {
    if (template[i] === '{') {
      const j = template.indexOf('}', i);
      const tok = template.slice(i + 1, j);
      i = j + 1;
      if (tok === 'a' || tok === 'b' || tok === 'pet' || tok === 'furniture') {
        push(buf, false);
        buf = '';
        push(phrases[slot] ?? '', true);
        slot++;
      } else if (tok === 'art' || tok === 'artA') {
        const art = articleFor(phrases[slot] ?? '');
        if (!art) {
          // 没有冠词时连同后面的空格一起省掉
          if (template[i] === ' ') i++;
          continue;
        }
        buf += tok === 'artA' ? art[0].toUpperCase() + art.slice(1) : art;
      } else if (typeof extra[tok] === 'string') {
        buf += extra[tok];
      } else {
        buf += tok;
      }
    } else {
      buf += template[i];
      i++;
    }
  }
  push(buf, false);
  return { sentence: parts.map((p) => p.text).join(''), parts };
}

export function fillZh(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (m, key: string) => values[key] ?? m);
}

const KIND_OF: Record<string, string> = {
  dress: 'dress',
  shoes: 'shoes',
  lips: 'makeup',
  blush: 'makeup',
  eyeshadow: 'makeup',
  crown: 'accessory',
  bag: 'accessory',
  wings: 'accessory',
  wand: 'accessory',
  hairStyle: 'hair',
  hairColor: 'hair',
};

export function englishSkillIds(itemId: string, content: Content): string[] {
  const item = content.item(itemId);
  if (!item) return [];
  return item.words.map((w) => `en.word.${w}`);
}

/** 根据目标物品生成一句英文愿望 */
export function makeEnglishWish(targets: EnglishTarget[], rng: { pick: <T>(a: readonly T[]) => T }, content: Content): EnglishWish {
  const patterns = content.raw.skills.patterns;
  let candidates = patterns.filter(
    (p) =>
      p.slots === targets.length &&
      p.id !== 'putpet' &&
      (!p.kinds || targets.every((t) => p.kinds!.includes(KIND_OF[t.slot] ?? 'dress'))) &&
      !(p.id === 'look' && targets.some((t) => !articleFor(t.en))),
  );
  if (!candidates.length) {
    const fallback = patterns.find((p) => p.id === (targets.length === 1 ? 'want' : 'want2')) ?? patterns[0];
    candidates = [fallback];
  }
  const pattern = rng.pick(candidates);
  const { sentence, parts } = renderPattern(pattern, targets.map((t) => t.en));
  const zh = fillZh(
    pattern.zh,
    Object.fromEntries(targets.map((t, i) => [i === 0 ? 'a' : 'b', t.zh])),
  );
  const skillIds = Array.from(new Set(targets.flatMap((t) => englishSkillIds(t.itemId, content))));
  return { patternId: pattern.id, sentence, parts, zh, targets, skillIds };
}

/** 方位介词小任务：Put the cat on the bed! */
export function prepositionLine(
  petKind: PetKind,
  petName: string,
  furnitureEn: string,
  furnitureZh: string,
  relation: 'on' | 'under',
  content: Content,
): EnglishWish {
  const petWord = content.word(petKind) ?? { en: petKind, zh: petName };
  const pattern: PatternDef = {
    id: 'putpet',
    en: 'Put the {pet} {prep} the {furniture}!',
    zh: '把{petZh}放到{furnitureZh}{prepZh}！',
    slots: 0,
  };
  const { sentence, parts } = renderPattern(pattern, [petWord.en, furnitureEn], { prep: relation });
  const zh = `把${petName}放到${furnitureZh}${relation === 'on' ? '上' : '下面'}！`;
  const furnitureWords = content.raw.items.furniture.find((f) => f.en === furnitureEn)?.words ?? [];
  const skillIds = [`en.word.${relation}`, `en.word.${petKind}`, ...furnitureWords.map((w) => `en.word.${w}`)];
  return {
    patternId: 'putpet',
    sentence,
    parts,
    zh,
    targets: [],
    skillIds: Array.from(new Set(skillIds.filter((id) => content.word(id.slice('en.word.'.length))))),
  };
}
