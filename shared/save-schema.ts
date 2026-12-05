/**
 * 存档的线上格式（wire schema）与纯校验逻辑。
 *
 * 游戏端（game/src/storage/transfer.ts 的导入、云存档的上传和下载）和服务端（server/src/saves.ts）共用这一份：
 * 同一段 JSON 在两边得到同一个结论。这个文件不依赖任何模块，可以同时被浏览器打包和 Node 加载。
 *
 * 约定：
 * - 存档包（bundle）里每个角色的照片不带二进制：要么带 `pngRef`（按 sha256 引用已上传的图片），要么带 `pngDataUrl`（内嵌，旧格式）；
 * - 任何多余字段、类型不对、长度超限、ID 格式不对都算错误，不会被悄悄忽略；
 * - 出现 `__proto__` / `constructor` / `prototype` 这类键一律拒绝（防止原型污染）。
 */

export const SAVE_FORMAT = 'dreamtown-save';
/** v2：每个角色多了 garden（魔法花园）。v1 的文件仍然可以导入 */
export const SAVE_FORMAT_VERSION = 2;
/** 存档结构版本（profile.schemaVersion） */
export const SAVE_SCHEMA_VERSION = 1;
/** 一个存档包的最大体积（与游戏里导入文件的上限一致） */
export const MAX_SAVE_BYTES = 24 * 1024 * 1024;
/** 一张照片的 PNG 最大字节数（内嵌 dataURL 时最多 5 600 000 个字符，约 4.2 MB 二进制） */
export const MAX_PHOTO_BYTES = 4_200_000;
/** 单个账号最多多少个角色（与游戏内容 economy.maxProfiles 一致；game/tests/unit/saveSchema.test.ts 核对） */
export const MAX_PROFILES = 5;

/** 造型槽位：必须和 game/src/core/types.ts 的 SLOTS 相同 */
export const SAVE_SLOTS = [
  'hairStyle', 'hairColor', 'dress', 'shoes', 'crown', 'bag', 'wings', 'wand', 'lips', 'blush', 'eyeshadow',
] as const;
/** 花的种类：必须和 game/src/core/types.ts 的 FLOWER_IDS 相同 */
export const SAVE_FLOWER_IDS = ['rose', 'tulip', 'sunflower', 'lily', 'daisy', 'lavender', 'carnation', 'bluebell'] as const;

// ───────────────────── 小型结构校验 ─────────────────────
export type S =
  | { k: 'str'; max: number; match?: RegExp }
  | { k: 'num'; min: number; max: number; integer?: boolean }
  | { k: 'bool' }
  | { k: 'enum'; values: readonly string[] }
  | { k: 'union'; of: S[] }
  /** 可以是 null */
  | { k: 'nullable'; of: S }
  | { k: 'arr'; item: S; max: number }
  | { k: 'obj'; fields: Record<string, S>; opt?: readonly string[] }
  | { k: 'dict'; value: S; max: number; key?: RegExp };

export const str = (max: number, match?: RegExp): S => ({ k: 'str', max, match });
export const int = (min: number, max: number): S => ({ k: 'num', min, max, integer: true });
export const num = (min: number, max: number): S => ({ k: 'num', min, max });
export const bool: S = { k: 'bool' };
export const en = (...values: string[]): S => ({ k: 'enum', values });
export const nullable = (of: S): S => ({ k: 'nullable', of });
export const arr = (item: S, max: number): S => ({ k: 'arr', item, max });
export const obj = (fields: Record<string, S>, opt?: readonly string[]): S => ({ k: 'obj', fields, opt });
export const dict = (value: S, max: number, key?: RegExp): S => ({ k: 'dict', value, max, key });

export const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ID = str(64, ID_RE);
const TS = int(0, 4102444800000); // 到 2100 年
const OUTFIT = obj(Object.fromEntries(SAVE_SLOTS.map((s) => [s, str(40)])));
const APPEARANCE = obj({ skin: str(16), eyes: str(16) });
const LOOK = obj({ appearance: APPEARANCE, outfit: OUTFIT });
const NAME = str(24);
const SHA256_RE = /^[a-f0-9]{64}$/;

