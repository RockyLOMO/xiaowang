/**
 * 应用运行时：整个游戏唯一的状态权威（不含任何 Phaser 代码，可以在 Node 里直接单测）。
 *
 * 职责：
 * - 打开存储、读入内容、选择角色；
 * - 把命令排成一队，逐条放进同一个读写事务里「读取 → 领域计算 → 写回」；
 * - 事务提交成功之后才发布新的只读快照、广播领域事件。
 *
 * 界面（Phaser 场景和 DOM）只能读 store 里的快照、调用 dispatch 提交命令。
 */
import { applyCommand } from '../domain/commands';
import type { Command, CommandOutcome, CommandReply } from '../domain/api';
import type { ContentCatalog } from '../domain/content/catalog';
import type { DomainEvent } from '../domain/events';
import { fail, ok, type Result } from '../domain/errors';
import { createCharacterState, type NewCharacterInput } from '../domain/model/defaults';
import type { CharacterState, Profile } from '../domain/model/state';
import { autoStartStories } from '../domain/story/engine';
import { buildCharacterView, offersForScenes } from '../domain/view';
import { MemoryRepository } from '../storage/memory';
import type { Repository } from '../storage/repository';
import { META_KEY, deleteCharacterRecords, listCharacters, loadCharacter, readMeta, saveCharacter } from '../storage/character';
import { Emitter } from './emitter';
import { INITIAL_SNAPSHOT, Store, type AppSnapshot, type CharacterSummary } from './store';

export type DomainEventMap = { [Key in DomainEvent['type']]: Extract<DomainEvent, { type: Key }> } & {
  StorageError: { type: 'StorageError'; message: string };
};

