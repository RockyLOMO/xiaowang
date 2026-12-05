import { beforeEach, describe, expect, it } from 'vitest';
import { applyAction } from '../../src/core/rules';
import { DB_NAME, openDatabase } from '../../src/storage/db';
import { IdbRepository, MemoryRepository, readSaveFrom, type Repository } from '../../src/storage/repository';
import { freshSave, loadContent, NOW } from '../helpers';

const content = loadContent();
const ctx = () => ({ now: NOW, journal: [] as never[] });

async function deleteDb(name: string): Promise<void> {
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

async function newIdb(): Promise<Repository> {
  await deleteDb(DB_NAME);
  return new IdbRepository(await openDatabase(), content);
}

const dirty = (repo: Repository, id: string) => repo.getSync(id).then((s) => s.dirtyRevision > s.ackedRevision);

describe.each([
  ['内存仓库', async (): Promise<Repository> => new MemoryRepository(content)],
  ['IndexedDB 仓库', newIdb],
])('%s：同步状态和存档写入在同一个事务里', (_name, make) => {
  let repo: Repository;
  beforeEach(async () => {
    repo = await make();
  });

  it('新建角色：有改动待上传，云端版本为 0', async () => {
    const save = freshSave(content, 'c1');
    await repo.create(save);
    const sync = await repo.getSync('c1');
    expect(sync).toMatchObject({ characterId: 'c1', serverRevision: 0, dirtyRevision: save.profile.revision, ackedRevision: 0, conflict: null, photos: {} });
    expect(await dirty(repo, 'c1')).toBe(true);
  });

  it('每次动作都推进 dirtyRevision；规则抛错时整体回滚，连同步状态也不变', async () => {
    const save = freshSave(content, 'c1');
    await repo.create(save);
    const { save: after } = await repo.transact('c1', save.profile.revision, (s) => applyAction(s, { type: 'visit', scene: 'town' }, content, ctx()));
    expect(after.profile.revision).toBe(save.profile.revision + 1);
    expect((await repo.getSync('c1')).dirtyRevision).toBe(after.profile.revision);

    await expect(repo.transact('c1', after.profile.revision, () => { throw new Error('规则不允许'); })).rejects.toThrow('规则不允许');
    expect((await repo.getSync('c1')).dirtyRevision).toBe(after.profile.revision);
    expect((await repo.load('c1'))?.profile.revision).toBe(after.profile.revision);
  });

  it('收到云端确认只清理到已确认的版本：上传期间的新改动不会被清掉', async () => {
    const save = freshSave(content, 'c1');
    await repo.create(save);
    const uploaded = save.profile.revision;
    const { save: newer } = await repo.transact('c1', uploaded, (s) => applyAction(s, { type: 'visit', scene: 'town' }, content, ctx()));
    // 确认的是「上传时那个版本」，之后本地又改了一次
    const sync = await repo.updateSync('c1', { serverRevision: 3, ackedRevision: uploaded, lastSyncedAt: NOW });
    expect(sync.ackedRevision).toBe(uploaded);
    expect(sync.dirtyRevision).toBe(newer.profile.revision);
    expect(await dirty(repo, 'c1')).toBe(true);
    // 第二次上传确认了最新版本：干净
    const clean = await repo.updateSync('c1', { serverRevision: 4, ackedRevision: newer.profile.revision });
    expect(clean.dirtyRevision === clean.ackedRevision).toBe(true);
  });

  it('采用云端来的存档：本地记录和同步状态一起改，标成干净；之后的本地动作又变成待上传', async () => {
    const local = freshSave(content, 'c1');
    await repo.create(local);
    await repo.updateSync('c1', { serverRevision: 2, ackedRevision: local.profile.revision, conflict: { serverRevision: 5, deleted: false, at: NOW } });
    const remote = freshSave(content, 'c1');
    remote.inventory.coins = 777;
    const adopted = await repo.adoptRemote(remote, 5, { p1: { sha256: 'a'.repeat(64), bytes: 10 } });
    expect(adopted.inventory.coins).toBe(777);
    const sync = await repo.getSync('c1');
    expect(sync).toMatchObject({ serverRevision: 5, dirtyRevision: adopted.profile.revision, ackedRevision: adopted.profile.revision, conflict: null });
    expect(sync.photos.p1).toEqual({ sha256: 'a'.repeat(64), bytes: 10 });
    expect((await repo.load('c1'))?.inventory.coins).toBe(777);

    const { save: after } = await repo.transact('c1', adopted.profile.revision, (s) => applyAction(s, { type: 'visit', scene: 'town' }, content, ctx()));
    expect((await repo.getSync('c1')).dirtyRevision).toBe(after.profile.revision);
    expect((await repo.getSync('c1')).serverRevision).toBe(5);
  });

  it('批量写入（导入、认领、恢复）同样标成待上传', async () => {
    await repo.writeMany([freshSave(content, 'c1'), freshSave(content, 'c2')], { replace: false });
    expect(await dirty(repo, 'c1')).toBe(true);
    expect(await dirty(repo, 'c2')).toBe(true);
    await expect(repo.writeMany([freshSave(content, 'c1')], { replace: false })).rejects.toThrow();
  });

  it('删除角色：同步状态一起删掉，并在同一事务里记下「云端也要删」', async () => {
    const save = freshSave(content, 'c1');
    await repo.create(save);
    await repo.deleteProfile('c1', { characterId: 'c1', expectedServerRevision: 4, at: NOW, requestId: 'r_delete_1' });
    expect(await repo.load('c1')).toBeNull();
    expect((await repo.getSync('c1')).dirtyRevision).toBe(0);
    expect((await repo.getOutbox()).deletes).toEqual([{ characterId: 'c1', expectedServerRevision: 4, at: NOW, requestId: 'r_delete_1' }]);
    await repo.setOutbox({ deletes: [] });
    expect((await repo.getOutbox()).deletes).toEqual([]);
  });

  it('补照片图片不算游戏动作：不改 revision，也不标成待上传', async () => {
    const save = freshSave(content, 'c1');
    await repo.create(save);
    await repo.updateSync('c1', { serverRevision: 1, ackedRevision: save.profile.revision });
    const { save: withPhoto } = await repo.transact('c1', save.profile.revision, (s) => applyAction(s, { type: 'savePhoto', photo: { sceneId: 'salon', createdAt: NOW, background: 'castle', expression: 'smile', pose: 'stand', look: s.profile, subjectName: '小莓', stickers: [], svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' } }, content, ctx()));
    await repo.updateSync('c1', { serverRevision: 2, ackedRevision: withPhoto.profile.revision });
    const photo = withPhoto.album[withPhoto.album.length - 1];
    await repo.setPhotoBlob('c1', photo.photoId, new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }));
    const loaded = await repo.load('c1');
    expect(loaded?.profile.revision).toBe(withPhoto.profile.revision);
    expect(loaded?.album.find((a) => a.photoId === photo.photoId)?.png).toBeInstanceOf(Blob);
    expect(await dirty(repo, 'c1')).toBe(false);
  });
});

describe('读取旧库（认领旧存档）', () => {
  it('只有 v1 表结构的库也能读出角色：缺的新集合由默认值补上，不升级、不修改旧库', async () => {
    const name = 'dreamtown-legacy-test';
    await deleteDb(name);
    const legacy = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const store of ['profiles', 'progress', 'inventory', 'pets', 'npcs', 'learning', 'settings']) db.createObjectStore(store, { keyPath: 'characterId' });
        for (const [store, key] of [['rooms', 'roomId'], ['quests', 'questId'], ['album', 'photoId']] as const) {
          db.createObjectStore(store, { keyPath: key }).createIndex('byCharacter', 'characterId', { unique: false });
        }
        db.createObjectStore('meta', { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const old = freshSave(content, 'c_old');
    old.inventory.coins = 44;
    await new Promise<void>((resolve, reject) => {
      const tx = legacy.transaction(['profiles', 'inventory'], 'readwrite');
      tx.objectStore('profiles').put(old.profile);
      tx.objectStore('inventory').put(old.inventory);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    const loaded = await readSaveFrom(legacy, 'c_old', content);
    expect(loaded?.inventory.coins).toBe(44);
    expect(loaded?.garden?.plots).toHaveLength(4);
    expect(await readSaveFrom(legacy, 'nobody', content)).toBeNull();
    // 旧库没有被升级：版本还是 1，也没有多出集合
    expect(legacy.version).toBe(1);
    expect([...legacy.objectStoreNames]).not.toContain('garden');
    legacy.close();
    await deleteDb(name);
  });
});
