/**
 * 存档导出 / 导入。
 * 导入内容一律当作不可信数据：先做大小限制和逐字段校验（类型、长度、ID 格式），
 * 再做引用整理，最后才写库；写库前先备份会被覆盖的原档。
 * 昵称等文本只用 textContent 显示，导入的数据不会被当作代码执行。
 */
import type { Content } from '../core/content';
import type { SaveData } from '../core/types';
import { FLOWER_IDS, SCHEMA_VERSION, SLOTS } from '../core/types';
import type { AlbumRecord } from '../core/types';
import { fillSaveDefaults } from '../core/default';
import { pruneQuests } from '../core/quests';
import { makeId } from '../core/rng';
import { isSafeSvg } from '../core/sanitize';
import { LEGACY_LABEL, convertLegacy, parseLegacy } from './legacy';
import type { Repository } from './repository';

export const EXPORT_FORMAT = 'dreamtown-save';
// v2（P1）：每个角色多了 garden（魔法花园）。v1 的文件仍然可以导入，没有 garden 就从空花园开始
export const EXPORT_VERSION = 2;
export const MAX_IMPORT_BYTES = 24 * 1024 * 1024;
export const MAX_BACKUPS = 3;
const BACKUP_PREFIX = 'backup:';

export type ExportPhoto = Omit<AlbumRecord, 'png'> & { pngDataUrl?: string };
export type ExportProfile = Omit<SaveData, 'album'> & { album: ExportPhoto[] };
export interface ExportBundle {
  format: typeof EXPORT_FORMAT;
  formatVersion: number;
  exportedAt: string;
  app: { schemaVersion: number; contentVersion: string };
  profiles: ExportProfile[];
}

// ───────────────────── 小型结构校验 ─────────────────────
type S =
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

const str = (max: number, match?: RegExp): S => ({ k: 'str', max, match });
const int = (min: number, max: number): S => ({ k: 'num', min, max, integer: true });
const num = (min: number, max: number): S => ({ k: 'num', min, max });
const bool: S = { k: 'bool' };
const en = (...values: string[]): S => ({ k: 'enum', values });
const nullable = (of: S): S => ({ k: 'nullable', of });
const arr = (item: S, max: number): S => ({ k: 'arr', item, max });
const obj = (fields: Record<string, S>, opt?: readonly string[]): S => ({ k: 'obj', fields, opt });
const dict = (value: S, max: number, key?: RegExp): S => ({ k: 'dict', value, max, key });

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ID = str(64, ID_RE);
const TS = int(0, 4102444800000); // 到 2100 年
const OUTFIT = obj(Object.fromEntries(SLOTS.map((s) => [s, str(40)])));
const APPEARANCE = obj({ skin: str(16), eyes: str(16) });
const LOOK = obj({ appearance: APPEARANCE, outfit: OUTFIT });
const NAME = str(24);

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
  ambience: obj({ time: en('day', 'night'), weather: en('sunny', 'rainy') }),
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
  kind: en('cat', 'rabbit', 'dog'),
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
    pngDataUrl: str(5_600_000, /^data:image\/png;base64,[A-Za-z0-9+/=]+$/),
  },
  ['pngDataUrl'],
);
const LEARNING = obj({
  characterId: ID,
  skills: dict(obj({ independent: int(0, 1_000_000), hinted: int(0, 1_000_000), skipped: int(0, 1_000_000) }), 500, ID_RE),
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
  plots: arr(obj({ id: int(0, 3), flower: nullable(en(...FLOWER_IDS)), stage: int(0, 3) }), 4),
  flowers: dict(int(0, 999), FLOWER_IDS.length, new RegExp(`^(?:${FLOWER_IDS.join('|')})$`)),
  bouquets: int(0, 1_000_000_000),
});
const PROFILE_BUNDLE = obj(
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
const BUNDLE = obj(
  {
    format: en(EXPORT_FORMAT),
    formatVersion: int(1, 99),
    exportedAt: str(40),
    app: obj({ schemaVersion: int(1, 99), contentVersion: str(32) }),
    profiles: arr(PROFILE_BUNDLE, 5),
  },
  ['app'],
);
const LEGACY = obj(
  {
    coins: int(0, 10_000_000),
    stars: int(0, 10_000_000),
    grade: int(1, 2),
    soundEnabled: bool,
    unlockedItems: arr(str(40), 300),
    outfit: dict(str(40), 24),
    stats: obj(
      {
        englishSolved: int(0, 1_000_000),
        englishAttempts: int(0, 1_000_000),
        mathSolved: int(0, 1_000_000),
        mathAttempts: int(0, 1_000_000),
        mathTopics: obj({ add: int(0, 1_000_000), sub: int(0, 1_000_000), mul: int(0, 1_000_000) }, ['add', 'sub', 'mul']),
        practicedWords: dict(obj({ en: str(64), zh: str(64), count: int(0, 1_000_000) }, ['en', 'zh', 'count']), 500),
      },
      ['englishSolved', 'englishAttempts', 'mathSolved', 'mathAttempts', 'mathTopics', 'practicedWords'],
    ),
  },
  ['stars', 'grade', 'soundEnabled', 'unlockedItems', 'stats'],
);

function isObj(v: unknown): v is Record<string, unknown> {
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
        if (!(key in value)) {
          if (!opt.includes(key)) bad(`缺少 ${key}`);
          continue;
        }
        checkShape(field, value[key], path ? `${path}.${key}` : key, errors);
      }
      for (const key of Object.keys(value)) if (!(key in schema.fields)) bad(`含未知字段 ${key}`);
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

// ───────────────────── 导出 ─────────────────────
export function blobToDataUrl(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error ?? new Error('read failed'));
      reader.readAsDataURL(blob);
    });
  }
  return blob.arrayBuffer().then((buf) => {
    let binary = '';
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return `data:image/png;base64,${btoa(binary)}`;
  });
}

