/**
 * 存档仓库。
 * - IdbRepository：IndexedDB，正式存储。每个动作在一个读写事务里完成「读取 → 应用规则 → 写回」，
 *   规则抛错或写入失败（如空间不足）时整体回滚，不会出现只扣钱没发货的半截状态。
 * - MemoryRepository：浏览器存储不可用时的「临时试玩」降级，接口完全一致，关闭页面即丢失。
 */
import type { Content } from '../core/content';
import type {
  AlbumRecord,
  Appearance,
  GardenRecord,
  InventoryRecord,
  LearningRecord,
  NpcRecord,
  Outfit,
  PetRecord,
  ProgressRecord,
  ProfileRecord,
  QuestRecord,
  RoomRecord,
  SaveData,
  SettingsRecord,
} from '../core/types';
import { fillSaveDefaults } from '../core/default';
import { clone } from '../core/rng';
import { RuleError } from '../core/types';
import { MULTI_STORES, SINGLETON_STORES, STORES, StorageError, done, openDatabase, req } from './db';

export interface ProfileSummary {
  characterId: string;
  nickname: string;
  appearance: Appearance;
  outfit: Outfit;
  createdAt: number;
  updatedAt: number;
  lastScene: string;
  coins: number;
}

export interface TransactResult<T> {
  result: T;
  save: SaveData;
}

export type PersistResult = 'granted' | 'default' | 'unsupported';
export interface StorageInfo {
  usage: number;
  quota: number;
  persistent: boolean;
}

/** 另一个页签写过这个角色，当前页签基于旧快照的操作被拒绝，需要重新读取 */
export class RevisionConflictError extends Error {
  constructor(public readonly actualRevision: number) {
    super('RevisionConflict');
    this.name = 'RevisionConflictError';
  }
}

export interface Repository {
  readonly kind: 'idb' | 'memory';
  listProfiles(): Promise<ProfileSummary[]>;
  load(characterId: string): Promise<SaveData | null>;
  create(save: SaveData): Promise<SaveData>;
  transact<T>(characterId: string, expectedRevision: number, fn: (save: SaveData) => T): Promise<TransactResult<T>>;
  deleteProfile(characterId: string): Promise<void>;
  /** replace = true：同 ID 覆盖；false：遇到同 ID 报错 */
  writeMany(saves: SaveData[], options: { replace: boolean }): Promise<void>;
  getMeta<T>(key: string): Promise<T | undefined>;
  setMeta<T>(key: string, value: T | null): Promise<void>;
  listMetaKeys(prefix: string): Promise<string[]>;
  storageInfo(): Promise<StorageInfo | null>;
  requestPersistence(): Promise<PersistResult>;
  close(): Promise<void>;
}

interface Records {
  profile: ProfileRecord;
  progress?: ProgressRecord;
  inventory?: InventoryRecord;
  pet?: PetRecord;
  npcs?: NpcRecord;
  learning?: LearningRecord;
  settings?: SettingsRecord;
  /** v1 的数据库里没有这条记录（魔法花园是 P1 才加的），缺了由 fillSaveDefaults 补 */
  garden?: GardenRecord;
  rooms: RoomRecord[];
  quests: QuestRecord[];
  album: AlbumRecord[];
}

const emptyRecord = (characterId: string) => ({ characterId });

/** 把各集合的记录拼成完整存档（缺的字段由 fillSaveDefaults 补默认值） */
function recordsToSave(r: Records, content: Content): SaveData {
  const id = r.profile.characterId;
  return fillSaveDefaults(
    {
      profile: r.profile,
      progress: r.progress ?? (emptyRecord(id) as ProgressRecord),
      inventory: r.inventory ?? (emptyRecord(id) as InventoryRecord),
      rooms: r.rooms,
      pet: r.pet ?? (emptyRecord(id) as PetRecord),
      npcs: r.npcs ?? (emptyRecord(id) as NpcRecord),
      quests: r.quests,
      album: r.album,
      learning: r.learning ?? (emptyRecord(id) as LearningRecord),
      settings: r.settings ?? (emptyRecord(id) as SettingsRecord),
      garden: r.garden ?? (emptyRecord(id) as GardenRecord),
    },
    content,
  );
}

