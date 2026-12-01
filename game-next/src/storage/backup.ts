/**
 * 本地备份与恢复（docs/9 §12.3）。
 * - 导出：一个 JSON 文件，包含本机全部角色的全部记录和版本信息。不含任何账号凭据，不上传。
 * - 导入：先解析、限制大小、逐个角色校验并整理，给家长预览；确认后在同一个事务里写入。
 *   已存在的角色默认跳过，家长明确选择「覆盖」才覆盖。任何一个角色不合法，整个文件都不导入。
 * - 这是用户自己选择的历史回滚，不是防作弊：不宣称能防止主动改档。
 */
import type { ContentCatalog } from '../domain/content/catalog';
import { fail, ok, type Result } from '../domain/errors';
import { normalizeCharacterState } from '../domain/model/defaults';
import type { CharacterState } from '../domain/model/state';
import { saveCharacter, SCHEMA_VERSION, stateRecords } from './character';
import { MemoryRepository } from './memory';
import type { Repository, StoreShapes } from './repository';

export const BACKUP_FORMAT = 'xw-dreamtown-backup';
export const BACKUP_VERSION = 1;
/** 备份文件的大小上限 */
export const BACKUP_MAX_BYTES = 8 * 1024 * 1024;
const MAX_STRING_LENGTH = 100_000;
const MAX_DEPTH = 14;
const MAX_NODES = 400_000;

const PER_CHARACTER_STORES = ['profiles', 'inventory', 'progress', 'learning', 'rooms', 'pets', 'quests', 'challenges', 'settings'] as const;

export type CharacterRecords = Partial<Record<(typeof PER_CHARACTER_STORES)[number], unknown>>;

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  app: { schemaVersion: number };
  characters: CharacterRecords[];
}

/** 导出本机全部角色 */
export async function exportBackup(repository: Repository): Promise<BackupFile> {
  return repository.read(async (tx) => {
    const profiles = await tx.getAll('profiles');
    const characters: CharacterRecords[] = [];
    for (const profile of profiles) {
      const record: CharacterRecords = { profiles: profile };
      for (const store of PER_CHARACTER_STORES) {
        if (store === 'profiles') continue;
        record[store] = await tx.get(store, profile.id);
      }
      characters.push(record);
    }
    return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), app: { schemaVersion: SCHEMA_VERSION }, characters };
  });
}

export function serializeBackup(backup: BackupFile): string {
  return JSON.stringify(backup);
}

/** 解析出来的、已经整理成合法状态的角色 */
export interface ParsedBackup {
  exportedAt: string;
  states: CharacterState[];
}

function scan(value: unknown, depth: number, budget: { nodes: number }): string | null {
  if (depth > MAX_DEPTH) return '文件嵌套得太深';
  if (++budget.nodes > MAX_NODES) return '文件内容太多';
  if (typeof value === 'string') return value.length > MAX_STRING_LENGTH ? '文件里有太长的文字' : null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const problem = scan(item, depth + 1, budget);
      if (problem) return problem;
    }
    return null;
  }
  if (typeof value === 'object' && value !== null) {
    for (const item of Object.values(value)) {
      const problem = scan(item, depth + 1, budget);
      if (problem) return problem;
    }
  }
  return null;
}

