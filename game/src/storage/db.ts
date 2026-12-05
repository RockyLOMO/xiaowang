/**
 * IndexedDB 打开与版本迁移。
 * - `dreamtown`：2026-12-05 之前没有账号时的旧库。升级后不再往里写，只在「认领旧存档」时读取；
 * - `dreamtown-<账号 id>`：每个账号一个库（账号隔离）。表结构和旧库相同，另加一张同步状态表。
 */
export const DB_NAME = 'dreamtown';
export const DB_VERSION = 3;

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
  'sync',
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
  // v3（28 号 P1 账号与云存档）：每个角色一条同步状态（云端版本、待上传、冲突、上传过的照片）
  3: (db) => {
    if (!db.objectStoreNames.contains('sync')) db.createObjectStore('sync', { keyPath: 'characterId' });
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

export function openDatabase(name = DB_NAME): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new StorageError('UNSUPPORTED', '这个浏览器不支持本地存储'));
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(name, DB_VERSION);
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

/** 账号的本地库名。库名只在本机可见，用服务端的随机账号 id，不放用户名 */
export const accountDbName = (userId: string): string => `${DB_NAME}-${userId}`;

/**
 * 打开旧库（没有账号时的 `dreamtown`）用于认领：只读，不升级、不创建。
 * 旧库不存在、正在被别的页面升级或读不了时返回 null。
 */
export function openLegacyDatabase(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME);
    } catch {
      resolve(null);
      return;
    }
    // 没有指定版本时，库不存在就会走到这里：立刻中止，不留下一个空库
    request.onupgradeneeded = () => {
      try {
        request.transaction?.abort();
      } catch {
        /* 已经中止 */
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('profiles') || !db.objectStoreNames.contains('inventory')) {
        db.close();
        resolve(null);
        return;
      }
      resolve(db);
    };
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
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
/** 这台设备上最后一次登录的账号（离线重开时用）：{"userId":"…","username":"…"}。注销时清掉 */
export const LS_ACCOUNT = 'dreamtown.account';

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
