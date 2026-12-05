import { describe, expect, it, vi } from 'vitest';
import { ApiError, NetworkError, type ApiClient } from '../../src/auth/api';
import type { AccountManager } from '../../src/auth/account';
import { applyAction } from '../../src/core/rules';
import type { Game } from '../../src/game';
import { MemoryRepository } from '../../src/storage/repository';
import { SaveSync } from '../../src/storage/sync';
import { freshSave, loadContent, NOW } from '../helpers';

const content = loadContent();
const ctx = () => ({ now: NOW, journal: [] as never[] });

/** 一个内存里的「云端」：版本比较、幂等、照片都按服务端的规则来，方便测同步的各种分支 */
class FakeServer {
  saves = new Map<string, { revision: number; bundle: any; deleted: boolean }>();
  photos = new Set<string>();
  requests = new Map<string, number>();
  putCalls: Array<{ id: string; requestId: string; expected: number | null; reason?: string }> = [];
  deleteCalls: Array<{ id: string; requestId: string; expected: number }> = [];
  photoUploads: string[] = [];
  failNext: Error | null = null;
  /** 上传之前做点什么（模拟「上传期间孩子又玩了一步」） */
  beforePut: (() => Promise<void>) | null = null;

  listSaves = async () => ({
    saves: [...this.saves.entries()].filter(([, s]) => !s.deleted).map(([characterId, s]) => {
      const p = s.bundle.profiles[0];
      return { characterId, nickname: p.profile.nickname, appearance: p.profile.appearance, outfit: p.profile.outfit, createdAt: p.profile.createdAt, updatedAt: p.profile.updatedAt, lastScene: p.profile.lastScene, coins: p.inventory.coins, serverRevision: s.revision, savedAt: '' };
    }),
  });

  getSave = async (id: string) => {
    const s = this.saves.get(id);
    if (!s || s.deleted) throw new ApiError('NOT_FOUND', 404, '云端没有这个角色');
    return { serverRevision: s.revision, savedAt: '', bundle: s.bundle };
  };

  putSave = async (id: string, body: { requestId: string; expectedServerRevision: number | null; bundle: any; reason?: string }) => {
    this.putCalls.push({ id, requestId: body.requestId, expected: body.expectedServerRevision, reason: body.reason });
    await this.beforePut?.();
    const replay = this.requests.get(`${id}:${body.requestId}`);
    if (replay !== undefined) return { serverRevision: replay, savedAt: '', created: false };
    if (this.failNext) {
      const error = this.failNext;
      this.failNext = null;
      // 网络超时：服务端其实已经存下了
      if (error instanceof NetworkError) this.store(id, body);
      throw error;
    }
    this.check(id, body.expectedServerRevision);
    for (const photo of body.bundle.profiles[0].album) {
      if (photo.pngRef && !this.photos.has(photo.pngRef.sha256)) throw new ApiError('INVALID_SAVE', 422, '照片图片还没上传');
    }
    return this.store(id, body);
  };

  private check(id: string, expected: number | null): void {
    const cur = this.saves.get(id);
    const current = cur ? cur.revision : 0;
    if ((cur?.deleted ? expected : expected ?? 0) !== current) {
      throw new ApiError('SAVE_CONFLICT', 409, '云端有更新的进度', { serverRevision: current, deleted: !!cur?.deleted, savedAt: null });
    }
  }

  private store(id: string, body: { requestId: string; bundle: any }): { serverRevision: number; savedAt: string; created: boolean } {
    const cur = this.saves.get(id);
    const revision = (cur?.revision ?? 0) + 1;
    this.saves.set(id, { revision, bundle: body.bundle, deleted: false });
    this.requests.set(`${id}:${body.requestId}`, revision);
    return { serverRevision: revision, savedAt: '', created: !cur };
  }

