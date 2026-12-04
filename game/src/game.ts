/**
 * Game：把内容、存储、规则、音频串起来的应用对象。
 * 场景只通过 commit()/do() 改动存档，不直接碰仓库，也不自己发奖励。
 */
import { loadContentFromNetwork, type Content } from './core/content';
import { applyAction, createNewSave, type NewProfileInput } from './core/rules';
import type { Action, GameEvent, JournalEntry, RuleContext, SaveData, SceneId } from './core/types';
import { RuleError } from './core/types';
import { openRepository, RevisionConflictError, type ProfileSummary, type Repository } from './storage/repository';
import { TabLock, type LockState } from './storage/lock';
import { LS_CURRENT_PROFILE, writeLocal } from './storage/db';
import { navigate, reroute } from './ui/router';
import { toast } from './ui/feedback';
import { AudioEngine } from './ui/audio';
import { VoiceEngine } from './ui/voice';

export interface GameHooks {
  /** 一次提交里新增的奖励 / 贴纸 / 里程碑，由界面统一展示 */
  journal: (entries: JournalEntry[]) => void;
  conflict: () => void;
  storageError: (error: Error) => void;
  /** 家长在家长中心换声音：先把新声音包下载好再切换；返回 false 表示没下载成功，保留原来的声音 */
  prepareVoice?: (voiceId: string) => Promise<boolean>;
}

export type OpenResult = { ok: true } | { ok: false; reason: 'busy' | 'missing' };

export class Game {
  content!: Content;
  repo!: Repository;
  /** 不为空表示 IndexedDB 打不开，正在「临时试玩」（内存存档，关闭页面即丢失） */
  storageProblem: string | null = null;
  save: SaveData | null = null;
  lock = new TabLock();
  lockState: LockState = 'unsupported';
  audio = new AudioEngine();
  voice = new VoiceEngine();
  base = '';
  hooks: GameHooks = { journal: () => undefined, conflict: () => undefined, storageError: () => undefined };
  private listeners = new Set<() => void>();
  private queue: Promise<unknown> = Promise.resolve();

  async init(onProgress?: (done: number, total: number) => void): Promise<void> {
    // 站点根目录或子路径（如 /xiaowang/）都从这里解析，不写死域名
    this.base = new URL('.', window.location.href).href;
    this.content = await loadContentFromNetwork(this.base, onProgress);
    const opened = await openRepository(this.content);
    this.repo = opened.repo;
    this.storageProblem = opened.problem;
    this.voice.setBase(this.base);
  }

  get s(): SaveData {
    if (!this.save) throw new Error('NO_PROFILE');
    return this.save;
  }

