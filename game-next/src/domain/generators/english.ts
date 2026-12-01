/**
 * 英语句子拼装：按语法规则把真实的穿搭目标填进句型（a/an、不加冠词、复数）。
 * 只使用人工录入的句型和物品的说法，不做随机单词的无语义拼接。
 * 冠词和句型渲染规则从旧工程 game/src/core/english.ts 移植。
 */
import type { ContentCatalog } from '../content/catalog';
import type { PatternDef } from '../content/types';

/** 这些名词是复数或成对的，前面不加 a / an */
const NO_ARTICLE = new Set(['wings', 'lips', 'cheeks', 'shoes', 'tails', 'buns', 'hair']);

export function articleFor(phrase: string): '' | 'a' | 'an' {
  const words = phrase.trim().toLowerCase().split(/\s+/);
  if (NO_ARTICLE.has(words[words.length - 1] ?? '')) return '';
  return /^[aeiou]/.test(words[0] ?? '') ? 'an' : 'a';
}

/**
 * 把句型里的 {a} {b} 换成目标的说法，{art} {artA} 换成合适的冠词。
 * 目标不需要冠词时，连同冠词后面的空格一起省掉，不会留下双空格。
 * zhPhrases 是对应的中文说法，用来填中文句型。
 */
export function renderPattern(pattern: PatternDef, phrases: readonly string[], zhPhrases: readonly string[] = phrases): { en: string; zh: string } {
  let en = '';
  let slot = 0;
  const template = pattern.en;
  for (let i = 0; i < template.length; ) {
    if (template[i] === '{') {
      const end = template.indexOf('}', i);
      if (end < 0) {
        en += template.slice(i);
        break;
      }
      const token = template.slice(i + 1, end);
      i = end + 1;
      const phrase = phrases[slot] ?? '';
      if (token === 'a' || token === 'b') {
        en += phrase;
        slot += 1;
      } else if (token === 'art' || token === 'artA') {
        const article = articleFor(phrase);
        if (!article) {
          if (template[i] === ' ') i += 1;
          continue;
        }
        en += token === 'artA' ? article[0].toUpperCase() + article.slice(1) : article;
      } else {
        en += token;
      }
    } else {
      en += template[i];
      i += 1;
    }
  }
  let zhIndex = 0;
  const zh = pattern.zh.replace(/\{(\w+)\}/g, (_match: string, key: string) => {
    if (key === 'a' || key === 'b') return zhPhrases[zhIndex++] ?? '';
    return '';
  });
  return { en, zh };
}

/** 句型能不能用于这些目标：kinds 限定了目标的类别 */
export function patternFits(pattern: PatternDef, kinds: readonly string[]): boolean {
  if (!pattern.kinds || pattern.kinds.length === 0) return true;
  return kinds.every((kind) => pattern.kinds!.includes(kind));
}

/** 目标说法所属的类别（句型的 kinds 用它来筛选） */
export function kindOfSlot(slot: string): string {
  switch (slot) {
    case 'dress':
      return 'dress';
    case 'shoes':
      return 'shoes';
    case 'hairStyle':
    case 'hairColor':
      return 'hair';
    default:
      return 'accessory';
  }
}

/** 这个物品说法里有没有颜色词 */
export function colorWordsOf(catalog: ContentCatalog, words: readonly string[]): string[] {
  return words.filter((word) => catalog.words.get(word)?.theme === 'color');
}

export function capitalize(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

const SMALL = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];

/** 0–20 的英文数词；超出范围时直接返回数字 */
export function numberWord(n: number): string {
  return SMALL[n] ?? String(n);
}

/** 简单的规则复数：strawberry → strawberries，peach → peaches，cookie → cookies */
export function plural(word: string): string {
  if (/(s|x|z|ch|sh)$/i.test(word)) return `${word}es`;
  if (/[^aeiou]y$/i.test(word)) return `${word.slice(0, -1)}ies`;
  return `${word}s`;
}