const PROFILE = obj({
  characterId: ID,
  nickname: NAME,
  appearance: APPEARANCE,
  outfit: OUTFIT,
  themeId: str(32),
  createdAt: TS,
  updatedAt: TS,
  lastScene: str(32),
  tutorialDone: bool,
  revision: int(0, 1_000_000_000),
  schemaVersion: int(1, 99),
});
const PROGRESS = obj({
  characterId: ID,
  unlocks: arr(str(32), 50),
  storyFlags: dict(bool, 500),
  milestones: arr(str(32), 50),
  claimedEventIds: arr(str(96), 6000),
  stickers: arr(str(32), 100),
  discovered: arr(str(32), 100),
  visited: dict(int(0, 1_000_000_000), 30),
  wishCursor: int(0, 1_000_000_000),
  metrics: dict(int(0, 1_000_000_000), 100),
  compat: obj({ unknownItemIds: arr(str(64), 300), legacy: str(64) }, ['legacy']),
});
const PLACED = obj({
  instanceId: str(64),
  furnitureId: str(40),
  x: int(-20, 20),
  y: int(-20, 20),
  rotation: int(0, 3),
  z: int(-9, 9),
  state: dict({ k: 'union', of: [bool, str(32)] }, 20, /^[a-z:]{1,24}$/),
  placedAt: TS,
});
const PET_SPOT = obj(
  { kind: en('floor', 'furniture'), x: num(0, 1), y: num(0, 1), instanceId: str(64), relation: en('on', 'under') },
  ['x', 'y', 'instanceId', 'relation'],
);
const LAYOUT = obj({ id: str(64), name: NAME, themeId: str(32), furniture: arr(PLACED, 200) });
const ROOM = obj({
  roomId: str(96),
  characterId: ID,
  themeId: str(32),
  furniture: arr(PLACED, 200),
  ambience: obj({ time: en('morning', 'day', 'evening', 'night'), weather: en('sunny', 'rainy', 'snowy') }),
  petSpot: PET_SPOT,
  layouts: arr(LAYOUT, 3),
});
const INVENTORY = obj({
  characterId: ID,
  coins: int(0, 10_000_000),
  stars: int(0, 10_000_000),
  ownedItems: arr(str(40), 500),
  ownedThemes: arr(str(32), 20),
  furniture: arr(obj({ instanceId: str(64), furnitureId: str(40) }), 200),
  recipes: arr(str(32), 50),
  presets: arr(obj({ id: str(64), name: NAME, outfit: OUTFIT }), 20),
  customRecipes: arr(obj({ id: str(64), name: NAME, recipe: str(32), toppings: arr(str(32), 8), createdAt: TS }), 30),
});
const PET = obj({
  characterId: ID,
  kind: en('cat', 'rabbit', 'dog', 'duck'),
  name: NAME,
  accessory: str(40),
  affinity: int(0, 1_000_000),
  mood: int(0, 100),
  firstActions: arr(str(16), 10),
  unlockedActions: arr(str(16), 10),
  favoriteFound: bool,
  sleeping: bool,
});
const NPCS = obj({
  characterId: ID,
  outfits: dict(OUTFIT, 20, ID_RE),
  friendship: dict(int(0, 1_000_000), 30, ID_RE),
  flags: dict(bool, 100),
});
const QUEST = obj({
  questId: str(80),
  characterId: ID,
  templateId: str(64),
  kind: en('story', 'wish', 'challenge'),
  title: str(160),
  scene: str(32),
  npc: str(32),
  params: dict(str(40), 20),
  seed: int(0, 4_294_967_295),
  stepIndex: int(0, 99),
  stepState: obj({ done: arr(str(40), 20), flag: bool }),
  cooked: arr(str(32), 20),
  status: en('active', 'completed', 'claimed', 'skipped'),
  createdAt: TS,
});
const PHOTO = obj(
  {
    photoId: str(80),
    characterId: ID,
    sceneId: str(32),
    createdAt: TS,
    background: str(32),
    expression: en('smile', 'happy', 'wink', 'surprised', 'sleepy'),
    pose: en('stand', 'wave', 'twirl', 'jump', 'sit'),
    look: LOOK,
    subjectName: NAME,
    stickers: arr(obj({ id: str(48), x: num(0, 1), y: num(0, 1), size: num(16, 200) }), 8),
    svg: str(600_000),
    /** 旧格式：图片内嵌在存档里 */
    pngDataUrl: str(5_600_000, /^data:image\/png;base64,[A-Za-z0-9+/=]+$/),
    /** 云存档：图片已经单独上传，这里只记它的 sha256 和字节数 */
    pngRef: obj({ sha256: str(64, SHA256_RE), bytes: int(1, MAX_PHOTO_BYTES) }),
  },
  ['pngDataUrl', 'pngRef'],
);
const LEARNING = obj({
  characterId: ID,
  // 技能 id 形如 math.add20 / en.word.pink / legacy.english：比普通 id 多了点，所以单独用一条规则
  skills: dict(obj({ independent: int(0, 1_000_000), hinted: int(0, 1_000_000), skipped: int(0, 1_000_000) }), 500, /^[A-Za-z0-9_.-]{1,64}$/),
  levels: dict(int(0, 9), 100),
  streaks: dict(int(0, 99), 100),
  recent: arr(obj({ at: TS, skillId: str(64), outcome: en('independent', 'hinted', 'skipped'), label: str(64) }), 80),
});
const SETTINGS = obj(
  {
    characterId: ID,
    sound: bool,
    bgm: bool,
    motion: bool,
    voice: bool,
    restMinutes: int(0, 180),
    curriculum: en('g1', 'g2', 'both'),
    subjectRatio: en('even', 'math', 'english'),
    parentPin: str(8, /^\d{0,8}$/),
    // 英语单词的朗读声音。旧版本导出的文件里没有它；不认识的声音包在读取存档时会换成默认的那一套，所以这里只查格式
    languageMode: en('en-zh', 'en', 'zh-en'),
    actionVoice: bool,
    chineseNarration: bool,
    voiceEn: str(32, /^[A-Za-z0-9_-]{0,32}$/),
    // 系统语音兜底。旧版本导出的文件里没有它，读取存档时按开启处理
    voiceFallback: bool,
  },
  ['migrateLegacyAsked', 'voiceEn', 'languageMode', 'actionVoice', 'chineseNarration', 'voiceFallback'],
);
/** 魔法花园：4 块花圃、花篮里每种花的数量、包好的花束数 */
const GARDEN = obj({
  characterId: ID,
  plots: arr(obj({ id: int(0, 3), flower: nullable(en(...SAVE_FLOWER_IDS)), stage: int(0, 3) }), 4),
  flowers: dict(int(0, 999), SAVE_FLOWER_IDS.length, new RegExp(`^(?:${SAVE_FLOWER_IDS.join('|')})$`)),
  bouquets: int(0, 1_000_000_000),
});
export const PROFILE_BUNDLE = obj(
  {
    profile: PROFILE,
    progress: PROGRESS,
    inventory: INVENTORY,
    rooms: arr(ROOM, 4),
    pet: PET,
    npcs: NPCS,
    quests: arr(QUEST, 20),
    album: arr(PHOTO, 60),
    learning: LEARNING,
    settings: SETTINGS,
    // 魔法花园（P1）。v1 导出的文件里没有它
    garden: GARDEN,
  },
  ['garden'],
);
export const BUNDLE = obj(
  {
    format: en(SAVE_FORMAT),
    formatVersion: int(1, 99),
    exportedAt: str(40),
    app: obj({ schemaVersion: int(1, 99), contentVersion: str(32) }),
    profiles: arr(PROFILE_BUNDLE, MAX_PROFILES),
  },
  ['app'],
);