  deleteSave = async (id: string, body: { requestId: string; expectedServerRevision: number }) => {
    this.deleteCalls.push({ id, requestId: body.requestId, expected: body.expectedServerRevision });
    const replay = this.requests.get(`${id}:${body.requestId}`);
    if (replay !== undefined) return { serverRevision: replay, deleted: true as const };
    const cur = this.saves.get(id);
    if (!cur) throw new ApiError('NOT_FOUND', 404, '云端没有这个角色');
    this.check(id, body.expectedServerRevision);
    const revision = cur.revision + 1;
    this.saves.set(id, { revision, bundle: cur.bundle, deleted: true });
    this.requests.set(`${id}:${body.requestId}`, revision);
    return { serverRevision: revision, deleted: true as const };
  };

  putPhoto = async (_id: string, sha256: string) => {
    this.photos.add(sha256);
    this.photoUploads.push(sha256);
    return { sha256, bytes: 1 };
  };

  getPhoto = async (_id: string, sha256: string) => {
    if (!this.photos.has(sha256)) throw new ApiError('NOT_FOUND', 404, '找不到');
    return new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
  };

  restoreBackup = async (id: string, body: { backupId: string; requestId: string; expectedServerRevision: number }) => {
    this.check(id, body.expectedServerRevision);
    const target = this.saves.get(body.backupId)!;
    const revision = (this.saves.get(id)?.revision ?? 0) + 1;
    this.saves.set(id, { revision, bundle: target.bundle, deleted: false });
    return { serverRevision: revision, savedAt: '', bundle: target.bundle };
  };
}

function setup(accountStatus: 'online' | 'offline' | 'revoked' = 'online') {
  const repo = new MemoryRepository(content);
  const server = new FakeServer();
  const account = {
    status: accountStatus,
    revokeOnCheck: false,
    get canSync() {
      return this.status === 'online';
    },
    checkSession: vi.fn(async () => {
      if (account.revokeOnCheck) account.status = 'revoked';
      return account.status === 'online';
    }),
    subscribe: () => () => undefined,
  };
  const game = {
    content,
    repo,
    save: null,
    closeProfile: async () => undefined,
    go: () => undefined,
    notify: () => undefined,
    refresh: async () => undefined,
    subscribe: () => () => undefined,
  } as unknown as Game;
  const sync = new SaveSync(game, server as unknown as ApiClient, account as unknown as AccountManager);
  return { repo, server, account, game, sync };
}

async function newCharacter(repo: MemoryRepository, id = 'c1') {
  const save = freshSave(content, id);
  await repo.create(save);
  return save;
}

