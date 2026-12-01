/**
 * 本地备份与恢复（docs/9 §12.3、§13 任务 8）。
 * 备份是换设备、清缓存之前保住进度的唯一办法，所以：
 * - 导出再导入之后，角色要和原来一模一样：编号、昵称、外观、宠物、房间、金币、学习记录、设置；
 * - 不是备份的文件、太大的文件、角色不合法的文件整体拒绝，原存档不动；
 * - 导入时本机已有的角色默认跳过，家长明确选了覆盖才覆盖；
 * - 写入中途出错时整笔回滚。
 */
import { describe, expect, it } from 'vitest';
import type { AppRuntime } from '../../src/app/runtime';
import type { CharacterState } from '../../src/domain/model/state';
import { BACKUP_FORMAT, BACKUP_MAX_BYTES, BACKUP_VERSION, exportBackup, importBackup, parseBackup, type CharacterRecords } from '../../src/storage/backup';
import { loadCharacter } from '../../src/storage/character';
import { MemoryRepository } from '../../src/storage/memory';
import type { Repository, StoreName, StoreShapes } from '../../src/storage/repository';
import { dispatch, loadCatalog, makeCharacter, makeRuntime, must } from './helpers';

/** 一个存储里的全部角色（按正常读档的路径整理） */
async function charactersIn(repository: Repository): Promise<CharacterState[]> {
  const catalog = await loadCatalog();
  return repository.read(async (tx) => {
    const out: CharacterState[] = [];
    for (const profile of await tx.getAll('profiles')) {
      const state = await loadCharacter(tx, profile.id, catalog);
      if (state) out.push(state);
    }
    return out;
  });
}

/** 做一个玩了一会儿的角色，各个表里都有东西 */
async function playedCharacter(nickname = '小莓'): Promise<AppRuntime> {
  const runtime = await makeCharacter({ nickname });
  await must(dispatch(runtime, { type: 'SceneEntered', scene: 'home' }));
  await must(dispatch(runtime, { type: 'TrackTime', ms: 30_000 }));
  await must(dispatch(runtime, { type: 'SetOutfit', slot: 'dress', itemId: 'dress_blue' }));
  await must(dispatch(runtime, { type: 'UpdateSettings', patch: { restMinutes: 20, parentPin: '1234', curriculum: 'g1' } }));
  return runtime;
}

/** 备份文件的内容（走一遍真正的文件：序列化成字符串） */
async function fileOf(runtime: AppRuntime): Promise<string> {
  return JSON.stringify(await exportBackup(runtime.storage));
}

/** 按备份文件的格式拼一份文件（用来做各种坏文件） */
function backupText(characters: unknown[], overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: '2026-12-01T00:00:00.000Z', app: { schemaVersion: 1 }, characters, ...overrides });
}

describe('导出', () => {
  it('一份文件里有本机全部角色，每个角色一条记录，带格式和版本', async () => {
    const source = await playedCharacter('小莓');
    await must(source.createCharacter({ nickname: '小糖', look: null, pet: { kind: 'dog', name: '豆豆' } }));
    const backup = await exportBackup(source.storage);
    expect(backup.format).toBe(BACKUP_FORMAT);
    expect(backup.version).toBe(BACKUP_VERSION);
    expect(backup.app.schemaVersion).toBe(1);
    expect(backup.characters.map((record) => (record.profiles as { nickname: string }).nickname)).toEqual(['小莓', '小糖']);
    expect(Object.keys(backup.characters[0]!).sort()).toEqual(['challenges', 'inventory', 'learning', 'pets', 'profiles', 'progress', 'quests', 'rooms', 'settings']);
    expect(backup.characters[1]!.pets).toMatchObject({ kind: 'dog', name: '豆豆' });
  });

  it('导出日期是合法的时间', async () => {
    const source = await makeCharacter();
    const backup = await exportBackup(source.storage);
    expect(Number.isNaN(Date.parse(backup.exportedAt))).toBe(false);
  });

  it('导出只读不写', async () => {
    const source = await makeCharacter();
    const before = (await charactersIn(source.storage))[0];
    await exportBackup(source.storage);
    expect((await charactersIn(source.storage))[0]).toEqual(before);
  });
});

