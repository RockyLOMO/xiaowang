/**
 * 存储端口：领域层和命令处理只认识这两个事务接口，不知道背后是 IndexedDB 还是内存。
 * 一个角色的记录分散在几张表里，但每次命令都在同一个读写事务里读完、算完、写回，
 * 所以要么全部生效，要么全部回滚。
 */
import type { ChallengeSet, Inventory, Profile, Progress, QuestState, Settings, SkillStats, PetRecord, RoomState } from '../domain/model/state';

export const STORE_NAMES = [
  'profiles',
  'inventory',
  'progress',
  'learning',
  'rooms',
  'pets',
  'quests',
  'challenges',
  'settings',
  'meta',
] as const;
export type StoreName = (typeof STORE_NAMES)[number];

export interface StoreShapes {
  profiles: Profile;
  inventory: Inventory;
  progress: Progress;
  learning: Record<string, SkillStats>;
  rooms: RoomState;
  pets: PetRecord;
  quests: QuestState;
  challenges: ChallengeSet;
  settings: Settings;
  meta: MetaRecord;
}

/** 全局只有一份的元信息 */
export interface MetaRecord {
  key: string;
  value: unknown;
}

export interface ReadTx {
  get<S extends StoreName>(store: S, key: string): Promise<StoreShapes[S] | undefined>;
  getAll<S extends StoreName>(store: S): Promise<StoreShapes[S][]>;
}

export interface WriteTx extends ReadTx {
  put<S extends StoreName>(store: S, key: string, value: StoreShapes[S]): Promise<void>;
  delete<S extends StoreName>(store: S, key: string): Promise<void>;
}

export interface Repository {
  /** true 表示真的写进了 IndexedDB；false 表示这次只是临时试玩，刷新后不会保留 */
  readonly persistent: boolean;
  read<T>(fn: (tx: ReadTx) => Promise<T>): Promise<T>;
  /** fn 正常返回才提交；抛错则整体回滚 */
  write<T>(fn: (tx: WriteTx) => Promise<T>): Promise<T>;
}