function toStorageError(e: unknown): Error {
  // 业务规则错误（RuleError）与版本冲突原样抛出，只有存储本身的故障才包装
  if (e instanceof StorageError || e instanceof RevisionConflictError || e instanceof RuleError) return e;
  if (e instanceof Error) {
    if (typeof (e as { code?: unknown }).code === 'number') {
      const quota = e.name === 'QuotaExceededError';
      return new StorageError(
        quota ? 'QUOTA' : 'IO_FAILED',
        quota ? '设备上的存储空间不够了，请让爸爸妈妈清理一下空间' : '本地存储读写出错了，请重试',
      );
    }
    return e;
  }
  return new StorageError('UNKNOWN', String(e));
}

/** 事务被主动中止时，里面还没完成的请求会以 AbortError 失败；这些失败是预期内的，不算未处理异常 */
function safe<T>(request: IDBRequest<T>): Promise<T> {
  const p = req(request);
  p.catch(() => undefined);
  return p;
}

async function readRecords(tx: IDBTransaction, characterId: string): Promise<Records | null> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const one = (store: (typeof SINGLETON_STORES)[number]) => safe(tx.objectStore(store).get(characterId)) as Promise<any>;
  const many = (store: (typeof MULTI_STORES)[number]) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    safe(tx.objectStore(store).index('byCharacter').getAll(characterId)) as Promise<any[]>;
  const [profile, progress, inventory, pet, npcs, learning, settings, garden] = await Promise.all([
    one('profiles'),
    one('progress'),
    one('inventory'),
    one('pets'),
    one('npcs'),
    one('learning'),
    one('settings'),
    one('garden'),
  ]);
  if (!profile) return null;
  const [rooms, quests, album] = await Promise.all([many('rooms'), many('quests'), many('album')]);
  return { profile, progress, inventory, pet, npcs, learning, settings, garden, rooms, quests, album };
}

async function writeRecords(tx: IDBTransaction, save: SaveData, prev: Records): Promise<void> {
  const put = (store: (typeof SINGLETON_STORES)[number], value: unknown) => safe(tx.objectStore(store).put(value as never));
  await Promise.all([
    put('profiles', save.profile),
    put('progress', save.progress),
    put('inventory', save.inventory),
    put('pets', save.pet),
    put('npcs', save.npcs),
    put('learning', save.learning),
    put('settings', save.settings),
    put('garden', save.garden ?? emptyRecord(save.profile.characterId)),
  ]);
  const sync = async <R>(
    store: (typeof MULTI_STORES)[number],
    keyOf: (r: R) => string,
    now: R[],
    before: R[],
  ) => {
    const os = tx.objectStore(store);
    const current = new Set(now.map(keyOf));
    for (const r of now) await safe(os.put(r as never));
    const removed = before.map(keyOf).filter((k) => !current.has(k));
    for (const k of removed) await safe(os.delete(k));
  };
  await sync('rooms', (r: RoomRecord) => r.roomId, save.rooms, prev.rooms);
  await sync('quests', (r: QuestRecord) => r.questId, save.quests, prev.quests);
  await sync('album', (r: AlbumRecord) => r.photoId, save.album, prev.album);
}

const allStores = STORES as unknown as string[];

export class IdbRepository implements Repository {
  readonly kind = 'idb' as const;

  constructor(
    private db: IDBDatabase,
    private content: Content,
  ) {}

  async listProfiles(): Promise<ProfileSummary[]> {
    const tx = this.db.transaction(['profiles', 'inventory'], 'readonly');
    const [profiles, inventories] = await Promise.all([
      safe(tx.objectStore('profiles').getAll()) as Promise<ProfileRecord[]>,
      safe(tx.objectStore('inventory').getAll()) as Promise<InventoryRecord[]>,
    ]);
    await done(tx);
    const coins = new Map(inventories.map((i) => [i.characterId, i.coins]));
    return profiles
      .filter((p) => p && typeof p.characterId === 'string')
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((p) => ({
        characterId: p.characterId,
        nickname: p.nickname,
        appearance: p.appearance,
        outfit: p.outfit,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        lastScene: p.lastScene,
        coins: coins.get(p.characterId) ?? 0,
      }));
  }

  async load(characterId: string): Promise<SaveData | null> {
    const tx = this.db.transaction(allStores, 'readonly');
    const recs = await readRecords(tx, characterId);
    await done(tx);
    return recs ? recordsToSave(recs, this.content) : null;
  }

