/**
 * IndexedDB 实现，用项目里已经锁定的 idb（8.0.4）简化事务。
 * 事务回调里只做 IndexedDB 请求和纯计算，不等待网络、图片或定时器，否则事务会被浏览器自动关闭。
 */
import { openDB, type DBSchema, type IDBPDatabase, type IDBPObjectStore, type IDBPTransaction } from 'idb';
import { STORE_NAMES, type ReadTx, type Repository, type StoreName, type StoreShapes, type WriteTx } from './repository';

/**
 * 新引擎的数据库。旧工程的数据库叫 dreamtown，这里用不同的名字，两个游戏放在同一个站点下也不会互相覆盖。
 * DB_VERSION 管理表结构，以后加表就把它加一并在 upgrade 里建表。
 */
export const DB_NAME = 'dreamtown-v2';
export const DB_VERSION = 1;

interface DreamTownDB extends DBSchema {
  // 所有表都用外联键（键由调用方给出），值就是领域里的记录本身
  profiles: { key: string; value: StoreShapes['profiles'] };
  inventory: { key: string; value: StoreShapes['inventory'] };
  progress: { key: string; value: StoreShapes['progress'] };
  learning: { key: string; value: StoreShapes['learning'] };
  rooms: { key: string; value: StoreShapes['rooms'] };
  pets: { key: string; value: StoreShapes['pets'] };
  quests: { key: string; value: StoreShapes['quests'] };
  challenges: { key: string; value: StoreShapes['challenges'] };
  settings: { key: string; value: StoreShapes['settings'] };
  meta: { key: string; value: StoreShapes['meta'] };
}

type Tx<Mode extends 'readonly' | 'readwrite'> = IDBPTransaction<DreamTownDB, StoreName[], Mode>;
type LooseStore<Mode extends 'readonly' | 'readwrite'> = IDBPObjectStore<DreamTownDB, StoreName[], StoreName, Mode>;

function wrap<Mode extends 'readonly' | 'readwrite'>(tx: Tx<Mode>): WriteTx {
  // 事务覆盖了全部表。这里只是把「某一张具体的表」的类型放宽成「任意一张表」，运行时没有任何转换。
  const table = (name: StoreName): LooseStore<Mode> => tx.objectStore(name as 'meta') as unknown as LooseStore<Mode>;
  return {
    async get<S extends StoreName>(store: S, key: string): Promise<StoreShapes[S] | undefined> {
      return table(store).get(key) as Promise<StoreShapes[S] | undefined>;
    },
    async getAll<S extends StoreName>(store: S): Promise<StoreShapes[S][]> {
      return table(store).getAll() as Promise<StoreShapes[S][]>;
    },
    async put<S extends StoreName>(store: S, key: string, value: StoreShapes[S]): Promise<void> {
      // 只会在读写事务里被调用；只读事务上调用的值一律为空，浏览器会直接抛 ReadOnlyError
      const writable = table(store) as unknown as LooseStore<'readwrite'>;
      await writable.put(value as StoreShapes[StoreName], key);
    },
    async delete<S extends StoreName>(store: S, key: string): Promise<void> {
      const writable = table(store) as unknown as LooseStore<'readwrite'>;
      await writable.delete(key);
    },
  };
}

export class IdbRepository implements Repository {
  readonly persistent = true;
  private db: IDBPDatabase<DreamTownDB>;

  private constructor(db: IDBPDatabase<DreamTownDB>) {
    this.db = db;
  }

  /** 打开（或新建）数据库。浏览器不支持或被阻止时抛错，由调用方退回内存实现。 */
  static async open(): Promise<IdbRepository> {
    if (typeof indexedDB === 'undefined') throw new Error('NO_INDEXEDDB');
    const db = await openDB<DreamTownDB>(DB_NAME, DB_VERSION, {
      upgrade(database) {
        for (const name of STORE_NAMES) {
          if (!database.objectStoreNames.contains(name)) database.createObjectStore(name);
        }
      },
      blocking() {
        // 别的标签页要升级数据库时主动让路；新版打开后这个页面会提示刷新
        db.close();
      },
    });
    return new IdbRepository(db);
  }

  read<T>(fn: (tx: ReadTx) => Promise<T>): Promise<T> {
    const tx = this.db.transaction(STORE_NAMES, 'readonly');
    return fn(wrap(tx));
  }

  async write<T>(fn: (tx: WriteTx) => Promise<T>): Promise<T> {
    const tx = this.db.transaction(STORE_NAMES, 'readwrite');
    try {
      const result = await fn(wrap(tx));
      await tx.done;
      return result;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // 事务已经结束就不用再中止
      }
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }
}