export function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** 逐字段校验；errors 最多收集 30 条 */
export function checkShape(schema: S, value: unknown, path: string, errors: string[]): void {
  if (errors.length >= 30) return;
  const bad = (why: string) => errors.push(`${path || '根节点'} ${why}`);
  switch (schema.k) {
    case 'str':
      if (typeof value !== 'string') bad('应为文字');
      else if (value.length > schema.max) bad(`过长（最多 ${schema.max}）`);
      else if (schema.match && !schema.match.test(value)) bad('格式不正确');
      break;
    case 'num':
      if (typeof value !== 'number' || !Number.isFinite(value)) bad('应为数字');
      else if (value < schema.min || value > schema.max) bad(`超出范围 ${schema.min}–${schema.max}`);
      else if (schema.integer && !Number.isInteger(value)) bad('应为整数');
      break;
    case 'bool':
      if (typeof value !== 'boolean') bad('应为是 / 否');
      break;
    case 'enum':
      if (typeof value !== 'string' || !schema.values.includes(value)) bad('不在允许的取值里');
      break;
    case 'nullable':
      if (value !== null) checkShape(schema.of, value, path, errors);
      break;
    case 'union': {
      if (!schema.of.some((s) => {
        const probe: string[] = [];
        checkShape(s, value, '', probe);
        return probe.length === 0;
      })) {
        bad('类型不正确');
      }
      break;
    }
    case 'arr':
      if (!Array.isArray(value)) bad('应为列表');
      else if (value.length > schema.max) bad(`列表过长（最多 ${schema.max}）`);
      else value.forEach((x, i) => checkShape(schema.item, x, `${path}[${i}]`, errors));
      break;
    case 'obj': {
      if (!isObj(value)) {
        bad('应为对象');
        break;
      }
      const opt = schema.opt ?? [];
      for (const [key, field] of Object.entries(schema.fields)) {
        if (!Object.hasOwn(value, key)) {
          if (!opt.includes(key)) bad(`缺少 ${key}`);
          continue;
        }
        checkShape(field, value[key], path ? `${path}.${key}` : key, errors);
      }
      for (const key of Object.keys(value)) if (!Object.hasOwn(schema.fields, key)) bad(`含未知字段 ${key}`);
      break;
    }
    case 'dict': {
      if (!isObj(value)) {
        bad('应为对象');
        break;
      }
      const entries = Object.entries(value);
      if (entries.length > schema.max) bad(`条目过多（最多 ${schema.max}）`);
      for (const [key, v] of entries.slice(0, schema.max)) {
        if (key.length > 80 || (schema.key && !schema.key.test(key))) {
          bad(`键 ${key.slice(0, 20)} 格式不正确`);
          continue;
        }
        checkShape(schema.value, v, `${path}.${key}`, errors);
      }
      break;
    }
  }
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** 深度不超过 40 层；找到第一个危险的键就返回它的路径 */
export function findForbiddenKey(value: unknown, path = '', depth = 0): string | null {
  if (depth > 40) return path || '根节点';
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = findForbiddenKey(value[i], `${path}[${i}]`, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (!isObj(value)) return null;
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) return path ? `${path}.${key}` : key;
    const hit = findForbiddenKey(value[key], path ? `${path}.${key}` : key, depth + 1);
    if (hit) return hit;
  }
  return null;
}