  create(save: SaveData): Promise<SaveData> {
    const db = this.db;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(allStores, 'readwrite');
      let failure: unknown;
      tx.oncomplete = () => resolve(save);
      tx.onabort = () => reject(failure ?? toStorageError(tx.error));
      tx.onerror = () => undefined;
      (async () => {
        try {
          const existing = await safe(tx.objectStore('profiles').get(save.profile.characterId));
          if (existing) throw new StorageError('EXISTS', '已经有同名的角色存档了');
          save.profile.revision = Math.max(1, save.profile.revision);
          await writeRecords(tx, save, { profile: save.profile, rooms: [], quests: [], album: [] });
        } catch (e) {
          failure = toStorageError(e);
          try {
            tx.abort();
          } catch {
            /* 事务已经在中止 */
          }
        }
      })();
    });
  }

  transact<T>(characterId: string, expectedRevision: number, fn: (save: SaveData) => T): Promise<TransactResult<T>> {
    const db = this.db;
    return new Promise<TransactResult<T>>((resolve, reject) => {
      const tx = db.transaction(allStores, 'readwrite');
      const out: { result?: T; save?: SaveData; failure?: unknown } = {};
      tx.oncomplete = () => {
        if (out.save) resolve({ result: out.result as T, save: out.save });
        else reject(new StorageError('TX_INCOMPLETE', '保存没有完成'));
      };
      tx.onabort = () => reject(out.failure ?? toStorageError(tx.error));
      tx.onerror = () => undefined;
      (async () => {
        try {
          const recs = await readRecords(tx, characterId);
          if (!recs) throw new StorageError('NOT_FOUND', '找不到这个角色');
          if (recs.profile.revision !== expectedRevision) throw new RevisionConflictError(recs.profile.revision);
          const save = recordsToSave(recs, this.content);
          out.result = fn(save);
          save.profile.revision = recs.profile.revision + 1;
          await writeRecords(tx, save, recs);
          out.save = save;
        } catch (e) {
          out.failure = toStorageError(e);
          try {
            tx.abort();
          } catch {
            /* 事务已经在中止 */
          }
        }
      })();
    });
  }

  deleteProfile(characterId: string): Promise<void> {
    const db = this.db;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(allStores, 'readwrite');
      let failure: unknown;
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(failure ?? toStorageError(tx.error));
      tx.onerror = () => undefined;
      (async () => {
        try {
          for (const store of SINGLETON_STORES) await safe(tx.objectStore(store).delete(characterId));
          await Promise.all(
            MULTI_STORES.map(async (s) => {
              const os = tx.objectStore(s);
              const keys = await safe(os.index('byCharacter').getAllKeys(characterId));
              for (const k of keys) await safe(os.delete(k));
            }),
          );
        } catch (e) {
          failure = toStorageError(e);
          try {
            tx.abort();
          } catch {
            /* ignore */
          }
        }
      })();
    });
  }

  async writeMany(saves: SaveData[], options: { replace: boolean }): Promise<void> {
    const db = this.db;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(allStores, 'readwrite');
      let failure: unknown;
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(failure ?? toStorageError(tx.error));
      tx.onerror = () => undefined;
      (async () => {
        try {
          for (const save of saves) {
            const recs = await readRecords(tx, save.profile.characterId);
            if (recs && !options.replace) throw new StorageError('EXISTS', `角色「${recs.profile.nickname}」已经存在`);
            save.profile.revision = (recs?.profile.revision ?? 0) + 1;
            await writeRecords(
              tx,
              save,
              recs ?? { profile: save.profile, rooms: [], quests: [], album: [] },
            );
          }
        } catch (e) {
          failure = toStorageError(e);
          try {
            tx.abort();
          } catch {
            /* ignore */
          }
        }
      })();
    });
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    const tx = this.db.transaction(['meta'], 'readonly');
    const row = await safe(tx.objectStore('meta').get(key));
    await done(tx);
    return row ? ((row as { value: T }).value as T | undefined) : undefined;
  }

  async setMeta<T>(key: string, value: T | null): Promise<void> {
    const tx = this.db.transaction(['meta'], 'readwrite');
    const os = tx.objectStore('meta');
    if (value === null) await safe(os.delete(key));
    else await safe(os.put({ key, value } as never));
    await done(tx);
  }

  async listMetaKeys(prefix: string): Promise<string[]> {
    const tx = this.db.transaction(['meta'], 'readonly');
    const keys = (await safe(tx.objectStore('meta').getAllKeys())) as IDBValidKey[];
    await done(tx);
    return keys.map(String).filter((k) => k.startsWith(prefix));
  }

  async storageInfo(): Promise<StorageInfo | null> {
    const mgr = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (!mgr?.estimate) return null;
    try {
      const [est, persistent] = await Promise.all([mgr.estimate(), mgr.persisted ? mgr.persisted() : Promise.resolve(false)]);
      return { usage: est.usage ?? 0, quota: est.quota ?? 0, persistent };
    } catch {
      return null;
    }
  }

  async requestPersistence(): Promise<PersistResult> {
    const mgr = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (!mgr?.persist) return 'unsupported';
    try {
      return (await mgr.persist()) ? 'granted' : 'default';
    } catch {
      return 'unsupported';
    }
  }

  async close(): Promise<void> {
    this.db.close();
  }
}

