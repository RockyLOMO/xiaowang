/**
 * IndexedDB 打开与版本迁移。数据库是玩家数据的唯一权威存储。
 */
export const DB_NAME = 'dreamtown';
export const DB_VERSION = 2;

export const STORES = [
  'profiles',
  'progress',
  'inventory',
  'rooms',
  'pets',
  'npcs',
  'quests',
  'album',
  'learning',
  'settings',
  'garden',
  'meta',
] as const;
export type StoreName = (typeof STORES)[number];

/** 每个角色一条记录的集合 */
export const SINGLETON_STORES = ['profiles', 'progress', 'inventory', 'pets', 'npcs', 'learning', 'settings', 'garden'] as const;
/** 每个角色多条记录的集合（带 characterId 索引） */
export const MULTI_STORES = ['rooms', 'quests', 'album'] as const;

export class StorageError extends Error {
  constructor(
    public readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'StorageError';
  }
}

type Migration = (db: IDBDatabase) => void;

/** 新版本只在这里追加：v1 → v2 …，旧存档按顺序升级 */
const MIGRATIONS: Record<number, Migration> = {
  1: (db) => {
    for (const name of SINGLETON_STORES) db.createObjectStore(name, { keyPath: 'characterId' });
    const rooms = db.createObjectStore('rooms', { keyPath: 'roomId' });
    rooms.createIndex('byCharacter', 'characterId', { unique: false });
    const quests = db.createObjectStore('quests', { keyPath: 'questId' });
    quests.createIndex('byCharacter', 'characterId', { unique: false });
    const album = db.createObjectStore('album', { keyPath: 'photoId' });
    album.createIndex('byCharacter', 'characterId', { unique: false });
    db.createObjectStore('meta', { keyPath: 'key' });
  },
  // v2（P1 魔法花园）：每个角色多一条花园记录。已有的集合都不动，旧存档原样保留
  2: (db) => {
    if (!db.objectStoreNames.contains('garden')) db.createObjectStore('garden', { keyPath: 'characterId' });
  },
};

export function req<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new StorageError('REQUEST_FAILED'));
  });
}

export function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new StorageError('ABORTED', '保存没有完成'));
    tx.onerror = () => reject(tx.error ?? new StorageError('TX_FAILED'));
  });
}

export function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new StorageError('UNSUPPORTED', '这个浏览器不支持本地存储'));
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (e) {
      reject(new StorageError('BLOCKED', '本地存储被禁用了'));
      return;
    }
    request.onupgradeneeded = (event) => {
      const db = request.result;
      const oldVersion = (event as IDBVersionChangeEvent).oldVersion ?? 0;
      for (let v = oldVersion + 1; v <= DB_VERSION; v++) MIGRATIONS[v]?.(db);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(new StorageError('OPEN_FAILED', request.error?.message));
    request.onblocked = () => reject(new StorageError('BLOCKED', '其它窗口占着旧版本的存档，请关闭后重试'));
  });
}

/** localStorage 的安全访问（隐私模式 / 禁用时会抛异常） */
export function safeLocalStorage(): Storage | null {
  try {
    const ls = window.localStorage;
    const probe = '__dt_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return ls;
  } catch {
    return null;
  }
}

export const LS_CURRENT_PROFILE = 'dreamtown.currentProfileId';
export const LS_CREATE_DRAFT = 'dreamtown.createDraft';
export const LS_APP_PREFS = 'dreamtown.prefs';

export function readLocal(key: string): string | null {
  try {
    return safeLocalStorage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writeLocal(key: string, value: string | null): void {
  try {
    const ls = safeLocalStorage();
    if (!ls) return;
    if (value === null) ls.removeItem(key);
    else ls.setItem(key, value);
  } catch {
    // 写不进去不影响游戏：这里只放「上次玩的角色」这类可丢的偏好
  }
}