describe('导出再导入：角色原样回来', () => {
  it('导入到一台空的设备之后，和导出那一刻的角色一模一样', async () => {
    const source = await playedCharacter('小莓');
    const before = source.currentState!;
    const parsed = await must(parseBackup(await fileOf(source), await loadCatalog()));
    const target = new MemoryRepository();
    const outcome = await must(importBackup(target, parsed, { overwrite: true }));
    expect(outcome.imported).toHaveLength(1);
    expect(outcome.skipped).toEqual([]);
    const after = (await charactersIn(target))[0];
    expect(after).toEqual(before);
  });

  it('编号、昵称、外观、宠物、房间、金币、游戏时长、家长设置都在', async () => {
    const source = await playedCharacter('小莓');
    const before = source.currentState!;
    const parsed = await must(parseBackup(await fileOf(source), await loadCatalog()));
    const target = new MemoryRepository();
    await must(importBackup(target, parsed, { overwrite: true }));
    const after = (await charactersIn(target))[0]!;
    expect(after.profile.id, '编号不变，不是空的').toBe(before.profile.id);
    expect(before.profile.id).not.toBe('');
    expect(after.profile.nickname).toBe('小莓');
    expect(after.profile.look).toEqual(before.profile.look);
    expect(after.profile.look.outfit.dress).toBe('dress_blue');
    expect(after.profile.themeId).toBe(before.profile.themeId);
    expect(after.pet).toEqual(before.pet);
    expect(after.pet.name).toBe(before.pet.name);
    expect(after.room).toEqual(before.room);
    expect(after.room.furniture.length).toBeGreaterThan(0);
    expect(after.inventory).toEqual(before.inventory);
    expect(after.progress.playMs).toBe(30_000);
    expect(after.settings).toMatchObject({ restMinutes: 20, parentPin: '1234', curriculum: 'g1' });
    expect(after.quests).toEqual(before.quests);
  });

  it('同一份备份导入两台设备，得到的是同一个角色', async () => {
    const source = await playedCharacter('小莓');
    const parsed = await must(parseBackup(await fileOf(source), await loadCatalog()));
    const first = new MemoryRepository();
    const second = new MemoryRepository();
    await must(importBackup(first, parsed, { overwrite: true }));
    await must(importBackup(second, parsed, { overwrite: true }));
    expect((await charactersIn(second))[0]).toEqual((await charactersIn(first))[0]);
  });
});

describe('导入时本机已经有的角色', () => {
  it('默认跳过，本机这个角色的进度不动；家长选了覆盖才回到备份时的样子', async () => {
    const source = await playedCharacter('小莓');
    const catalog = await loadCatalog();
    const id = source.currentState!.profile.id;
    const parsed = await must(parseBackup(await fileOf(source), catalog));
    // 另一台设备之前导入过这份备份，并且往下玩了
    const other = new MemoryRepository();
    await must(importBackup(other, parsed, { overwrite: true }));
    const otherRuntime = await makeRuntime({ repository: other });
    await must(otherRuntime.selectCharacter(id));
    await must(dispatch(otherRuntime, { type: 'TrackTime', ms: 60_000 }));
    const progressed = otherRuntime.currentState!;
    expect(progressed.progress.playMs).toBe(90_000);

    const skipped = await must(importBackup(other, parsed, { overwrite: false }));
    expect(skipped.imported).toEqual([]);
    expect(skipped.skipped.map((state) => state.profile.id)).toEqual([id]);
    expect((await charactersIn(other))[0]).toEqual(progressed);

    const overwritten = await must(importBackup(other, parsed, { overwrite: true }));
    expect(overwritten.imported.map((state) => state.profile.id)).toEqual([id]);
    expect(overwritten.skipped).toEqual([]);
    expect((await charactersIn(other))[0]).toEqual(source.currentState);
  });

  it('本机已有的另一个角色不受影响', async () => {
    const source = await playedCharacter('小莓');
    const parsed = await must(parseBackup(await fileOf(source), await loadCatalog()));
    // 这台设备上是另一个孩子
    const device = await makeCharacter({ nickname: '小糖' });
    const localId = device.currentState!.profile.id;
    const outcome = await must(importBackup(device.storage, parsed, { overwrite: true }));
    expect(outcome.imported.map((state) => state.profile.nickname)).toEqual(['小莓']);
    const after = await charactersIn(device.storage);
    expect(after.map((state) => state.profile.nickname)).toEqual(expect.arrayContaining(['小莓', '小糖']));
    expect(after.find((state) => state.profile.id === localId)).toEqual(device.currentState);
  });
});