export interface PhotoRef {
  sha256: string;
  bytes: number;
}

/** 照片记录里引用的图片（云存档格式）；没有图片时返回空数组 */
export function photoRefsOf(profile: Record<string, unknown>): PhotoRef[] {
  const album = profile.album;
  if (!Array.isArray(album)) return [];
  const refs: PhotoRef[] = [];
  for (const photo of album) {
    if (!isObj(photo) || !isObj(photo.pngRef)) continue;
    refs.push({ sha256: String(photo.pngRef.sha256), bytes: Number(photo.pngRef.bytes) });
  }
  return refs;
}

/** 一个角色内部的归属和内容检查（各集合的 characterId 必须一致、房间 id 必须属于该角色、照片快照不能有脚本） */
export function validateProfileBundle(p: Record<string, unknown>): string[] {
  const errors: string[] = [];
  const profile = p.profile;
  if (!isObj(profile)) return ['角色缺少 profile'];
  const id = String(profile.characterId ?? '');
  for (const key of ['progress', 'inventory', 'pet', 'npcs', 'learning', 'settings', 'garden'] as const) {
    const rec = p[key];
    if (isObj(rec) && rec.characterId !== id) errors.push(`角色 ${id}：各集合的 characterId 不一致`);
  }
  const rooms = Array.isArray(p.rooms) ? p.rooms : [];
  for (const room of rooms) {
    if (!isObj(room) || room.characterId !== id || (room.roomId !== `${id}:home` && room.roomId !== `${id}:bakery`)) {
      errors.push(`角色 ${id}：房间记录 ${String(isObj(room) ? room.roomId : '').slice(0, 30)} 不属于该角色`);
    }
  }
  for (const q of Array.isArray(p.quests) ? p.quests : []) if (isObj(q) && q.characterId !== id) errors.push(`角色 ${id}：任务记录归属不一致`);
  const album = Array.isArray(p.album) ? p.album : [];
  for (const a of album) {
    if (!isObj(a)) continue;
    if (a.characterId !== id) errors.push(`角色 ${id}：照片记录归属不一致`);
    if (typeof a.svg === 'string' && !isSafeSvg(a.svg)) errors.push(`角色 ${id}：照片 ${String(a.photoId).slice(0, 12)} 的快照含有不允许的内容`);
    if (a.pngDataUrl !== undefined && a.pngRef !== undefined) errors.push(`角色 ${id}：照片 ${String(a.photoId).slice(0, 12)} 同时带了内嵌图片和图片引用`);
  }
  if (typeof profile.nickname === 'string' && /[<>]/.test(profile.nickname)) errors.push(`角色 ${id}：昵称里有不允许的内容`);
  return errors;
}