describe('同步：上传', () => {
  it('有改动的角色才上传；没有新改动就不再发请求；上传后标记成已确认', async () => {
    const { repo, server, sync } = setup();
    const c1 = await newCharacter(repo, 'c1');
    await newCharacter(repo, 'c2');
    await sync.flush();
    // 新建的角色都还没上传过，两个都要传
    expect(server.putCalls.map((c) => c.id).sort()).toEqual(['c1', 'c2']);
    const s1 = await repo.getSync('c1');
    expect(s1).toMatchObject({ serverRevision: 1, dirtyRevision: c1.profile.revision, ackedRevision: c1.profile.revision, conflict: null });
    expect(s1.lastSyncedAt).toBeGreaterThan(0);
    expect(server.putCalls.find((c) => c.id === 'c1')!.expected).toBeNull();

    // 没有新改动：不再上传
    await sync.flush();
    expect(server.putCalls).toHaveLength(2);

    // 玩了一步：只多传一次，带上云端版本
    await repo.transact('c1', c1.profile.revision, (s) => applyAction(s, { type: 'visit', scene: 'town' }, content, ctx()));
    await sync.flush();
    expect(server.putCalls).toHaveLength(3);
    expect(server.putCalls[2]).toMatchObject({ id: 'c1', expected: 1 });
    expect((await repo.getSync('c1')).serverRevision).toBe(2);
  });

  it('上传期间新产生的改动不会被清掉：确认后仍然是「待上传」，下一次才干净', async () => {
    const { repo, server, sync } = setup();
    const c1 = await newCharacter(repo);
    let current = c1.profile.revision;
    server.beforePut = async () => {
      const { save } = await repo.transact('c1', current, (s) => applyAction(s, { type: 'visit', scene: 'town' }, content, ctx()));
      current = save.profile.revision;
      server.beforePut = null;
    };
    await sync.flush();
    const after = await repo.getSync('c1');
    expect(after.ackedRevision).toBe(c1.profile.revision);
    expect(after.dirtyRevision).toBe(current);
    expect(after.dirtyRevision).toBeGreaterThan(after.ackedRevision);
    expect((await sync.status()).pending).toBe(1);

    await sync.flush();
    const clean = await repo.getSync('c1');
    expect(clean.dirtyRevision).toBe(clean.ackedRevision);
    expect(server.putCalls).toHaveLength(2);
    expect((await sync.status()).pending).toBe(0);
  });

  it('网络超时后用同一个 requestId 重试：服务端只存一次，不会多出一个版本', async () => {
    const { repo, server, sync } = setup();
    await newCharacter(repo);
    server.failNext = new NetworkError();
    await sync.flush();
    expect(server.putCalls).toHaveLength(1);
    expect((await repo.getSync('c1')).serverRevision).toBe(0); // 没收到确认：还以为是 0

    await sync.flush();
    expect(server.putCalls).toHaveLength(2);
    expect(server.putCalls[1].requestId).toBe(server.putCalls[0].requestId);
    expect((await repo.getSync('c1')).serverRevision).toBe(1); // 服务端只有版本 1

    // 改动之后是新的请求编号
    const s = await repo.load('c1');
    await repo.transact('c1', s!.profile.revision, (x) => applyAction(x, { type: 'visit', scene: 'town' }, content, ctx()));
    await sync.flush();
    expect(server.putCalls[2].requestId).not.toBe(server.putCalls[1].requestId);
    expect((await repo.getSync('c1')).serverRevision).toBe(2);
  });

  it('会话失效：停止上传，状态变成「登录失效」', async () => {
    const { repo, server, account, sync } = setup();
    await newCharacter(repo);
    account.revokeOnCheck = true;
    server.failNext = new ApiError('SESSION_REVOKED', 401, '被接管');
    await sync.flush();
    expect(account.checkSession).toHaveBeenCalled();
    expect(server.putCalls).toHaveLength(1);
    expect((await sync.status()).state).toBe('revoked');
    // 之后的定时同步不再发任何请求
    await sync.flush();
    expect(server.putCalls).toHaveLength(1);
  });

  it('断网时不上传；改动留在本地', async () => {
    const { repo, server, sync } = setup('offline');
    await newCharacter(repo);
    await sync.flush();
    expect(server.putCalls).toHaveLength(0);
    expect((await sync.status()).state).toBe('offline');
  });

  it('家长点「立即保存」：即使没有改动也上传，并要求云端留恢复点', async () => {
    const { repo, server, sync } = setup();
    const c1 = await newCharacter(repo);
    await sync.flush();
    expect(await sync.saveNow('c1')).toBe(true);
    const last = server.putCalls[server.putCalls.length - 1];
    expect(last).toMatchObject({ id: 'c1', expected: 1, reason: 'manual' });
    expect((await repo.getSync('c1')).ackedRevision).toBe(c1.profile.revision);
  });
});

