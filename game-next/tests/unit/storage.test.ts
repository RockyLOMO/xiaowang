/**
 * 存储层：事务的原子性、读档时的整理、存储出错时命令整体不生效。
 */
import { describe, expect, it } from 'vitest';
import type { Repository, StoreName, StoreShapes, WriteTx } from '../../src/storage/repository';
import { MemoryRepository } from '../../src/storage/memory';
import { META_KEY, loadCharacter, readMeta, saveCharacter } from '../../src/storage/character';
import { DEFAULT_LOOK } from '../../src/domain/model/look';
import { normalizeCharacterState } from '../../src/domain/model/defaults';
import { canPlace } from '../../src/domain/room/rules';
import type { CharacterState, Profile } from '../../src/domain/model/state';
import { makeCharacter, makeRuntime, must, refused, viewOf, loadCatalog } from './helpers';

function profileOf(id: string): Profile {
  return { id, nickname: `角色${id}`, createdAt: 1, look: DEFAULT_LOOK, themeId: 'strawberry' };
}

describe('内存存储的事务', () => {
  it('正常返回才提交；中途抛错整体回滚', async () => {
    const repository = new MemoryRepository();
    await repository.write(async (tx) => {
      await tx.put('profiles', 'a', profileOf('a'));
    });
    expect((await repository.read((tx) => tx.get('profiles', 'a')))?.id).toBe('a');
    await expect(
      repository.write(async (tx) => {
        await tx.put('profiles', 'b', profileOf('b'));
        await tx.delete('profiles', 'a');
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await repository.read((tx) => tx.get('profiles', 'b'))).toBeUndefined();
    expect((await repository.read((tx) => tx.get('profiles', 'a')))?.id).toBe('a');
    expect(repository.stats).toEqual({ commits: 1, rollbacks: 1 });
    expect(repository.persistent).toBe(false);
  });

  it('存进去的记录是冻结的：想就地修改会立刻报错，逼着代码走不可变更新', async () => {
    const repository = new MemoryRepository();
    const profile = profileOf('a');
    await repository.write((tx) => tx.put('profiles', 'a', profile));
    const stored = (await repository.read((tx) => tx.get('profiles', 'a')))!;
    expect(Object.isFrozen(stored)).toBe(true);
    expect(Object.isFrozen(stored.look.outfit)).toBe(true);
    expect(() => {
      stored.nickname = '改';
    }).toThrow(TypeError);
    // 传入的对象之后被改，不影响已经存进去的
    profile.nickname = '外面改了';
    expect((await repository.read((tx) => tx.get('profiles', 'a')))?.nickname).toBe('角色a');
  });

  it('saveCharacter 只写回引用变了的表', async () => {
    const catalog = await loadCatalog();
    const repository = new MemoryRepository();
    await repository.write(async (tx) => {
      await tx.put('profiles', 'a', profileOf('a'));
    });
    const state = (await repository.read((tx) => loadCharacter(tx, 'a', catalog)))!;
    const touched: StoreName[] = [];
    await repository.write(async (tx) => {
      const spy: WriteTx = {
        get: (store, key) => tx.get(store, key),
        getAll: (store) => tx.getAll(store),
        delete: (store, key) => tx.delete(store, key),
        put: async <S extends StoreName>(store: S, key: string, value: StoreShapes[S]) => {
          touched.push(store);
          await tx.put(store, key, value);
        },
      };
      const changed: CharacterState = { ...state, inventory: { ...state.inventory, coins: 99 } };
      await saveCharacter(spy, state, changed);
    });
    expect(touched).toEqual(['inventory']);
    expect(await repository.read((tx) => tx.getAll('profiles'))).toHaveLength(1);
  });

  it('元信息缺字段时给默认值', () => {
    expect(readMeta(undefined)).toEqual({ schemaVersion: 1, lastCharacterId: null });
    expect(readMeta({ key: META_KEY, value: { lastCharacterId: 'c1' } })).toEqual({ schemaVersion: 1, lastCharacterId: 'c1' });
    expect(readMeta({ key: META_KEY, value: 'garbage' }).lastCharacterId).toBeNull();
  });
});

describe('读档时的整理：存档被改坏也不会打不开', () => {
  it('全是空的、类型不对的，也能整理出一份合法的默认状态', async () => {
    const catalog = await loadCatalog();
    const base = normalizeCharacterState({ profile: { id: 'c1' } } as never, catalog);
    const state = normalizeCharacterState(
      {
        profile: { id: 'c1', nickname: 123, createdAt: 'x', look: 'nope' } as never,
        inventory: { coins: -50, stars: '9', ownedItems: 'a', furniture: [null, { furnitureId: 'nosuch' }, { instanceId: 'f_sofa', furnitureId: 'sofa' }] } as never,
        progress: { townXP: -1, challengeSequence: 3.7, closedThrough: 99, closedAfter: ['1', '2', 'x'], purchases: [null, { requestId: 'r' }], metrics: { orders: 2, bad: -1 } } as never,
        settings: { curriculum: 'x', restMinutes: 9999, tierCap: { en: 0 } } as never,
        learning: { 'math.count': 'nope', 'nosuch.family': { tier: 9 }, 'math.add20': { unlocked: 9, tier: 99, current: [null, { outcome: 'independent', fingerprint: 'f' }], counts: 'x' } } as never,
        room: { themeId: 'nosuch', furniture: 'nope' } as never,
        pet: 'nope' as never,
        quests: { stories: { story_nope: { status: 'weird' }, story_new_home: { status: 'done', stepIndex: 999 } }, wishes: ['nosuch', 'dress_pink', 'sofa'] } as never,
        challenges: { active: 'nope', closed: [null, { id: 'ch1' }] } as never,
      },
      catalog,
    );
    expect(state.profile.nickname).toBe('苏小莓');
    // 负数夹到 0（金币永远不为负）；不是数字才回到新角色的 25
    expect(state.inventory.coins).toBe(0);
    expect(normalizeCharacterState({ ...base, inventory: { ...base.inventory, coins: 'x' } } as never, catalog).inventory.coins).toBe(25);
    expect(state.inventory.furniture.map((entry) => entry.furnitureId)).toContain('sofa');
    // 不是整数的序号回到 0（水印跟着回到 0，不会出现「水位高于序号」的矛盾）
    expect(state.progress).toMatchObject({ townXP: 0, challengeSequence: 0, closedThrough: 0, closedAfter: [] });
    expect(state.progress.metrics).toEqual({ orders: 2 });
    expect(state.settings).toMatchObject({ curriculum: 'both', restMinutes: 180, tierCap: { en: 5, math: 5 } });
    expect(Object.keys(state.learning)).toEqual(['math.add20']);
    // 档位不是 1–5 的合法值：回到 D1，不替玩家「猜」一个档
    expect(state.learning['math.add20']).toMatchObject({ unlocked: 1, tier: 1, current: [{ outcome: 'independent', fingerprint: 'f' }] });
    expect(state.room.themeId).toBe('strawberry');
    expect(state.quests.stories.story_nope).toBeUndefined();
    expect(state.quests.stories.story_new_home).toMatchObject({ status: 'done', stepIndex: 4 });
    expect(state.quests.wishes).toEqual(['dress_pink', 'sofa']);
    expect(state.challenges).toEqual({ active: null, closed: [] });
    expect(state.pet.kind).toBe('cat');
    // 自动补上第一段故事之外、前置已经满足的故事
    expect(state.quests.stories.story_first_decor).toBeUndefined();
  });

  it('放不下、互相重叠的家具：先来的留在原地，后来的挪开；实在放不下的收回仓库', async () => {
    const catalog = await loadCatalog();
    const base = normalizeCharacterState({ profile: { id: 'c1' } } as never, catalog);
    const overlap = [
      { instanceId: 'f_bed', furnitureId: 'bed', x: 0, y: 2, rotation: 0 },
      { instanceId: 'f_sofa', furnitureId: 'sofa', x: 0, y: 2, rotation: 0 },
      { instanceId: 'f_table', furnitureId: 'table', x: 99, y: 99, rotation: 0 },
      { instanceId: 'f_rug', furnitureId: 'rug', x: 5, y: 0, rotation: 7 },
    ];
    const state = normalizeCharacterState(
      {
        ...base,
        inventory: { ...base.inventory, furniture: [...base.inventory.furniture, { instanceId: 'f_sofa', furnitureId: 'sofa' }] },
        room: { themeId: 'strawberry', furniture: overlap },
      } as never,
      catalog,
    );
    const byId = Object.fromEntries(state.room.furniture.map((item) => [item.instanceId, item]));
    expect(Object.keys(byId).sort()).toEqual(['f_bed', 'f_rug', 'f_sofa', 'f_table']);
    // 先来的床不动；沙发、桌子、地毯都被挪到合法的位置
    expect(byId.f_bed).toMatchObject({ x: 0, y: 2 });
    for (const item of state.room.furniture) {
      const def = catalog.furniture.get(item.furnitureId)!;
      expect(canPlace(catalog.furniture, state.room.furniture, def, item.x, item.y, item.rotation, item.instanceId), item.instanceId).toBe(true);
    }
  });
});

describe('存储出错时', () => {
  it('写一半失败：命令整体不生效，返回 STORAGE，并广播 StorageError', async () => {
    const inner = new MemoryRepository();
    // 角色建好之后再「弄坏」存储，否则连新建角色都会失败
    let failing = false;
    const broken: Repository = {
      persistent: inner.persistent,
      read: (fn) => inner.read(fn),
      write: (fn) =>
        inner.write((tx) =>
          fn({
            get: (store, key) => tx.get(store, key),
            getAll: (store) => tx.getAll(store),
            delete: (store, key) => tx.delete(store, key),
            put: async <S extends StoreName>(store: S, key: string, value: StoreShapes[S]) => {
              // 模拟配额用完：写到背包这一张表时失败
              if (failing && store === 'inventory') throw new Error('QuotaExceededError');
              await tx.put(store, key, value);
            },
          }),
        ),
    };
    const runtime = await makeCharacter({ repository: broken });
    failing = true;
    const errors: string[] = [];
    runtime.events.on('StorageError', (event) => errors.push(event.message));
    const result = await refused(runtime.dispatch({ type: 'BuyItem', requestId: 'r1', itemId: 'dress_purple' }));
    expect(result.code).toBe('STORAGE');
    expect(errors).toEqual(['QuotaExceededError']);
    // 钱包和购买记录都没有变
    expect(viewOf(runtime).coins).toBe(25);
    expect(runtime.currentState!.progress.purchases).toEqual([]);
    expect(runtime.currentState!.progress.metrics.bought).toBeUndefined();
    // 存储恢复后同一个请求可以重试，并且只扣一次
    const healthy = await makeRuntime({ repository: inner });
    await must(healthy.dispatch({ type: 'BuyItem', requestId: 'r1', itemId: 'dress_purple' }));
    expect(viewOf(healthy).coins).toBe(10);
  });
});