export type SaveValidation =
  | { ok: true; profiles: Record<string, unknown>[] }
  | { ok: false; errors: string[]; tooNew: boolean };

/**
 * 校验整个存档包：格式、版本、逐字段结构、角色内部归属、角色 id 不重复。
 * tooNew = 存档来自更新的版本（不能悄悄截断，要让用户先更新）。
 */
export function validateSaveBundle(raw: unknown): SaveValidation {
  if (!isObj(raw)) return { ok: false, errors: ['存档内容不是对象'], tooNew: false };
  const forbidden = findForbiddenKey(raw);
  if (forbidden) return { ok: false, errors: [`存档里有不允许的键 ${forbidden}`], tooNew: false };
  const errors: string[] = [];
  checkShape(BUNDLE, raw, '', errors);
  if (raw.format !== SAVE_FORMAT) errors.push('不是《梦幻小镇》的存档文件');
  if (typeof raw.formatVersion === 'number' && raw.formatVersion > SAVE_FORMAT_VERSION) {
    return { ok: false, errors: [`存档来自更新的版本（v${raw.formatVersion}），当前只支持到 v${SAVE_FORMAT_VERSION}，请先更新游戏`], tooNew: true };
  }
  if (isObj(raw.app) && typeof raw.app.schemaVersion === 'number' && raw.app.schemaVersion > SAVE_SCHEMA_VERSION) {
    return { ok: false, errors: [`存档结构版本（${raw.app.schemaVersion}）比当前支持的（${SAVE_SCHEMA_VERSION}）新，请先更新游戏`], tooNew: true };
  }
  if (errors.length) return { ok: false, errors: [...new Set(errors)].slice(0, 30), tooNew: false };

  const profiles: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const p of raw.profiles as unknown[]) {
    const res = validateProfileBundle(p as Record<string, unknown>);
    errors.push(...res);
    if (!res.length) {
      const id = String((p as { profile: { characterId: string } }).profile.characterId);
      if (seen.has(id)) errors.push(`角色 ${id} 在同一个存档包里出现了两次`);
      else {
        seen.add(id);
        profiles.push(p as Record<string, unknown>);
      }
    }
  }
  if (!profiles.length && !errors.length) errors.push('存档里没有角色');
  if (errors.length) return { ok: false, errors: [...new Set(errors)].slice(0, 30), tooNew: false };
  return { ok: true, profiles };
}

// ───────────────────── SVG 快照 ─────────────────────
const FORBIDDEN_ELEMENTS = /<\s*(script|foreignObject|iframe|object|embed|meta|link|base|audio|video|use|animation)\b/i;
const FORBIDDEN_URL = /(?:javascript|vbscript|data)\s*:/i;
const FORBIDDEN_REF = /\b(?:xlink:)?href\s*=\s*["']\s*(?!#)[^"']*["']/i;
const EVENT_ATTR = /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;

/** 没有脚本、没有外链、没有事件属性，只保留静态图形的 SVG 才允许进入页面 */
export function isSafeSvg(text: string): boolean {
  if (typeof text !== 'string' || !text.length) return false;
  if (FORBIDDEN_ELEMENTS.test(text) || FORBIDDEN_URL.test(text) || FORBIDDEN_REF.test(text)) return false;
  const withoutEvents = text.replace(EVENT_ATTR, '');
  return withoutEvents === text;
}