describe('同步：照片', () => {
  it('新照片先单独传图片，存档里只放引用；没变的照片不重传；换过的照片才重传', async () => {
    const { repo, server, sync } = setup();
    const c1 = await newCharacter(repo);
    const photo = { sceneId: 'salon' as const, createdAt: NOW, background: 'castle', expression: 'smile' as const, pose: 'stand' as const, look: { appearance: c1.profile.appearance, outfit: c1.profile.outfit }, subjectName: '小莓', stickers: [], svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>', png: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' }) };
    let { save } = await repo.transact('c1', c1.profile.revision, (s) => applyAction(s, { type: 'savePhoto', photo }, content, ctx()));
    await sync.flush();
    expect(server.photoUploads).toHaveLength(1);
    const uploaded = server.saves.get('c1')!.bundle.profiles[0].album[0];
    expect(uploaded.pngRef).toEqual({ sha256: server.photoUploads[0], bytes: 4 });
    expect(uploaded.pngDataUrl).toBeUndefined();
    expect(Object.keys((await repo.getSync('c1')).photos)).toEqual([save.album[0].photoId]);

    // 别的改动：同一张照片不再传图片
    ({ save } = await repo.transact('c1', save.profile.revision, (s) => applyAction(s, { type: 'visit', scene: 'town' }, content, ctx())));
    await sync.flush();
    expect(server.photoUploads).toHaveLength(1);

    // 照片换了图片（重新拍了一张同 id 的）：才重传
    await repo.transact('c1', save.profile.revision, (s) => applyAction(s, { type: 'deletePhoto', photoId: s.album[0].photoId }, content, ctx()));
    const again = await repo.load('c1');
    ({ save } = await repo.transact('c1', again!.profile.revision, (s) => applyAction(s, { type: 'savePhoto', photo: { ...photo, png: new Blob([new Uint8Array([9, 9, 9, 9, 9])], { type: 'image/png' }) } }, content, ctx())));
    await sync.flush();
    expect(server.photoUploads).toHaveLength(2);
    expect(server.photoUploads[1]).not.toBe(server.photoUploads[0]);
  });

  it('从云端取回角色时把照片图片补回来', async () => {
    const { repo, server, sync } = setup();
    const c1 = await newCharacter(repo);
    const photo = { sceneId: 'salon' as const, createdAt: NOW, background: 'castle', expression: 'smile' as const, pose: 'stand' as const, look: { appearance: c1.profile.appearance, outfit: c1.profile.outfit }, subjectName: '小莓', stickers: [], svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>', png: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' }) };
    const { save } = await repo.transact('c1', c1.profile.revision, (s) => applyAction(s, { type: 'savePhoto', photo }, content, ctx()));
    const photoId = save.album[0].photoId;
    await sync.flush();

    // 另一台设备：同一个云端角色，本地是空的
    const other = setup();
    other.server.saves = server.saves;
    other.server.photos = server.photos;
    await other.sync.reconcile();
    const pulled = await other.repo.load('c1');
    expect(pulled?.inventory.coins).toBe(save.inventory.coins);
    expect(pulled?.album[0].png).toBeInstanceOf(Blob);
    expect(pulled?.album[0].png?.size).toBe(3);
    expect((await other.repo.getSync('c1')).photos[photoId].sha256).toBe(server.photoUploads[0]);
  });
});