  get hasProfile(): boolean {
    return this.save !== null;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify(): void {
    for (const fn of [...this.listeners]) {
      if (this.listeners.has(fn)) fn();
    }
  }

  /** 重新读取当前角色（多页签冲突、页面重新可见时） */
  async refresh(): Promise<void> {
    if (!this.save) return;
    const fresh = await this.repo.load(this.save.profile.characterId);
    if (!fresh) {
      this.save = null;
      this.notify();
      return;
    }
    this.save = fresh;
    this.applySettings();
    this.notify();
  }

  listProfiles(): Promise<ProfileSummary[]> {
    return this.repo.listProfiles();
  }

  async openProfile(characterId: string): Promise<OpenResult> {
    const previous = this.save?.profile.characterId;
    const state = await this.lock.acquire(`dreamtown:${characterId}`);
    this.lockState = state;
    if (state === 'busy') return { ok: false, reason: 'busy' };
    const save = await this.repo.load(characterId);
    if (!save) {
      this.lock.release(`dreamtown:${characterId}`);
      return { ok: false, reason: 'missing' };
    }
    // 在家长中心直接切换到另一个角色：放开上一个角色的页签锁，别的窗口才能打开它
    if (previous && previous !== characterId) this.lock.release(`dreamtown:${previous}`);
    this.save = save;
    writeLocal(LS_CURRENT_PROFILE, characterId);
    this.applySettings();
    this.notify();
    return { ok: true };
  }

  /**
   * 关闭当前角色。这里不通知订阅者：场景还挂在页面上，它们一读到「没有角色」就会出错；
   * 调用方紧接着会卸载场景、换成别的页面。
   */
  async closeProfile(): Promise<void> {
    this.save = null;
    this.lock.releaseAll();
  }

  /** 创建正式角色：确认后才调用。角色档达到上限时返回 null */
  async createProfile(input: NewProfileInput): Promise<OpenResult | null> {
    const list = await this.repo.listProfiles();
    if (list.length >= this.content.raw.economy.maxProfiles) {
      toast(`最多只能有 ${this.content.raw.economy.maxProfiles} 个角色存档哦`, 'gentle');
      return null;
    }
    const save = createNewSave(input, this.content);
    try {
      await this.repo.create(save);
    } catch (e) {
      this.hooks.storageError(e instanceof Error ? e : new Error(String(e)));
      return null;
    }
    return this.openProfile(input.characterId);
  }

  /**
   * 提交一次改动。fn 在存储事务里执行：成功才落盘；抛错则整体回滚并提示。
   * 多次提交严格排队，快速连点不会互相覆盖。
   */
  commit<T>(fn: (save: SaveData, content: Content, ctx: RuleContext) => T): Promise<T | null> {
    const run = async (): Promise<T | null> => {
      const current = this.save;
      if (!current) return null;
      const ctx: RuleContext = { now: Date.now(), journal: [] };
      try {
        const { result, save } = await this.repo.transact(current.profile.characterId, current.profile.revision, (s) => fn(s, this.content, ctx));
        this.save = save;
        this.applySettings();
        this.notify();
        if (ctx.journal.length) this.hooks.journal(ctx.journal);
        return result;
      } catch (e) {
        this.handleError(e);
        return null;
      }
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** 应用一个动作；返回是否成功保存 */
  async do(action: Action): Promise<boolean> {
    return (await this.commit((save, content, ctx) => applyAction(save, action, content, ctx))) !== null;
  }

  async emit(event: GameEvent): Promise<boolean> {
    return this.do({ type: 'event', event });
  }

  private handleError(e: unknown): void {
    if (e instanceof RuleError) {
      toast(e.message, 'gentle');
      this.audio.gentle();
      return;
    }
    if (e instanceof RevisionConflictError) {
      void this.refresh().then(() => this.hooks.conflict());
      return;
    }
    this.hooks.storageError(e instanceof Error ? e : new Error(String(e)));
  }

  applySettings(): void {
    if (!this.save) return;
    const st = this.save.settings;
    this.audio.configure({ sound: st.sound, bgm: st.bgm });
    this.voice.configure({ voice: st.voice, voiceEn: st.voiceEn, voiceFallback: st.voiceFallback });
    document.documentElement.dataset.motion = st.motion ? 'on' : 'off';
    document.documentElement.dataset.sound = st.sound ? 'on' : 'off';
  }

  isUnlocked(scene: SceneId): boolean {
    return this.content.sceneUnlocked(scene, this.s.progress.unlocks).ok;
  }

  go(path: string): void {
    this.voice.stop();
    navigate(path);
  }

  /** 重新走一遍当前地址的路由（例如另一个窗口关掉之后重试） */
  reroute(): void {
    reroute();
  }

  goScene(scene: SceneId): void {
    if (!this.isUnlocked(scene)) {
      toast(this.content.sceneUnlocked(scene, this.s.progress.unlocks).hint, 'gentle');
      return;
    }
    this.voice.stop();
    navigate(scene);
  }

  /**
   * 朗读一段英文：家长选的声音包里有这一段（单词、物品名、句子，或能拼出来的动态句子）就用它，
   * 否则按设置退回设备自带的语音。voiceId 用来临时换一套声音（家长中心的「试听」），不传 = 设置里选的。
   */
  speakEn(text: string, voiceId?: string): void {
    this.voice.speak(text, 'en-US', { content: this.content, voiceId });
  }

  speakPrompt(text: string, playback?: { started: () => void; failed: () => void }): void {
    if (!playback && !this.save?.settings.actionVoice) return;
    this.voice.speak(text, 'en-US', { content: this.content, playback });
  }

  /** 家长中心「试听」：用指定的声音读一个示例单词（'system' = 设备自带语音） */
  previewVoice(voiceId: string): void {
    this.voice.stop();
    const sample = this.content.voice(voiceId)?.sample ?? this.content.raw.skills.words[0]?.en ?? 'hello';
    this.speakEn(sample, voiceId);
  }

  private lastActionVoice = { text: '', at: 0 };

  speakAction(text: string): void {
    if (!this.save?.settings.actionVoice) return;
    const now = Date.now();
    if (text === this.lastActionVoice.text && now - this.lastActionVoice.at < 500) return;
    this.lastActionVoice = { text, at: now };
    this.voice.speak(text, 'en-US', { content: this.content, action: true });
  }

  narrateZh(text: string): void {
    if (this.save?.settings.chineseNarration) this.speakZh(text);
  }

  speakZh(text: string): void {
    this.voice.speak(text, 'zh-CN');
  }
}
