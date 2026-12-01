/**
 * 造型的数据定义和规则。槽位、皮肤、眼睛颜色的取值与旧工程保持一致（旧档导入时原样可用）。
 * 存档只存真实的 ItemId 和颜色，不存任何纹理或图层信息。
 */
import { cleanText } from '../errors';
import type { ContentCatalog } from '../content/catalog';

export const SLOTS = [
  'hairStyle',
  'hairColor',
  'dress',
  'shoes',
  'crown',
  'bag',
  'wings',
  'wand',
  'lips',
  'blush',
  'eyeshadow',
] as const;
/** 角色身上可以更换的 11 个槽位（宠物饰品 petAcc 不在角色造型里） */
export type Slot = (typeof SLOTS)[number];

/** 每个槽位都始终有内容：没戴配饰时是「不戴」这件物品，而不是空着 */
export type Outfit = Record<Slot, string>;

export const SKIN_IDS = ['peach', 'cream', 'honey', 'cocoa'] as const;
export type SkinId = (typeof SKIN_IDS)[number];

export const EYE_IDS = ['violet', 'brown', 'blue', 'green'] as const;
export type EyeId = (typeof EYE_IDS)[number];

export interface Appearance {
  skin: SkinId;
  eyes: EyeId;
}

export interface Look {
  appearance: Appearance;
  outfit: Outfit;
}

export function isSlot(value: unknown): value is Slot {
  return typeof value === 'string' && (SLOTS as readonly string[]).includes(value);
}

export function isSkin(value: unknown): value is SkinId {
  return typeof value === 'string' && (SKIN_IDS as readonly string[]).includes(value);
}

export function isEye(value: unknown): value is EyeId {
  return typeof value === 'string' && (EYE_IDS as readonly string[]).includes(value);
}

// ───────────────────────── 默认值与整理规则 ─────────────────────────

/** 新角色的默认造型（沿用旧工程） */
export const DEFAULT_APPEARANCE: Appearance = { skin: 'peach', eyes: 'violet' };

export const DEFAULT_LOOK: Look = {
  appearance: DEFAULT_APPEARANCE,
  outfit: {
    hairStyle: 'hair_long',
    hairColor: 'hairc_yellow',
    dress: 'dress_pink',
    shoes: 'shoes_pink',
    crown: 'crown_gold',
    bag: 'bag_none',
    wings: 'wings_none',
    wand: 'wand_none',
    lips: 'lips_natural',
    blush: 'blush_pink',
    eyeshadow: 'eyes_none',
  },
};

export const NICKNAME_MAX = 12;
export const PET_NAME_MAX = 8;
/** 创建角色时可以直接选的免费初始穿搭 */
export const STARTER_DRESS_IDS = ['dress_pink', 'dress_blue', 'dress_yellow'];
export const STARTER_SHOE_IDS = ['shoes_pink', 'shoes_white'];
export const DEFAULT_THEME = 'strawberry';
export const FAIRY_NAMES = ['苏小莓', '小星莓', '草莓酱', '甜甜', '朵朵', '小彩虹', '桃桃', '布丁', '月亮', '花花', '奶糖', '小云朵'];

/** 「不戴」这类空槽位物品的 ID，例如 crown_none */
export function noneItemOf(catalog: ContentCatalog, slot: Slot): string | undefined {
  return catalog.itemsBySlot.get(slot)?.find((item) => item.none)?.id;
}

/** 外部给进来的造型：可以缺字段、可以有不在槽位上的物品，整理时逐项核对 */
export interface LookInput {
  appearance?: Partial<Appearance> | null;
  outfit?: Partial<Record<Slot, string>> | null;
}

/**
 * 把外部给的造型整理成合法造型：不认识的物品 ID 不会写进造型，而是放进 unknownIds 交给调用方记录。
 * 读取存档、导入备份、旧档迁移时都要过这里。
 */
export function normalizeLook(input: LookInput | null | undefined, catalog: ContentCatalog): { look: Look; unknownIds: string[] } {
  const outfit: Outfit = { ...DEFAULT_LOOK.outfit };
  const unknownIds: string[] = [];
  const source = input?.outfit;
  if (source) {
    for (const slot of SLOTS) {
      const id = source[slot];
      if (typeof id !== 'string' || !id) continue;
      const item = catalog.items.get(id);
      if (item && item.slot === slot) outfit[slot] = id;
      else unknownIds.push(id);
    }
  }
  const skin = input?.appearance?.skin;
  const eyes = input?.appearance?.eyes;
  const appearance: Appearance = {
    skin: isSkin(skin) ? skin : DEFAULT_APPEARANCE.skin,
    eyes: isEye(eyes) ? eyes : DEFAULT_APPEARANCE.eyes,
  };
  return { look: { appearance, outfit }, unknownIds };
}

/** 造型的可比较形式：用来判断「真的变了没有」，避免无意义的写库 */
export function lookKey(look: Look): string {
  return `${look.appearance.skin}|${look.appearance.eyes}|${SLOTS.map((slot) => look.outfit[slot]).join(',')}`;
}

/** 昵称：去掉控制字符和尖括号，限制长度；空昵称给一个默认的名字 */
export function cleanNickname(text: unknown): string {
  return cleanText(text, NICKNAME_MAX) || FAIRY_NAMES[0];
}
