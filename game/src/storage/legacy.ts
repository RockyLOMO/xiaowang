/**
 * 旧原型《星光公主梦幻屋》的存档迁移。
 * 同源下存在 localStorage 键 starlight_princess_dreamhouse_v1 时读取并映射；
 * 旧档不删除，新档创建成功后由调用方写入迁移标记。
 * 不同域名 / 浏览器读不到旧档，需要先从旧页面导出 JSON 再在这里导入。
 */
import type { Content } from '../core/content';
import type { SaveData, Slot } from '../core/types';
import { SLOTS } from '../core/types';
import { createNewSave } from '../core/rules';
import { readLocal } from './db';

export const LEGACY_KEY = 'starlight_princess_dreamhouse_v1';
export const LEGACY_LABEL = '星光公主梦幻屋（旧版原型）';

export interface LegacySave {
  coins: number;
  stars: number;
  grade: number;
  soundEnabled: boolean;
  unlockedItems: string[];
  outfit: Record<string, string>;
  stats?: {
    englishSolved?: number;
    mathSolved?: number;
    mathTopics?: { add?: number; sub?: number; mul?: number };
    practicedWords?: Record<string, { en?: string; zh?: string; count?: number }>;
  };
}

/** 旧存档的槽位名 → 新槽位名 */
const LEGACY_SLOTS: Record<string, string> = { eyes: 'eyeshadow' };

/** 旧物品 id → 新槽位。原型里的发型同时带颜色，拆成「发型 + 发色」两个槽位 */
const LEGACY_ITEMS: Record<string, Partial<Record<Slot, string>>> = {
  hair_blonde: { hairStyle: 'hair_long', hairColor: 'hairc_yellow' },
  hair_pink: { hairStyle: 'hair_twin', hairColor: 'hairc_pink' },
  hair_brown: { hairStyle: 'hair_long', hairColor: 'hairc_brown' },
  hair_lavender: { hairStyle: 'hair_twin', hairColor: 'hairc_purple' },
  // 原型里兔兔是一件配饰；新版里伙伴是独立角色，默认带过来一只小兔子
  pet_bunny: {},
  pet_none: {},
};

const LEGACY_STATS: Record<string, string[]> = {
  add: ['math.add20'],
  sub: ['math.change'],
  mul: ['math.mul'],
};

export function readLegacySave(): LegacySave | null {
  const raw = readLocal(LEGACY_KEY);
  if (!raw) return null;
  try {
    return parseLegacy(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** 宽松识别旧档：字段缺失或不合法时取默认值，结构完全不对返回 null */
export function parseLegacy(raw: unknown): LegacySave | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.coins !== 'number' || typeof o.outfit !== 'object' || o.outfit === null) return null;
  const int = (v: unknown, fallback: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.trunc(v))) : fallback;
  const list = (v: unknown, max: number) =>
    Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length <= 40))].slice(0, max) : [];
  const outfit: Record<string, string> = {};
  for (const [k, v] of Object.entries(o.outfit as Record<string, unknown>)) {
    if (typeof v === 'string' && v.length <= 40 && k.length <= 24) outfit[k] = v;
  }
  const stats = o.stats && typeof o.stats === 'object' ? (o.stats as LegacySave['stats']) : undefined;
  return {
    coins: int(o.coins, 0, 10_000_000),
    stars: int(o.stars, 0, 10_000_000),
    grade: o.grade === 2 ? 2 : 1,
    soundEnabled: o.soundEnabled !== false,
    unlockedItems: list(o.unlockedItems, 300),
    outfit,
    stats,
  };
}

export interface LegacyConversion {
  save: SaveData;
  unknownItemIds: string[];
}

/** 把旧档转换成新存档：金币、星星、难度、声音、已解锁物品、造型、练习统计都带过来 */
export function convertLegacy(
  legacy: LegacySave,
  content: Content,
  characterId: string,
  now = Date.now(),
): LegacyConversion {
  const outfit: Partial<Record<string, string>> = {};
  const unknownItemIds: string[] = [];
  for (const [rawKey, value] of Object.entries(legacy.outfit)) {
    const key = LEGACY_SLOTS[rawKey] ?? rawKey;
    const mapped = LEGACY_ITEMS[value];
    if (mapped) {
      for (const [slot, id] of Object.entries(mapped)) outfit[slot] = id;
      continue;
    }
    const item = content.item(value);
    if (item && item.slot === key) outfit[key] = value;
    else unknownItemIds.push(value);
  }
  const hadBunny = legacy.unlockedItems.includes('pet_bunny') || legacy.outfit.pet === 'pet_bunny';
  const save = createNewSave(
    {
      characterId,
      nickname: '苏小莓',
      appearance: { skin: 'peach', eyes: 'violet' },
      outfit,
      themeId: 'strawberry',
      petKind: 'rabbit',
      petName: hadBunny ? '棉花糖' : content.petDef('rabbit')?.defaultName ?? '棉花糖',
    },
    content,
    now,
  );

  save.inventory.coins = legacy.coins;
  save.inventory.stars = legacy.stars;
  for (const id of legacy.unlockedItems) {
    if (LEGACY_ITEMS[id]) continue;
    const item = content.item(id);
    if (item && !save.inventory.ownedItems.includes(id)) save.inventory.ownedItems.push(id);
    else if (!item) unknownItemIds.push(id);
  }
  save.settings.sound = legacy.soundEnabled;
  save.settings.curriculum = legacy.grade === 2 ? 'g2' : 'g1';
  save.progress.compat = {
    unknownItemIds: [...new Set(unknownItemIds)],
    legacy: LEGACY_KEY,
  };

  // 练习统计：旧档只有汇总次数，无法对应到具体单词，保留为兼容记录
  const stats = legacy.stats;
  if (stats) {
    const add = (skillId: string, n: number) => {
      if (!(n > 0)) return;
      const stat = save.learning.skills[skillId] ?? { independent: 0, hinted: 0, skipped: 0 };
      save.learning.skills[skillId] = { ...stat, independent: stat.independent + n };
    };
    add('legacy.english', stats.englishSolved ?? 0);
    for (const [topic, ids] of Object.entries(LEGACY_STATS)) add(ids[0], stats.mathTopics?.[topic as 'add'] ?? 0);
    // practicedWords 以物品英文名为键（"pink dress"），拆成 pink / dress 两个词各记一次练习
    for (const [phrase, info] of Object.entries(stats.practicedWords ?? {})) {
      const item = content.raw.items.items.find((i) => i.en === phrase);
      if (!item) continue;
      for (const wordId of item.words) add(`en.word.${wordId}`, info?.count ?? 0);
    }
  }
  // 迁移过来的造型要经过所有权校验后真正穿在身上
  for (const slot of SLOTS) {
    const id = outfit[slot];
    const item = id ? content.item(id) : undefined;
    if (item && item.slot === slot && save.inventory.ownedItems.includes(id!)) save.profile.outfit[slot] = id!;
  }
  return { save, unknownItemIds: [...new Set(unknownItemIds)] };
}