export class MemoryRepository implements Repository {
  readonly kind = 'memory' as const;
  private saves = new Map<string, SaveData>();
  private meta = new Map<string, unknown>();

  constructor(private content: Content) {}

  async listProfiles(): Promise<ProfileSummary[]> {
    return [...this.saves.values()]
      .map((s) => s.profile)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((p) => ({
        characterId: p.characterId,
        nickname: p.nickname,
        appearance: { ...p.appearance },
        outfit: { ...p.outfit },
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        lastScene: p.lastScene,
        coins: this.saves.get(p.characterId)?.inventory.coins ?? 0,
      }));
  }

  async load(characterId: string): Promise<SaveData | null> {
    const s = this.saves.get(characterId);
    return s ? fillSaveDefaults(clone(s), this.content) : null;
  }

  async create(save: SaveData): Promise<SaveData> {
    if (this.saves.has(save.profile.characterId)) throw new StorageError('EXISTS', '已经有同名的角色存档了');
    save.profile.revision = Math.max(1, save.profile.revision);
    this.saves.set(save.profile.characterId, clone(save));
    return clone(save);
  }

  async transact<T>(characterId: string, expectedRevision: number, fn: (save: SaveData) => T): Promise<TransactResult<T>> {
    const current = this.saves.get(characterId);
    if (!current) throw new StorageError('NOT_FOUND', '找不到这个角色');
    if (current.profile.revision !== expectedRevision) throw new RevisionConflictError(current.profile.revision);
    const save = fillSaveDefaults(clone(current), this.content);
    const result = fn(save);
    save.profile.revision = current.profile.revision + 1;
    this.saves.set(characterId, clone(save));
    return { result, save };
  }

  async deleteProfile(characterId: string): Promise<void> {
    this.saves.delete(characterId);
  }

  async writeMany(saves: SaveData[], options: { replace: boolean }): Promise<void> {
    for (const save of saves) {
      if (!options.replace && this.saves.has(save.profile.characterId)) throw new StorageError('EXISTS', '角色已经存在');
    }
    for (const save of saves) {
      save.profile.revision = (this.saves.get(save.profile.characterId)?.profile.revision ?? 0) + 1;
      this.saves.set(save.profile.characterId, clone(save));
    }
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    return this.meta.get(key) as T | undefined;
  }

  async setMeta<T>(key: string, value: T | null): Promise<void> {
    if (value === null) this.meta.delete(key);
    else this.meta.set(key, value);
  }

  async listMetaKeys(prefix: string): Promise<string[]> {
    return [...this.meta.keys()].filter((k) => k.startsWith(prefix));
  }

  async storageInfo(): Promise<null> {
    return null;
  }

  async requestPersistence(): Promise<PersistResult> {
    return 'unsupported';
  }

  async close(): Promise<void> {
    this.saves.clear();
  }
}

export async function openRepository(content: Content): Promise<{ repo: Repository; problem: string | null }> {
  try {
    const db = await openDatabase();
    return { repo: new IdbRepository(db, content), problem: null };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { repo: new MemoryRepository(content), problem: message };
  }
}