describe('同步：对账（登录、恢复联网、回到前台）', () => {
  it('云端有、本地没有的角色取回来；本地干净但云端更新时采用云端', async () => {
    const a = setup();
    const c1 = await newCharacter(a.repo);
    await a.repo.transact('c1', c1.profile.revision, (s) => applyAction(s, { type: 'visit', scene: 'town' }, content, ctx()));
    await a.sync.flush();

    const b = setup();
    b.server.saves = a.server.saves;
    await b.sync.reconcile();
    expect((await b.repo.listProfiles()).map((p) => p.characterId)).toEqual(['c1']);
    expect((await b.repo.getSync('c1')).serverRevision).toBe(1);

    // 设备 A 又玩了一步并上传；设备 B 回来时本地是干净的 → 采用云端
    const s = await a.repo.load('c1');
    await a.repo.transact('c1', s!.profile.revision, (x) => applyAction(x, { type: 'buy', kind: 'item', id: 'dress_purple' }, content, ctx()));
    await a.sync.flush();
    await b.sync.reconcile();
    expect((await b.repo.load('c1'))?.inventory.ownedItems).toContain('dress_purple');
    expect((await b.repo.getSync('c1')).serverRevision).toBe(2);
  });

  it('本地有改动、云端版本和本地知道的不一样：标成冲突并暂停自动同步，不覆盖任何一边', async () => {
    const a = setup();
    await newCharacter(a.repo);
    await a.sync.flush();

    // 设备 B 接手并上传了新版本
    const b = setup();
    b.server.saves = a.server.saves;
    await b.sync.reconcile();
    const sb = await b.repo.load('c1');
    await b.repo.transact('c1', sb!.profile.revision, (x) => applyAction(x, { type: 'buy', kind: 'item', id: 'dress_purple' }, content, ctx()));
    await b.sync.flush();
    expect(a.server.saves.get('c1')!.revision).toBe(2);

    // 设备 A 离线玩了一步，回来对账：冲突
    const sa = await a.repo.load('c1');
    await a.repo.transact('c1', sa!.profile.revision, (x) => applyAction(x, { type: 'buy', kind: 'item', id: 'dress_red' }, content, ctx()));
    await a.sync.reconcile();
    const sync = await a.repo.getSync('c1');
    expect(sync.conflict).toMatchObject({ serverRevision: 2, deleted: false });
    expect(sync.dirtyRevision).toBeGreaterThan(sync.ackedRevision);
    expect((await a.sync.status()).state).toBe('conflict');
    // 自动同步暂停：不再上传
    await a.sync.flush();
    expect(a.server.saves.get('c1')!.revision).toBe(2);
    // 两边的数据都还在
    expect((await a.repo.load('c1'))?.inventory.ownedItems).toContain('dress_red');
    expect(a.server.saves.get('c1')!.bundle.profiles[0].inventory.ownedItems).toContain('dress_purple');
  });

  it('家长处理冲突：用本地覆盖云端（带冲突里的云端版本）；或采用云端（本地这份先备份到本机）', async () => {
    const a = setup();
    await newCharacter(a.repo);
    await a.sync.flush();
    const b = setup();
    b.server.saves = a.server.saves;
    await b.sync.reconcile();
    const sb = await b.repo.load('c1');
    await b.repo.transact('c1', sb!.profile.revision, (x) => applyAction(x, { type: 'buy', kind: 'item', id: 'dress_purple' }, content, ctx()));
    await b.sync.flush();
    const sa = await a.repo.load('c1');
    await a.repo.transact('c1', sa!.profile.revision, (x) => applyAction(x, { type: 'buy', kind: 'item', id: 'dress_red' }, content, ctx()));
    await a.sync.reconcile();

    // 选「用本地覆盖云端」
    const before = a.server.putCalls.length;
    await a.sync.resolveConflict('c1', 'local');
    const call = a.server.putCalls[before];
    expect(call).toMatchObject({ id: 'c1', expected: 2, reason: 'overwrite' });
    expect((await a.repo.getSync('c1')).conflict).toBeNull();
    expect(a.server.saves.get('c1')!.bundle.profiles[0].inventory.ownedItems).toContain('dress_red');
    expect(a.server.saves.get('c1')!.revision).toBe(3);

    // 再造一次冲突，这次选「采用云端」：设备 B 先对账拿到最新版本，再玩一步并上传
    await b.sync.reconcile();
    const s2 = await b.repo.load('c1');
    await b.repo.transact('c1', s2!.profile.revision, (x) => applyAction(x, { type: 'buy', kind: 'item', id: 'lips_purple' }, content, ctx()));
    await b.sync.flush();
    const s3 = await a.repo.load('c1');
    await a.repo.transact('c1', s3!.profile.revision, (x) => applyAction(x, { type: 'visit', scene: 'salon' }, content, ctx()));
    await a.sync.reconcile();
    expect((await a.repo.getSync('c1')).conflict).not.toBeNull();
    await a.sync.resolveConflict('c1', 'cloud');
    expect((await a.repo.load('c1'))?.inventory.ownedItems).toContain('lips_purple');
    expect((await a.repo.getSync('c1')).conflict).toBeNull();
    // 本地那份（去过美妆间）留在本机的冲突副本里
    const copy = await a.sync.conflictCopy('c1');
    expect(copy?.profiles[0].progress.visited).toHaveProperty('salon');
  });

  it('云端删掉了角色：本地干净的副本直接删掉；有未上传改动的标成「云端已删除」的冲突', async () => {
    const a = setup();
    await newCharacter(a.repo);
    await newCharacter(a.repo, 'c2');
    await a.sync.flush();
    await a.sync.deleteCharacter('c1');
    expect(a.server.deleteCalls[0]).toMatchObject({ id: 'c1', expected: 1 });
    expect(await a.repo.load('c1')).toBeNull();

    const b = setup();
    b.server.saves = a.server.saves;
    await b.sync.reconcile();
    expect((await b.repo.listProfiles()).map((p) => p.characterId)).toEqual(['c2']); // 旧缓存不会让已删除的角色复活

    // 设备 A 上 c2 有没传上去的改动，而云端已经被删了
    const s2 = await a.repo.load('c2');
    await a.repo.transact('c2', s2!.profile.revision, (x) => applyAction(x, { type: 'visit', scene: 'town' }, content, ctx()));
    a.server.saves.get('c2')!.deleted = true;
    a.server.saves.get('c2')!.revision += 1;
    await a.sync.reconcile();
    expect((await a.repo.getSync('c2')).conflict).toMatchObject({ deleted: true });
    expect(await a.repo.load('c2')).not.toBeNull();
  });

  it('断网时删除角色：本地先删并记下待办；恢复联网后补删', async () => {
    const { repo, server, account, sync } = setup();
    await newCharacter(repo);
    await sync.flush();
    account.status = 'offline';
    expect(await sync.deleteCharacter('c1')).toBe('deleted');
    expect(await repo.load('c1')).toBeNull();
    expect((await repo.getOutbox()).deletes).toEqual([expect.objectContaining({ characterId: 'c1', expectedServerRevision: 1 })]);
    expect(server.saves.get('c1')!.deleted).toBe(false);

    account.status = 'online';
    await sync.flush();
    expect(server.deleteCalls[0]).toMatchObject({ id: 'c1', expected: 1 });
    expect(server.saves.get('c1')!.deleted).toBe(true);
    expect((await repo.getOutbox()).deletes).toEqual([]);
  });

  it('从没上传过的角色直接删本地，不发请求', async () => {
    const { repo, server, sync } = setup();
    await newCharacter(repo);
    expect(await sync.deleteCharacter('c1')).toBe('deleted');
    expect(server.deleteCalls).toHaveLength(0);
    expect(await repo.load('c1')).toBeNull();
  });

  it('云端有更新的进度时删除会被拒绝，角色保留', async () => {
    const { repo, server, sync } = setup();
    const c1 = await newCharacter(repo);
    await sync.flush();
    server.saves.get('c1')!.revision = 5; // 别的设备又保存过
    expect(await sync.deleteCharacter('c1')).toBe('conflict');
    expect(await repo.load('c1')).not.toBeNull();
    expect(c1.profile.characterId).toBe('c1');
  });

  it('从云端的历史备份恢复：写回本地并标成干净', async () => {
    const { repo, server, sync } = setup();
    await newCharacter(repo);
    await sync.flush();
    const old = server.saves.get('c1')!.bundle;
    server.saves.set('backup1', { revision: 1, bundle: old, deleted: false });
    const s = await repo.load('c1');
    await repo.transact('c1', s!.profile.revision, (x) => applyAction(x, { type: 'buy', kind: 'item', id: 'dress_purple' }, content, ctx()));
    await sync.flush();
    expect((await repo.load('c1'))?.inventory.ownedItems).toContain('dress_purple');

    expect(await sync.restoreFromBackup('c1', 'backup1')).toBe(true);
    expect((await repo.load('c1'))?.inventory.ownedItems).not.toContain('dress_purple');
    const syncRecord = await repo.getSync('c1');
    expect(syncRecord.serverRevision).toBe(3);
    expect(syncRecord.dirtyRevision).toBe(syncRecord.ackedRevision);
  });
});