describe('不是合法备份的文件：整体拒绝', () => {
  it('不是 JSON', async () => {
    const catalog = await loadCatalog();
    const result = await parseBackup('{"format":', catalog);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toBe('备份文件不是有效的 JSON');
  });

  it('不是这个游戏的备份文件', async () => {
    const catalog = await loadCatalog();
    for (const text of ['你好', 'null', '[]', '{}', JSON.stringify({ format: 'someone-elses-save', version: 1, characters: [] })]) {
      const result = await parseBackup(text, catalog);
      expect(result.ok, text).toBe(false);
      if (!result.ok) expect(result.code).toBe('INVALID_INPUT');
    }
  });

  it('版本读不了、没有角色、角色太多', async () => {
    const catalog = await loadCatalog();
    const later = await parseBackup(backupText([{ profiles: { id: 'a' } }], { version: BACKUP_VERSION + 1 }), catalog);
    expect(later.ok).toBe(false);
    if (!later.ok) expect(later.message).toContain('读不了');
    const empty = await parseBackup(backupText([]), catalog);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.message).toBe('备份文件里没有角色');
    const tooMany = await parseBackup(backupText(Array.from({ length: 101 }, (_, index) => ({ profiles: { id: `c${index}` } }))), catalog);
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.code).toBe('LIMIT_EXCEEDED');
  });

  it('太大、嵌套太深、有太长的文字', async () => {
    const catalog = await loadCatalog();
    const tooBig = await parseBackup(backupText([{ profiles: { id: 'a' }, padding: ' '.repeat(BACKUP_MAX_BYTES) }]), catalog);
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.message).toBe('备份文件太大了');
    let deep: unknown = 0;
    for (let level = 0; level < 30; level++) deep = { next: deep };
    const nested = await parseBackup(backupText([{ profiles: { id: 'a' }, junk: deep }]), catalog);
    expect(nested.ok).toBe(false);
    if (!nested.ok) expect(nested.message).toBe('文件嵌套得太深');
    const longText = await parseBackup(backupText([{ profiles: { id: 'a' }, junk: 'x'.repeat(100_001) }]), catalog);
    expect(longText.ok).toBe(false);
    if (!longText.ok) expect(longText.message).toBe('文件里有太长的文字');
  });

  it('角色的编号不合法', async () => {
    const catalog = await loadCatalog();
    for (const id of ['', 'has space', '../etc', 'x'.repeat(65), 42, undefined]) {
      const result = await parseBackup(backupText([{ profiles: { id } }]), catalog);
      expect(result.ok, `编号 ${String(id)}`).toBe(false);
      if (!result.ok) expect(result.message).toBe('备份文件里有一个角色的编号不合法');
    }
  });

  it('同一个角色出现两次', async () => {
    const source = await playedCharacter('小莓');
    const file = await exportBackup(source.storage);
    const result = await parseBackup(backupText([file.characters[0], file.characters[0]]), await loadCatalog());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('出现了两次');
  });

  it('文件里有一个角色不合法：连同合法的那个一起拒绝，不会只导入一半', async () => {
    const source = await playedCharacter('小莓');
    const file = await exportBackup(source.storage);
    const broken: CharacterRecords = { ...file.characters[0]!, profiles: { ...(file.characters[0]!.profiles as object), id: 'not valid!' } };
    const result = await parseBackup(backupText([file.characters[0], broken]), await loadCatalog());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toBe('备份文件里有一个角色的编号不合法');
  });
});

describe('内容和备份的版本对不上时', () => {
  it('备份里有这个版本不认识的物品：导入不失败，物品记在兼容记录里，不凭空消失', async () => {
    const source = await playedCharacter('小莓');
    const file = await exportBackup(source.storage);
    // 存储里读出来的记录是冻结的，所以另拼一份文件
    const record = file.characters[0]!;
    const inventory = record.inventory as { ownedItems: string[]};
    const tampered = backupText([{ ...record, inventory: { ...inventory, ownedItems: [...inventory.ownedItems, 'item_from_a_newer_version'] } }]);
    const parsed = await must(parseBackup(tampered, await loadCatalog()));
    const state = parsed.states[0]!;
    expect(state.profile.nickname, '角色本身完好').toBe('小莓');
    expect(state.inventory.ownedItems).not.toContain('item_from_a_newer_version');
    expect(state.progress.unknownItemIds).toContain('item_from_a_newer_version');
    // 再导出一轮也不会丢
    const target = new MemoryRepository();
    await must(importBackup(target, parsed, { overwrite: true }));
    expect((await charactersIn(target))[0]!.progress.unknownItemIds).toContain('item_from_a_newer_version');
  });
});

describe('写入出错', () => {
  it('中途失败：返回 STORAGE 并说明原存档没改动，本机原有的角色确实一点没变', async () => {
    const source = await playedCharacter('小莓');
    const parsed = await must(parseBackup(await fileOf(source), await loadCatalog()));
    const device = await makeCharacter({ nickname: '小糖' });
    const before = await charactersIn(device.storage);
    // 写到第三张表的时候磁盘满了
    const flaky: Repository = {
      persistent: device.storage.persistent,
      read: (fn) => device.storage.read(fn),
      write: (fn) =>
        device.storage.write((tx) =>
          fn({
            get: <S extends StoreName>(store: S, key: string) => tx.get(store, key),
            getAll: <S extends StoreName>(store: S) => tx.getAll(store),
            delete: (store, key) => tx.delete(store, key),
            put: async <S extends StoreName>(store: S, key: string, value: StoreShapes[S]) => {
              if (store === 'progress') throw new Error('磁盘满了');
              await tx.put(store, key, value);
            },
          }),
        ),
    };
    const result = await importBackup(flaky, parsed, { overwrite: true });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('STORAGE');
      expect(result.message).toContain('原来的存档没有改动');
      expect(result.message).toContain('磁盘满了');
    }
    expect(await charactersIn(device.storage)).toEqual(before);
  });
});
