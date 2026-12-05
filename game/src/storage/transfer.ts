/**
 * 存档导出 / 导入。
 * 导入内容一律当作不可信数据：先做大小限制和逐字段校验（类型、长度、ID 格式），
 * 再做引用整理，最后才写库；写库前先备份会被覆盖的原档。
 * 昵称等文本只用 textContent 显示，导入的数据不会被当作代码执行。
 *
 * 存档的线上格式和逐字段校验在 shared/save-schema.ts：手动导入和云存档（上传、下载）共用同一份，
 * 所以同一个文件在游戏里和在服务端得到的结论一样。
 */
import type { Content } from '../core/content';
import type { AlbumRecord, SaveData } from '../core/types';
import { SCHEMA_VERSION } from '../core/types';
import { fillSaveDefaults } from '../core/default';
import { pruneQuests } from '../core/quests';
import { makeId } from '../core/rng';
import { LEGACY_LABEL, convertLegacy, parseLegacy } from './legacy';
import type { Repository } from './repository';
import {
  MAX_SAVE_BYTES,
  SAVE_FORMAT,
  SAVE_FORMAT_VERSION,
  arr,
  bool,
  checkShape,
  dict,
  int,
  isObj,
  obj,
  str,
  validateProfileBundle,
  validateSaveBundle,
  type PhotoRef,
} from '../../../shared/save-schema';

export const EXPORT_FORMAT = SAVE_FORMAT;
// v2（P1）：每个角色多了 garden（魔法花园）。v1 的文件仍然可以导入，没有 garden 就从空花园开始
export const EXPORT_VERSION = SAVE_FORMAT_VERSION;
export const MAX_IMPORT_BYTES = MAX_SAVE_BYTES;
export const MAX_BACKUPS = 3;
const BACKUP_PREFIX = 'backup:';
let lastBackupAt = 0;

/** 导出 / 上传时的照片：图片要么内嵌（pngDataUrl，手动导出的旧格式），要么按 sha256 引用云端已有的图片（pngRef） */
export type ExportPhoto = Omit<AlbumRecord, 'png'> & { pngDataUrl?: string; pngRef?: PhotoRef };
export type ExportProfile = Omit<SaveData, 'album'> & { album: ExportPhoto[] };
export interface ExportBundle {
  format: typeof EXPORT_FORMAT;
  formatVersion: number;
  exportedAt: string;
  app: { schemaVersion: number; contentVersion: string };
  profiles: ExportProfile[];
}

// 旧原型《星光公主梦幻屋》的存档：只有它还用自己的宽松格式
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

/**
 * 把一个已经通过校验的角色包转成游戏里的存档对象。
 * 内嵌的图片（pngDataUrl）还原成 Blob；按 sha256 引用的图片（pngRef）先不带 Blob，由同步模块按需取回。
 */
export function profileFromBundle(p: Record<string, unknown>, content: Content): SaveData {
  const errors = validateProfileBundle(p);
  if (errors.length) throw new Error(errors[0]);
  const b = p as unknown as ExportProfile;
  const album: AlbumRecord[] = b.album.map((photo) => {
    const { pngDataUrl, pngRef: _ref, ...rest } = photo;
    const png = pngDataUrl ? dataUrlToBlob(pngDataUrl) : undefined;
    return png ? { ...rest, png } : { ...rest };
  });
  const result = fillSaveDefaults({ ...b, album } as SaveData, content);
  pruneQuests(result, content);
  return result;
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
    const { save: converted, unknownItemIds } = convertLegacy(legacy, content, makeId('c'), Date.now());
    const label = `${LEGACY_LABEL}：${legacy.coins} 星星币、${legacy.stars} 星星${unknownItemIds.length ? `，${unknownItemIds.length} 个无法识别的旧物品已记入兼容记录` : ''}`;
    return { ok: true, kind: 'legacy', saves: [converted], label };
  }

  const result = validateSaveBundle(raw);
  if (!result.ok) return { ok: false, errors: result.errors };
  const saves = result.profiles.map((p) => profileFromBundle(p, content));
  const fresh = saves.filter((s) => !options.existingIds.includes(s.profile.characterId)).length;
  if (options.existingIds.length + fresh > options.maxProfiles) {
    return { ok: false, errors: [`角色存档最多 ${options.maxProfiles} 个：新增后会超出，请先在家长中心删除不用的角色`] };
  }
  const bundle = raw as unknown as ExportBundle;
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
    const previousKeys = await repo.listMetaKeys(BACKUP_PREFIX);
    const previousAt = Math.max(0, ...previousKeys.map((key) => Number(key.slice(BACKUP_PREFIX.length)) || 0));
    // Keep the numeric key format and reserve a distinct key even when several backups share a millisecond.
    lastBackupAt = Math.max(Date.now(), previousAt + 1, lastBackupAt + 1);
    backupKey = `${BACKUP_PREFIX}${lastBackupAt}`;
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
  const result = validateSaveBundle(bundle);
  if (!result.ok) throw new Error('备份内容已损坏，无法恢复');
  const saves = result.profiles.map((p) => profileFromBundle(p, content));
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
