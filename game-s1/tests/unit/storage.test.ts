import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DB_NAME, StorageError, openDatabase } from '../../src/storage/db';
import { IdbRepository, MemoryRepository, RevisionConflictError, openRepository, type Repository } from '../../src/storage/repository';
import { RuleError, type SaveData } from '../../src/core/types';
import { applyAction, createNewSave } from '../../src/core/rules';
import { freshSave, loadContent, NOW, photoFixture, snapshot } from '../helpers';

const content = loadContent();

async function deleteDb(): Promise<void> {
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

async function newIdb(): Promise<Repository> {
  await deleteDb();
  const { IdbRepository } = await import('../../src/storage/repository');
  return new IdbRepository(await openDatabase(), content);
}

const ctx = () => ({ now: NOW, journal: [] as never[] });
const PNG_BYTES = [137, 80, 78, 71, 1, 2, 3];

describe('IndexedDB 仓库', () => {
  let repo: Repository;
  beforeEach(async () => {
    repo = await newIdb();
  });

  it('创建 → 读取 → 提交，数据完整往返，revision 递增', async () => {
    const save = createNewSave(
      { characterId: 'c1', nickname: '小莓', appearance: { skin: 'honey', eyes: 'blue' }, outfit: { dress: 'dress_blue' }, themeId: 'garden', petKind: 'dog', petName: '豆豆' },
      content,
      NOW,
    );
    await repo.create(save);
    const loaded = await repo.load('c1');
    expect(loaded?.profile.nickname).toBe('小莓');
    expect(loaded?.profile.appearance).toEqual({ skin: 'honey', eyes: 'blue' });
    expect(loaded?.profile.outfit.dress).toBe('dress_blue');
    expect(loaded?.pet.name).toBe('豆豆');
    expect(loaded?.rooms.map((r) => r.themeId).sort()).toEqual(['garden', 'strawberry']);
    expect(loaded?.profile.revision).toBe(1);

    const { result, save: committed } = await repo.transact('c1', 1, (s) => {
      applyAction(s, { type: 'buy', kind: 'item', id: 'dress_purple' }, content, ctx());
      return s.inventory.coins;
    });
    expect(result).toBe(10);
    expect(committed.profile.revision).toBe(2);
    expect((await repo.load('c1'))?.inventory.coins).toBe(10);
    expect((await repo.load('c1'))?.profile.revision).toBe(2);
    await expect(repo.create(save)).rejects.toMatchObject({ code: 'EXISTS' });
    await expect(repo.transact('ghost', 0, () => 1)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('规则抛错时整体回滚：数据和 revision 都不变（购买原子性）', async () => {
    await repo.create(freshSave(content, 'c1'));
    const before = snapshot((await repo.load('c1'))!);

    await expect(
      repo.transact('c1', 1, (s) => {
        applyAction(s, { type: 'buy', kind: 'item', id: 'dress_purple' }, content, ctx()); // 先成功扣钱
        applyAction(s, { type: 'buy', kind: 'item', id: 'dress_red' }, content, ctx()); // 余额不足 → 抛错
        return 'never';
      }),
    ).rejects.toBeInstanceOf(RuleError);

    const after = await repo.load('c1');
    expect(snapshot(after!)).toBe(before);
    expect(after!.profile.revision).toBe(1);
    expect(after!.inventory.ownedItems).not.toContain('dress_purple');
  });

  it('负余额在存储层也无法出现', async () => {
    await repo.create(freshSave(content, 'c1'));
    await expect(
      repo.transact('c1', 1, (s) => {
        s.inventory.coins = -5;
        applyAction(s, { type: 'buy', kind: 'item', id: 'dress_purple' }, content, ctx());
      }),
    ).rejects.toBeInstanceOf(RuleError);
    expect((await repo.load('c1'))!.inventory.coins).toBe(25);
  });

  it('写入失败（空间不足）时报告存储错误，原数据保持可用', async () => {
    await repo.create(freshSave(content, 'c1'));
    const originalPut = IDBObjectStore.prototype.put;
    let calls = 0;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
      calls++;
      if (this.name === 'inventory') throw new DOMException('quota', 'QuotaExceededError');
      return originalPut.apply(this, args);
    } as IDBObjectStore['put'];
    try {
      const attempt = repo.transact('c1', 1, (s) => {
        applyAction(s, { type: 'buy', kind: 'item', id: 'dress_purple' }, content, ctx());
      });
      await expect(attempt).rejects.toSatisfy((e: unknown) => e instanceof StorageError && e.code === 'QUOTA');
      await expect(attempt).rejects.toThrow(/存储空间/);
    } finally {
      IDBObjectStore.prototype.put = originalPut;
    }
    expect(calls).toBeGreaterThan(0);
    const after = await repo.load('c1');
    expect(after!.inventory.coins).toBe(25);
    expect(after!.profile.revision).toBe(1);
    expect(after!.inventory.ownedItems).not.toContain('dress_purple');
  });

  it('revision 不一致时拒绝写入（多页签保护）', async () => {
    await repo.create(freshSave(content, 'c1'));
    await expect(repo.transact('c1', 99, () => 1)).rejects.toBeInstanceOf(RevisionConflictError);
    // 模拟两个页签：页签 A 先写了一次，页签 B 仍拿着旧的 revision 提交 → 被拒绝
    const tabB = repo;
    await repo.transact('c1', 1, (s) => {
      s.inventory.coins += 1;
    });
    await expect(tabB.transact('c1', 1, () => 1)).rejects.toBeInstanceOf(RevisionConflictError);
    expect((await repo.load('c1'))!.inventory.coins).toBe(26);
    // 页签 B 重新读取后即可继续
    const fresh = (await tabB.load('c1'))!;
    await tabB.transact('c1', fresh.profile.revision, (s) => {
      s.inventory.coins += 1;
    });
    expect((await repo.load('c1'))!.inventory.coins).toBe(27);
  });

  it('同一数据库里的角色彼此隔离', async () => {
    await repo.create(freshSave(content, 'a'));
    await repo.create(freshSave(content, 'b'));
    await repo.transact('a', 1, (s) => {
      applyAction(s, { type: 'buy', kind: 'item', id: 'dress_purple' }, content, ctx());
      applyAction(s, { type: 'setOutfit', subject: 'self', outfit: { ...s.profile.outfit, dress: 'dress_blue' } }, content, ctx());
    });
    await repo.transact('b', 1, (s) => {
      applyAction(s, { type: 'event', event: { type: 'find', discovery: 'd_town_tree' } }, content, ctx());
    });
    const a = (await repo.load('a'))!;
    const b = (await repo.load('b'))!;
    expect(a.inventory.coins).toBe(10);
    expect(b.inventory.coins).toBe(27);
    expect(a.profile.outfit.dress).toBe('dress_blue');
    expect(b.profile.outfit.dress).toBe('dress_pink');
    expect(b.progress.discovered).toEqual(['d_town_tree']);
    expect(a.progress.discovered).toEqual([]);
    expect((await repo.listProfiles()).map((p) => p.characterId).sort()).toEqual(['a', 'b']);
  });

  it('删除角色会清掉它在所有集合里的记录，不影响其它角色和 meta', async () => {
    await repo.create(freshSave(content, 'a'));
    await repo.create(freshSave(content, 'b'));
    await repo.transact('a', 1, (s) => {
      applyAction(s, { type: 'savePhoto', photo: photoFixture(s) }, content, ctx());
      applyAction(s, { type: 'startQuest', templateId: 'wish_dress_one', seed: 'w' }, content, ctx());
    });
    await repo.setMeta('parentPin', { pin: '1234' });
    await repo.deleteProfile('a');
    expect(await repo.load('a')).toBeNull();
    expect((await repo.load('b'))?.profile.nickname).toBeTruthy();
    expect((await repo.listProfiles()).map((p) => p.characterId)).toEqual(['b']);
    expect(await repo.getMeta('parentPin')).toEqual({ pin: '1234' });
    await repo.create(freshSave(content, 'a')); // 可以重新建同 ID 的角色
    expect((await repo.load('a'))?.quests).toHaveLength(1);
  });

  it('照片 Blob 能原样存取；删除照片后记录一并移除', async () => {
    await repo.create(freshSave(content, 'a'));
    const png = new Blob([new Uint8Array(PNG_BYTES)], { type: 'image/png' });
    await repo.transact('a', 1, (s) => {
      applyAction(s, { type: 'savePhoto', photo: { ...photoFixture(s), photoId: 'ph1', png } }, content, ctx());
    });
    const loaded = (await repo.load('a'))!;
    expect(loaded.album).toHaveLength(1);
    expect(loaded.album[0].png?.size).toBe(PNG_BYTES.length);
    expect([...new Uint8Array(await loaded.album[0].png!.arrayBuffer())]).toEqual(PNG_BYTES);
    await repo.transact('a', 2, (s) => {
      applyAction(s, { type: 'deletePhoto', photoId: 'ph1' }, content, ctx());
    });
    expect((await repo.load('a'))!.album).toHaveLength(0);
    // 底层集合里也不留孤儿记录
    const db = (repo as unknown as { db: IDBDatabase }).db;
    const count = await new Promise<number>((resolve) => {
      const rq = db.transaction('album', 'readonly').objectStore('album').count();
      rq.onsuccess = () => resolve(rq.result as number);
    });
    expect(count).toBe(0);
  });

  it('writeMany：add 模式遇到同 ID 报错且不写入，replace 模式覆盖', async () => {
    await repo.create(freshSave(content, 'a'));
    await expect(repo.writeMany([freshSave(content, 'a')], { replace: false })).rejects.toBeInstanceOf(StorageError);
    expect((await repo.listProfiles()).length).toBe(1);
    const replacement = freshSave(content, 'a');
    replacement.inventory.coins = 999;
    await repo.writeMany([replacement, freshSave(content, 'c')], { replace: true });
    expect((await repo.load('a'))!.inventory.coins).toBe(999);
    expect((await repo.listProfiles()).length).toBe(2);
  });

  it('任务进行中「关掉页面再打开」后可以继续完成（任务重载恢复）', async () => {
    await repo.create(freshSave(content, 'a'));
    await repo.transact('a', 1, (s) => {
      applyAction(s, { type: 'startQuest', templateId: 'wish_full_look', seed: 'resume' }, content, ctx());
    });
    // 相当于关掉页面重新打开：同一个数据库上的另一个仓库实例
    const { IdbRepository } = await import('../../src/storage/repository');
    const reopened: Repository = new IdbRepository(await openDatabase(), content);
    const loaded = await reopened.load('a');
    // 顺序是固定的：故事在前、心愿在后（记录按随机 id 存在 IndexedDB 里，读出来必须恢复成固定顺序）
    expect(loaded?.quests.map((q) => q.templateId)).toEqual(['story_new_home', 'wish_full_look']);
    const { result } = await reopened.transact('a', loaded!.profile.revision, (s) => {
      const q = s.quests.find((x) => x.templateId === 'wish_full_look')!;
      const outfit: Record<string, string> = { ...content.npcs.get(q.npc)!.look.outfit };
      let changed = 0;
      for (const [key, id] of Object.entries(q.params)) {
        if (key === 'npc') continue;
        const item = content.item(id)!;
        if (outfit[item.slot] !== id) changed++;
        outfit[item.slot] = id;
      }
      applyAction(s, { type: 'setOutfit', subject: q.npc, outfit: outfit as never }, content, ctx());
      return { changed, left: s.quests.filter((x) => x.kind === 'wish').length };
    });
    expect(result.changed).toBeGreaterThan(0);
    expect(result.left).toBe(0);
    expect((await reopened.load('a'))!.progress.metrics.wishes).toBe(1);
  });

  it('记录带随机 id 存入 IndexedDB，重新读取后任务和照片的顺序仍然固定', async () => {
    // 让越晚生成的记录 id 越靠前：读取时如果不排序，顺序就会和保存时相反
    let digit = 36;
    const spy = vi.spyOn(Math, 'random').mockImplementation(() => (digit -= 1) / 36 + 0.5 / 36);
    try {
      const save = freshSave(content, 'a');
      await repo.create(save);
      let revision = 1;
      const commit = async (fn: (s: SaveData) => void) => {
        const { save: committed } = await repo.transact('a', revision, (s) => {
          fn(s);
          return s;
        });
        revision = committed.profile.revision;
      };
      await commit((s) => applyAction(s, { type: 'startQuest', templateId: 'wish_full_look', seed: 'order' }, content, { now: NOW + 1, journal: [] }));
      await commit((s) => applyAction(s, { type: 'savePhoto', photo: { ...photoFixture(s), photoId: 'p_z' } }, content, { now: NOW + 2, journal: [] }));
      await commit((s) => applyAction(s, { type: 'startQuest', templateId: 'wish_dress_one', seed: 'order' }, content, { now: NOW + 3, journal: [] }));
      await commit((s) => applyAction(s, { type: 'savePhoto', photo: { ...photoFixture(s), photoId: 'p_a' } }, content, { now: NOW + 4, journal: [] }));

      const reopened: Repository = new IdbRepository(await openDatabase(), content);
      const loaded = (await reopened.load('a'))!;
      // 故事在前、心愿按接下的先后；照片按拍摄时间从早到晚
      expect(loaded.quests.map((q) => q.templateId)).toEqual(['story_new_home', 'wish_full_look', 'wish_dress_one']);
      expect(loaded.album.map((a) => a.photoId)).toEqual(['p_z', 'p_a']);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('临时试玩（内存仓库）', () => {
  it('接口行为与 IndexedDB 仓库一致：回滚、revision、隔离', async () => {
    const repo = new MemoryRepository(content);
    expect(repo.kind).toBe('memory');
    await repo.create(freshSave(content, 'a'));
    await repo.create(freshSave(content, 'b'));
    const before = snapshot((await repo.load('a'))!);
    await expect(
      repo.transact('a', 1, (s) => {
        s.inventory.coins = 0;
        applyAction(s, { type: 'buy', kind: 'item', id: 'dress_purple' }, content, ctx());
      }),
    ).rejects.toBeInstanceOf(RuleError);
    expect(snapshot((await repo.load('a'))!)).toBe(before);
    await expect(repo.transact('a', 5, () => 1)).rejects.toBeInstanceOf(RevisionConflictError);
    await repo.transact('a', 1, (s) => {
      s.inventory.coins = 50;
    });
    expect((await repo.load('a'))!.inventory.coins).toBe(50);
    expect((await repo.load('b'))!.inventory.coins).toBe(25);
    expect(await repo.storageInfo()).toBeNull();
    expect(await repo.requestPersistence()).toBe('unsupported');
    await repo.deleteProfile('a');
    expect(await repo.load('a')).toBeNull();
  });

  it('IndexedDB 不可用时自动降级到临时试玩并给出原因', async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    (globalThis as { indexedDB?: unknown }).indexedDB = undefined;
    try {
      const { repo, problem } = await openRepository(content);
      expect(repo.kind).toBe('memory');
      expect(problem).toMatch(/本地存储/);
      await repo.create(freshSave(content, 'a'));
      expect(await repo.load('a')).toBeTruthy();
      await repo.close();
    } finally {
      if (original) Object.defineProperty(globalThis, 'indexedDB', original);
    }
    const normal = await openRepository(content);
    expect(normal.problem).toBeNull();
    expect(normal.repo.kind).toBe('idb');
    await normal.repo.close();
  });
});