export function dataUrlToBlob(dataUrl: string): Blob | undefined {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return undefined;
  const binary = atob(match[1]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: 'image/png' });
}

export async function buildExport(saves: SaveData[], content: Content, includePhotos: boolean): Promise<ExportBundle> {
  const profiles: ExportProfile[] = [];
  for (const save of saves) {
    const { album, ...rest } = save;
    const exported: ExportPhoto[] = [];
    for (const photo of album) {
      const { png, ...snapshot } = photo;
      exported.push(includePhotos && png ? { ...snapshot, pngDataUrl: await blobToDataUrl(png) } : snapshot);
    }
    profiles.push({ ...rest, album: exported } as ExportProfile);
  }
  return {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    app: { schemaVersion: SCHEMA_VERSION, contentVersion: content.raw.items.version },
    profiles,
  };
}

export function exportToJson(bundle: ExportBundle): string {
  return JSON.stringify(bundle);
}

// ───────────────────── 导入 ─────────────────────
export type ImportPreview =
  | { ok: true; kind: 'bundle' | 'legacy'; saves: SaveData[]; label: string; exportedAt?: string }
  | { ok: false; errors: string[] };

function profileFromBundle(p: Record<string, unknown>, content: Content): { save: SaveData; errors: string[] } {
  const errors: string[] = [];
  const b = p as unknown as ExportProfile;
  const id = b.profile.characterId;
  for (const rec of [b.progress, b.inventory, b.pet, b.npcs, b.learning, b.settings, b.garden]) {
    if (rec && rec.characterId !== id) errors.push(`角色 ${id}：各集合的 characterId 不一致`);
  }
  for (const room of b.rooms) {
    if (room.characterId !== id || room.roomId !== `${id}:home` && room.roomId !== `${id}:bakery`) {
      errors.push(`角色 ${id}：房间记录 ${room.roomId.slice(0, 30)} 不属于该角色`);
    }
  }
  for (const q of b.quests) if (q.characterId !== id) errors.push(`角色 ${id}：任务记录归属不一致`);
  for (const a of b.album) if (a.characterId !== id) errors.push(`角色 ${id}：照片记录归属不一致`);
  if (/[<>]/.test(b.profile.nickname)) errors.push(`角色 ${id}：昵称里有不允许的内容`);
  for (const photo of b.album) {
    if (!isSafeSvg(photo.svg)) errors.push(`角色 ${id}：照片 ${photo.photoId.slice(0, 12)} 的快照含有不允许的内容`);
  }
  if (errors.length) return { save: null as unknown as SaveData, errors };
  const album: AlbumRecord[] = b.album.map(({ pngDataUrl, ...rest }) => {
    const png = pngDataUrl ? dataUrlToBlob(pngDataUrl) : undefined;
    return png ? { ...rest, png } : { ...rest };
  });
  const save = fillSaveDefaults({ ...b, album } as SaveData, content);
  pruneQuests(save, content);
  return { save, errors };
}

