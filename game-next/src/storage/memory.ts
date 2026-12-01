/**
 * 内存实现。两个用途：
 * 1. 单元测试：不需要 IndexedDB 就能把命令处理完整跑一遍；
 * 2. 浏览器不可用 IndexedDB（隐私模式、配额、损坏）时的临时试玩，界面会明确提示「这次不会保存」。
 * 写事务先把各张表浅拷贝一份，在副本上执行；出错就丢掉副本，原数据不动。
 * 存进去的记录会被深冻结，谁想就地修改都会立刻报错，逼着代码走不可变更新。
 */
import { STORE_NAMES, type ReadTx, type Repository, type StoreName, type StoreShapes, type WriteTx } from './repository';

type Table = Map<string, unknown>;

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as object)) deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

export class MemoryRepository implements Repository {
  readonly persistent = false;
  private tables: Map<StoreName, Table>;
  /** 测试里可以查看事务提交和回滚的次数 */
  readonly stats = { commits: 0, rollbacks: 0 };

  constructor() {
    this.tables = new Map(STORE_NAMES.map((name) => [name, new Map()]));
  }

  read<T>(fn: (tx: ReadTx) => Promise<T>): Promise<T> {
    return fn(makeTx(this.tables));
  }

  async write<T>(fn: (tx: WriteTx) => Promise<T>): Promise<T> {
    // 结构共享：没被改写的记录在副本和原表里是同一个对象，所以浅拷贝就够了
    const draft = new Map<StoreName, Table>();
    for (const name of STORE_NAMES) draft.set(name, new Map(this.tables.get(name)!));
    try {
      const result = await fn(makeTx(draft));
      this.tables = draft;
      this.stats.commits += 1;
      return result;
    } catch (error) {
      this.stats.rollbacks += 1;
      throw error;
    }
  }
}

function makeTx(tables: Map<StoreName, Table>): WriteTx {
  return {
    async get<S extends StoreName>(store: S, key: string): Promise<StoreShapes[S] | undefined> {
      return tables.get(store)!.get(key) as StoreShapes[S] | undefined;
    },
    async getAll<S extends StoreName>(store: S): Promise<StoreShapes[S][]> {
      return [...(tables.get(store)!.values() as Iterable<StoreShapes[S]>)];
    },
    async put<S extends StoreName>(store: S, key: string, value: StoreShapes[S]): Promise<void> {
      tables.get(store)!.set(key, deepFreeze(structuredClone(value)));
    },
    async delete<S extends StoreName>(store: S, key: string): Promise<void> {
      tables.get(store)!.delete(key);
    },
  };
}