/** 新角色 ID：时间加随机串，由应用层生成（领域层不依赖时钟和随机源） */
function newCharacterId(now: number): string {
  return `c${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

const GLOBAL_QUEUE = '*';
const CHANNEL_NAME = 'xw-dreamtown-v2';

export class AppRuntime {
  readonly store = new Store<AppSnapshot>(INITIAL_SNAPSHOT);
  /** 命令提交成功之后才广播。界面用它做庆祝动画和提示，不能靠它改状态 */
  readonly events = new Emitter<DomainEventMap>();

  private repository: Repository = new MemoryRepository();
  private catalogValue: ContentCatalog | null = null;
  private queues = new Map<string, Promise<unknown>>();
  /** 某份委托的某一步，孩子是不是真的听到了声音（由音频播放的结果写入） */
  private heard = new Map<string, boolean>();
  private channel: BroadcastChannel | null = null;
  /** 最近一次提交后的完整状态，只给调试桥读 */
  private lastState: CharacterState | null = null;

  /** 测试或调试时固定的随机盐；正常运行时为 null */
  seedSalt: string | null = null;
  /** 时钟，测试里可以替换 */
  now: () => number = () => Date.now();

  get catalog(): ContentCatalog {
    if (!this.catalogValue) throw new Error('RUNTIME_NOT_READY');
    return this.catalogValue;
  }

  get ready(): boolean {
    return this.catalogValue !== null;
  }

  /** 最近一次提交后的完整角色状态。只读，不要修改 */
  get currentState(): CharacterState | null {
    return this.lastState;
  }

  /** 底层存储。只给家长中心的备份导出、导入用（它们直接读写全部角色，不经过命令）；别的地方不要用 */
  get storage(): Repository {
    return this.repository;
  }

  /** 是否真的写进了 IndexedDB；false 表示这次是临时试玩 */
  get persistent(): boolean {
    return this.repository.persistent;
  }

  /**
   * 启动：打开存储、读入内容、恢复上次的角色。
   * 存储打不开时退回内存，游戏照常能玩，但界面会提示这次不会保存。
   */
  async init(deps: { openRepository: () => Promise<Repository>; loadContent: () => Promise<ContentCatalog> }): Promise<Result<void>> {
    try {
      this.repository = await deps.openRepository();
    } catch {
      this.repository = new MemoryRepository();
    }
    try {
      this.catalogValue = await deps.loadContent();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.store.set({ ...this.store.get(), phase: 'ready', error: `内容读取失败：${message}` });
      return fail('STORAGE', `内容读取失败：${message}`);
    }
    await this.reloadCharacters();
    this.openChannel();
    const meta = await this.repository.read((tx) => tx.get('meta', META_KEY));
    const last = readMeta(meta).lastCharacterId;
    if (last && this.store.get().characters.some((character) => character.id === last)) {
      const selected = await this.selectCharacter(last);
      if (!selected.ok) this.publishReady(null);
    } else {
      this.publishReady(null);
    }
    return ok(undefined);
  }

  destroy(): void {
    this.channel?.close();
    this.channel = null;
  }

  /** 新建角色并选中它 */
  async createCharacter(input: Omit<NewCharacterInput, 'id'>): Promise<Result<Profile>> {
    const catalog = this.catalog;
    let created: CharacterState | null = null;
    const result = await this.run(GLOBAL_QUEUE, () =>
      this.repository.write(async (tx): Promise<Result<Profile>> => {
        const profiles = await listCharacters(tx);
        if (profiles.length >= catalog.economy.maxProfiles) return fail('LIMIT_EXCEEDED', `最多可以有 ${catalog.economy.maxProfiles} 个角色`);
        const id = newCharacterId(this.now());
        const state = autoStartStories(createCharacterState({ ...input, id }, catalog, this.now()), catalog);
        await saveCharacter(tx, null, state);
        const meta = readMeta(await tx.get('meta', META_KEY));
        await tx.put('meta', META_KEY, { key: META_KEY, value: { ...meta, lastCharacterId: id } });
        created = state;
        return ok(state.profile);
      }),
    );
    // 事务提交成功后才刷新角色列表和快照
    if (result.ok && created) {
      this.heard.clear();
      this.lastState = created;
      await this.reloadCharacters();
      this.publishReady(created);
      this.notifyOthers();
    }
    return result;
  }

  /** 切换到已有的角色 */
  async selectCharacter(id: string): Promise<Result<void>> {
    let selected: CharacterState | null = null;
    const result = await this.run(GLOBAL_QUEUE, async () => {
      const found = await this.repository.read(async (tx): Promise<CharacterState | null> => {
        const profile = await tx.get('profiles', id);
        return profile ? loadCharacter(tx, id, this.catalog) : null;
      });
      if (!found) return fail('CHARACTER_NOT_FOUND', '找不到这个角色');
      await this.repository.write(async (tx) => {
        const meta = readMeta(await tx.get('meta', META_KEY));
        await tx.put('meta', META_KEY, { key: META_KEY, value: { ...meta, lastCharacterId: id } });
      });
      selected = found;
      return ok(undefined);
    });
    if (result.ok && selected) {
      this.heard.clear();
      this.lastState = selected;
      this.publishReady(selected);
    }
    return result;
  }

  /** 删除一个角色及其全部记录（家长中心用） */
  async deleteCharacter(id: string): Promise<Result<void>> {
    const result = await this.run(GLOBAL_QUEUE, () =>
      this.repository.write(async (tx): Promise<Result<void>> => {
        const profile = await tx.get('profiles', id);
        if (!profile) return fail('CHARACTER_NOT_FOUND', '找不到这个角色');
        await deleteCharacterRecords(tx, id);
        return ok(undefined);
      }),
    );
    if (!result.ok) return result;
    await this.reloadCharacters();
    if (this.store.get().characterId === id) {
      this.lastState = null;
      this.heard.clear();
      this.publishReady(null);
    }
    this.notifyOthers();
    return result;
  }

  /**
   * 提交一条命令。同一个角色的命令严格按先后顺序执行；任何一条失败都不会留下半截改动。
   * 领域规则拒绝时返回带错误码的结果；存储本身出错时整笔回滚并广播 StorageError。
   */
  async dispatch(command: Command): Promise<Result<CommandReply>> {
    const id = this.store.get().characterId;
    if (!id) return fail('CHARACTER_NOT_FOUND', '还没有选择角色');
    let committed: CommandOutcome | null = null;
    try {
      const result = await this.run(id, () =>
        this.repository.write(async (tx): Promise<Result<CommandReply>> => {
          const previous = await loadCharacter(tx, id, this.catalog);
          if (!previous) return fail('CHARACTER_NOT_FOUND', '找不到这个角色');
          const outcome = applyCommand(previous, command, {
            catalog: this.catalog,
            now: this.now(),
            seedSalt: this.seedSalt,
            heardAudio: (instanceId, goalId) => this.heard.get(`${instanceId}/${goalId}`) === true,
          });
          if (!outcome.ok) return outcome;
          await saveCharacter(tx, previous, outcome.value.state);
          committed = outcome.value;
          return ok(outcome.value.reply);
        }),
      );
      if (committed) this.afterCommit(committed);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('[xiaowang] 事务没有提交', error);
      this.events.emit('StorageError', { type: 'StorageError', message });
      return fail('STORAGE', '保存失败，刚才的操作没有记下来。请检查浏览器是否允许这个站点保存数据。');
    }
  }

  /** 音频层回报：这份委托的这一步有没有真的播出声音 */
  markHeard(instanceId: string, goalId: string, heard: boolean): void {
    this.heard.set(`${instanceId}/${goalId}`, heard);
  }

  /** 别的标签页改了数据之后重新读取 */
  async refresh(): Promise<void> {
    const id = this.store.get().characterId;
    if (!id || !this.catalogValue) return;
    const state = await this.repository.read((tx) => loadCharacter(tx, id, this.catalog));
    if (state?.challenges.active?.id !== this.store.get().view?.challenge?.id) this.heard.clear();
    this.lastState = state;
    this.publishReady(state);
    await this.reloadCharacters();
  }

  // ───────────────────────── 内部 ─────────────────────────

  /** 把一个任务排进队列，逐个执行；有 Web Locks 时同时持有跨标签的锁，防止两个标签页同时改同一个角色 */
  private run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(key) ?? Promise.resolve();
    const current = previous
      .catch(() => undefined)
      .then((): Promise<T> => {
        const locks = typeof navigator !== 'undefined' && 'locks' in navigator ? navigator.locks : undefined;
        if (!locks) return task();
        // lib.dom 对泛型回调的返回类型推断会多包一层 Promise，这里按实际行为标注
        return locks.request(`xw-${CHANNEL_NAME}-${key}`, { mode: 'exclusive' }, async () => task()) as unknown as Promise<T>;
      });
    this.queues.set(key, current);
    const cleanup = (): void => {
      if (this.queues.get(key) === current) this.queues.delete(key);
    };
    current.then(cleanup, cleanup);
    return current;
  }

  /** 事务提交成功之后才做的事：换快照、广播事件、通知其它标签页 */
  private afterCommit(outcome: CommandOutcome): void {
    if (outcome.state.challenges.active?.id !== this.store.get().view?.challenge?.id) this.heard.clear();
    this.lastState = outcome.state;
    this.publishReady(outcome.state);
    for (const event of outcome.events) this.events.emit(event.type, event as never);
    this.notifyOthers();
  }

  private publishReady(state: CharacterState | null): void {
    this.store.set({
      ...this.store.get(),
      phase: 'ready',
      persistent: this.repository.persistent,
      characterId: state?.profile.id ?? null,
      view: state ? buildCharacterView(state, this.catalog) : null,
      offers: state ? offersForScenes(state, this.catalog, this.now()) : null,
      error: null,
    });
  }

  /** 重新读取角色列表（别的标签页新建或删除了角色、家长导入备份之后） */
  async reloadCharacters(): Promise<void> {
    const profiles = await this.repository.read((tx) => listCharacters(tx));
    const characters: CharacterSummary[] = profiles.map((profile) => ({ id: profile.id, nickname: profile.nickname, createdAt: profile.createdAt }));
    const snapshot = this.store.get();
    const same =
      snapshot.characters.length === characters.length &&
      characters.every((character, index) => {
        const known = snapshot.characters[index];
        return known !== undefined && known.id === character.id && known.nickname === character.nickname;
      });
    if (!same) this.store.set({ ...snapshot, characters });
  }

  /** 同一站点的其它标签页改了数据时，用 BroadcastChannel 通知这里重新读取 */
  private openChannel(): void {
    if (typeof BroadcastChannel === 'undefined' || this.channel) return;
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (event: MessageEvent<{ characterId: string | null } | null>) => {
      if (event.data && event.data.characterId === this.store.get().characterId) void this.refresh();
      else void this.reloadCharacters();
    };
    this.channel = channel;
  }

  private notifyOthers(): void {
    try {
      this.channel?.postMessage({ characterId: this.store.get().characterId });
    } catch {
      // 通道已关闭：不影响本页
    }
  }
}