/** 解析并校验导入文件；不通过时给出原因，且不会写入任何内容 */
export async function inspectImport(
  text: string,
  content: Content,
  options: { existingIds: readonly string[]; maxProfiles: number },
): Promise<ImportPreview> {
  if (typeof text !== 'string') return { ok: false, errors: ['文件不是文本'] };
  if (text.length > MAX_IMPORT_BYTES) return { ok: false, errors: ['文件太大（超过 24MB）'] };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['文件不是有效的 JSON'] };
  }
  if (!isObj(raw)) return { ok: false, errors: ['文件内容不是存档对象'] };

  // 旧原型存档
  const legacy = parseLegacy(raw);
  if (legacy) {
    const legacyErrors: string[] = [];
    checkShape(LEGACY, raw, '', legacyErrors);
    if (legacyErrors.length) return { ok: false, errors: [...new Set(legacyErrors)].slice(0, 30) };
    const { save, unknownItemIds } = convertLegacy(legacy, content, makeId('c'), Date.now());
    const label = `${LEGACY_LABEL}：${legacy.coins} 星星币、${legacy.stars} 星星${unknownItemIds.length ? `，${unknownItemIds.length} 个无法识别的旧物品已记入兼容记录` : ''}`;
    return { ok: true, kind: 'legacy', saves: [save], label };
  }

  const errors: string[] = [];
  checkShape(BUNDLE, raw, '', errors);
  if (raw.format !== EXPORT_FORMAT) errors.push('不是《梦幻小镇》的存档文件');
  else if (typeof raw.formatVersion === 'number' && raw.formatVersion > EXPORT_VERSION) {
    return { ok: false, errors: [`存档来自更新的版本（v${raw.formatVersion}），当前游戏只支持到 v${EXPORT_VERSION}，请先更新游戏`] };
  }
  if (errors.length) return { ok: false, errors: [...new Set(errors)].slice(0, 30) };

  const bundle = raw as unknown as ExportBundle;
  const saves: SaveData[] = [];
  const seen = new Set<string>();
  for (const p of bundle.profiles) {
    const res = profileFromBundle(p as unknown as Record<string, unknown>, content);
    errors.push(...res.errors);
    if (!res.errors.length && !seen.has(res.save.profile.characterId)) {
      seen.add(res.save.profile.characterId);
      saves.push(res.save);
    }
  }
  if (saves.length === 0) return { ok: false, errors: errors.length ? [...new Set(errors)] : ['存档里没有角色'] };
  const fresh = saves.filter((s) => !options.existingIds.includes(s.profile.characterId)).length;
  if (options.existingIds.length + fresh > options.maxProfiles) {
    errors.push(`角色存档最多 ${options.maxProfiles} 个：新增后会超出，请先在家长中心删除不用的角色`);
  }
  if (errors.length) return { ok: false, errors: [...new Set(errors)].slice(0, 30) };
  return { ok: true, kind: 'bundle', saves, label: `${saves.length} 个角色`, exportedAt: bundle.exportedAt };
}