/** 解析并校验一个备份文件的内容。任何一个角色不合法都整体拒绝，原存档不动 */
export function parseBackup(text: string, catalog: ContentCatalog): Result<ParsedBackup> {
  if (typeof text !== 'string') return fail('INVALID_INPUT', '这不是一个备份文件');
  if (new TextEncoder().encode(text).length > BACKUP_MAX_BYTES) return fail('LIMIT_EXCEEDED', '备份文件太大了');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return fail('INVALID_INPUT', '备份文件不是有效的 JSON');
  }
  const problem = scan(data, 0, { nodes: 0 });
  if (problem) return fail('LIMIT_EXCEEDED', problem);
  if (typeof data !== 'object' || data === null) return fail('INVALID_INPUT', '备份文件的结构不对');
  const file = data as Partial<BackupFile>;
  if (file.format !== BACKUP_FORMAT) return fail('INVALID_INPUT', '这不是《苏小莓的梦幻小镇》的备份文件');
  if (file.version !== BACKUP_VERSION) return fail('INVALID_INPUT', `备份文件的版本（${String(file.version)}）这个版本的游戏读不了`);
  if (!Array.isArray(file.characters) || file.characters.length === 0) return fail('INVALID_INPUT', '备份文件里没有角色');
  if (file.characters.length > 100) return fail('LIMIT_EXCEEDED', '备份文件里的角色太多了');
  const states: CharacterState[] = [];
  const seen = new Set<string>();
  for (const entry of file.characters) {
    // 备份里每个角色的记录以表名为键（profiles、inventory、rooms、pets……）
    const record = (entry ?? {}) as Record<(typeof PER_CHARACTER_STORES)[number], unknown>;
    // 角色必须有像样的 ID；昵称和物品在整理时已经换成了合法值
    const profile = record.profiles as StoreShapes['profiles'] | undefined;
    if (typeof profile?.id !== 'string' || !/^[\w-]{1,64}$/.test(profile.id)) {
      return fail('INVALID_INPUT', '备份文件里有一个角色的编号不合法');
    }
    // 和读档一样，先把各张表的记录换成角色状态的形状再整理。
    // 直接把这份记录交给整理函数的话，它找不到 profile、room、pet，导入出来的角色会丢掉编号、昵称、外观和房间
    const state = normalizeCharacterState(
      stateRecords(
        profile,
        record.inventory as StoreShapes['inventory'] | undefined,
        record.progress as StoreShapes['progress'] | undefined,
        record.learning as StoreShapes['learning'] | undefined,
        record.rooms as StoreShapes['rooms'] | undefined,
        record.pets as StoreShapes['pets'] | undefined,
        record.quests as StoreShapes['quests'] | undefined,
        record.challenges as StoreShapes['challenges'] | undefined,
        record.settings as StoreShapes['settings'] | undefined,
      ),
      catalog,
    );
    if (state.profile.id !== profile.id) return fail('INVALID_INPUT', '备份文件里有一个角色的编号不合法');
    if (seen.has(state.profile.id)) return fail('INVALID_INPUT', `备份文件里角色「${state.profile.nickname}」出现了两次`);
    seen.add(state.profile.id);
    states.push(state);
  }
  return ok({ exportedAt: typeof file.exportedAt === 'string' ? file.exportedAt : '', states });
}

export interface ImportOutcome {
  /** 写进去的角色 */
  imported: CharacterState[];
  /** 因为已经存在而跳过的角色 */
  skipped: CharacterState[];
}

/** 写入备份。一个事务：中途出错就全部回滚 */
export async function importBackup(repository: Repository, parsed: ParsedBackup, options: { overwrite: boolean }): Promise<Result<ImportOutcome>> {
  try {
    const outcome = await repository.write(async (tx) => {
      const imported: CharacterState[] = [];
      const skipped: CharacterState[] = [];
      for (const state of parsed.states) {
        const existing = await tx.get('profiles', state.profile.id);
        if (existing && !options.overwrite) {
          skipped.push(state);
          continue;
        }
        await saveCharacter(tx, null, state);
        imported.push(state);
      }
      return { imported, skipped };
    });
    return ok(outcome);
  } catch (error) {
    return fail('STORAGE', `导入没有成功，原来的存档没有改动：${error instanceof Error ? error.message : String(error)}`);
  }
}

/** 把一份导出的备份原样放进一个新的内存存储（测试和预览用） */
export async function restoreIntoMemory(backup: BackupFile, catalog: ContentCatalog): Promise<Result<ImportOutcome>> {
  const parsed = parseBackup(serializeBackup(backup), catalog);
  if (!parsed.ok) return parsed;
  return importBackup(new MemoryRepository(), parsed.value, { overwrite: true });
}
