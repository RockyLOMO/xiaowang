/**
 * 角色记录和 CharacterState 之间的装拆：从各张表读出来整理好，或者只把变化过的记录写回去。
 * 这些函数只能在事务回调里调用。
 */
import type { ContentCatalog } from '../domain/content/catalog';
import { normalizeCharacterState } from '../domain/model/defaults';
import type { CharacterState } from '../domain/model/state';
import { STORE_NAMES, type ReadTx, type StoreName, type StoreShapes, type WriteTx } from './repository';

/**
 * 各张表里的记录 → 角色状态的形状。读档和导入备份用的都是这一份字段对应，不要各写一套：
 * 表名是复数（profiles、rooms、pets），角色状态里的字段名是单数（profile、room、pet）。
 */
export function stateRecords(
  profile: StoreShapes['profiles'] | undefined,
  inventory: StoreShapes['inventory'] | undefined,
  progress: StoreShapes['progress'] | undefined,
  learning: StoreShapes['learning'] | undefined,
  rooms: StoreShapes['rooms'] | undefined,
  pets: StoreShapes['pets'] | undefined,
  quests: StoreShapes['quests'] | undefined,
  challenges: StoreShapes['challenges'] | undefined,
  settings: StoreShapes['settings'] | undefined,
): Partial<CharacterState> {
  return { profile, inventory, progress, learning, room: rooms, pet: pets, quests, challenges, settings };
}

export async function readCharacterRecords(tx: ReadTx, id: string): Promise<Partial<CharacterState> | null> {
  const profile = await tx.get('profiles', id);
  if (!profile) return null;
  // 这些请求都在同一个事务里发出；等待的只有 IndexedDB 请求本身，没有网络、图片或定时器
  const [inventory, progress, learning, rooms, pets, quests, challenges, settings] = await Promise.all([
    tx.get('inventory', id),
    tx.get('progress', id),
    tx.get('learning', id),
    tx.get('rooms', id),
    tx.get('pets', id),
    tx.get('quests', id),
    tx.get('challenges', id),
    tx.get('settings', id),
  ]);
  return stateRecords(profile, inventory, progress, learning, rooms, pets, quests, challenges, settings);
}

export async function loadCharacter(tx: ReadTx, id: string, catalog: ContentCatalog): Promise<CharacterState | null> {
  const records = await readCharacterRecords(tx, id);
  return records ? normalizeCharacterState(records, catalog) : null;
}

export async function listCharacters(tx: ReadTx): Promise<StoreShapes['profiles'][]> {
  const profiles = await tx.getAll('profiles');
  return profiles.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
}

async function putIfChanged<S extends StoreName>(tx: WriteTx, store: S, key: string, previous: StoreShapes[S] | undefined, next: StoreShapes[S]): Promise<void> {
  // 命令处理是不可变的：没改到的记录和读出来的是同一个对象，引用相同就不必再写一遍
  if (previous === next) return;
  await tx.put(store, key, next);
}

/** 把变化过的记录写回去。prev 为 null 表示新建。 */
export async function saveCharacter(tx: WriteTx, previous: CharacterState | null, next: CharacterState): Promise<void> {
  const id = next.profile.id;
  await putIfChanged(tx, 'profiles', id, previous?.profile, next.profile);
  await putIfChanged(tx, 'inventory', id, previous?.inventory, next.inventory);
  await putIfChanged(tx, 'progress', id, previous?.progress, next.progress);
  await putIfChanged(tx, 'learning', id, previous?.learning, next.learning);
  await putIfChanged(tx, 'rooms', id, previous?.room, next.room);
  await putIfChanged(tx, 'pets', id, previous?.pet, next.pet);
  await putIfChanged(tx, 'quests', id, previous?.quests, next.quests);
  await putIfChanged(tx, 'challenges', id, previous?.challenges, next.challenges);
  await putIfChanged(tx, 'settings', id, previous?.settings, next.settings);
}

/** 删除一个角色的全部记录（不碰全局元信息） */
export async function deleteCharacterRecords(tx: WriteTx, id: string): Promise<void> {
  for (const store of STORE_NAMES) {
    if (store !== 'meta') await tx.delete(store, id);
  }
}

/** 全局元信息的键 */
export const META_KEY = 'app';

export interface AppMeta {
  schemaVersion: number;
  lastCharacterId: string | null;
}

export const SCHEMA_VERSION = 1;

export function readMeta(record: StoreShapes['meta'] | undefined): AppMeta {
  const value = record?.value;
  const source = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  return {
    schemaVersion: typeof source.schemaVersion === 'number' ? source.schemaVersion : SCHEMA_VERSION,
    lastCharacterId: typeof source.lastCharacterId === 'string' ? source.lastCharacterId : null,
  };
}