function reassignCharacterId(save: SaveData, newId: string): void {
  save.profile.characterId = newId;
  save.progress.characterId = newId;
  save.inventory.characterId = newId;
  save.pet.characterId = newId;
  save.npcs.characterId = newId;
  save.learning.characterId = newId;
  save.settings.characterId = newId;
  if (save.garden) save.garden.characterId = newId;
  for (const room of save.rooms) {
    const suffix = room.roomId.endsWith(':bakery') ? 'bakery' : 'home';
    room.characterId = newId;
    room.roomId = `${newId}:${suffix}`;
  }
  for (const q of save.quests) q.characterId = newId;
  for (const a of save.album) a.characterId = newId;
}

export interface ImportOutcome {
  saved: { characterId: string; nickname: string; replaced: boolean }[];
  backupKey: string | null;
}

/**
 * 写入导入的存档。add 模式遇到同 ID 角色时分配新 ID（变成新角色）；
 * replace 模式覆盖同 ID 角色。被覆盖的原档先整体备份到 meta。
 */
export async function applyImport(
  repo: Repository,
  preview: Extract<ImportPreview, { ok: true }>,
  mode: 'add' | 'replace',
  content: Content,
): Promise<ImportOutcome> {
  const toWrite: SaveData[] = [];
  const overwritten: SaveData[] = [];
  const saved: ImportOutcome['saved'] = [];
  for (const save of preview.saves) {
    const existing = await repo.load(save.profile.characterId);
    if (existing) {
      if (mode === 'add') {
        // 同 ID 的角色原样保留，导入的这份换成新 ID 变成新角色
        reassignCharacterId(save, makeId('c'));
        saved.push({ characterId: save.profile.characterId, nickname: save.profile.nickname, replaced: false });
        toWrite.push(save);
        continue;
      }
      overwritten.push(existing);
    }
    toWrite.push(save);
    saved.push({ characterId: save.profile.characterId, nickname: save.profile.nickname, replaced: !!existing });
  }
  await repo.writeMany(toWrite, { replace: mode === 'replace' });
  let backupKey: string | null = null;
  if (overwritten.length) {
    backupKey = `${BACKUP_PREFIX}${Date.now()}`;
    await repo.setMeta(backupKey, await buildExport(overwritten, content, true));
    const keys = (await repo.listMetaKeys(BACKUP_PREFIX)).sort();
    for (const key of keys.slice(0, Math.max(0, keys.length - MAX_BACKUPS))) await repo.setMeta(key, null);
  }
  return { saved, backupKey };
}

export interface BackupInfo {
  key: string;
  at: number;
  profiles: string[];
}

export async function listBackups(repo: Repository): Promise<BackupInfo[]> {
  const keys = (await repo.listMetaKeys(BACKUP_PREFIX)).sort().reverse();
  const out: BackupInfo[] = [];
  for (const key of keys) {
    const bundle = await repo.getMeta<ExportBundle>(key);
    if (!bundle?.profiles) continue;
    out.push({ key, at: Number(key.slice(BACKUP_PREFIX.length)) || 0, profiles: bundle.profiles.map((p) => p.profile?.nickname ?? '?') });
  }
  return out;
}

/** 把备份里的角色写回去（覆盖同 ID 角色） */
export async function restoreBackup(repo: Repository, key: string, content: Content): Promise<number> {
  const bundle = await repo.getMeta<ExportBundle>(key);
  if (!bundle?.profiles?.length) throw new Error('备份不存在或已损坏');
  const errors: string[] = [];
  checkShape(BUNDLE, bundle, '', errors);
  if (errors.length) throw new Error('备份内容已损坏，无法恢复');
  const saves: SaveData[] = [];
  for (const p of bundle.profiles) {
    const res = profileFromBundle(p as unknown as Record<string, unknown>, content);
    if (!res.errors.length) saves.push(res.save);
  }
  await repo.writeMany(saves, { replace: true });
  return saves.length;
}

export function validateNickname(nickname: string): string | null {
  if (typeof nickname !== 'string') return '昵称需要是文字';
  const cleaned = nickname.replace(/[\u0000-\u001f\u007f<>]/g, '').trim();
  if (!cleaned) return '昵称不能为空';
  if (cleaned.length > 12) return '昵称最多 12 个字';
  return null;
}
