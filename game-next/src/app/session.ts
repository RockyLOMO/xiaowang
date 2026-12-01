/**
 * 会话控制器：盯着当前进行中的委托，负责「该念哪一句」。
 *
 * - 进入新的一步（接单、上一步完成、提示后）时自动念一遍英文；
 * - 「重听」按钮再念一遍，重听不扣分；
 * - 每次播放的结果交给运行时记下来（这一步到底有没有听到声音），领域层结算时据此区分听力和阅读；
 * - 对外报告朗读状态（没开始 / 正在念 / 念出来了 / 没有声音），任务板据此决定要不要显示英文文字：
 *   只听模式下，真的听到声音之前不显示文字，免得孩子还没听就先看到了。
 *
 * 不含任何界面代码；Phaser 场景和 DOM 面板都通过它重听。
 */
import type { AppRuntime } from './runtime';
import type { AudioService, SpeakResult } from '../engine/AudioService';

export type SpeakState = 'idle' | 'speaking' | 'played' | 'unavailable';

export class SessionController {
  private unsubscribe: () => void = (): void => undefined;
  private lastKey: string | null = null;
  private token = 0;
  private stateValue: SpeakState = 'idle';
  private readonly listeners = new Set<() => void>();

  constructor(
    private runtime: AppRuntime,
    private audio: AudioService,
  ) {}

  /** 最近一次朗读的状态 */
  get state(): SpeakState {
    return this.stateValue;
  }

  /** 订阅朗读状态的变化。任务板用它决定要不要显示英文文字 */
  onStateChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return (): void => {
      this.listeners.delete(listener);
    };
  }

  start(): void {
    this.unsubscribe = this.runtime.store.subscribe(() => this.sync());
  }

  stop(): void {
    this.unsubscribe();
    this.unsubscribe = (): void => undefined;
    this.audio.stopVoice();
  }

  /** 状态变了：如果轮到了新的一步，就念它 */
  private sync(): void {
    const view = this.runtime.store.get().view;
    const challenge = view?.challenge;
    if (!challenge || !view) {
      if (this.lastKey !== null) {
        this.lastKey = null;
        this.set('idle');
        this.audio.stopVoice();
      }
      return;
    }
    const step = challenge.steps[challenge.current];
    const key = `${challenge.id}/${step.id}/${step.status}/${step.hintLevel}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    if (view.settings.englishMode === 'reading') {
      this.runtime.markHeard(challenge.id, step.id, false);
      this.set('idle');
      return;
    }
    void this.speakStep(challenge.id, step.id, step.text);
  }

  /** 重听当前这一步 */
  replay(): Promise<SpeakResult> {
    const view = this.runtime.store.get().view;
    const challenge = view?.challenge;
    if (!challenge || !view) return Promise.resolve('unavailable');
    const step = challenge.steps[challenge.current];
    this.lastKey = `${challenge.id}/${step.id}/${step.status}/${step.hintLevel}`;
    return this.speakStep(challenge.id, step.id, step.text);
  }

  private set(state: SpeakState): void {
    this.stateValue = state;
    for (const listener of [...this.listeners]) listener();
  }

  private async speakStep(instanceId: string, goalId: string, text: string): Promise<SpeakResult> {
    const token = ++this.token;
    this.set('speaking');
    const result = await this.audio.speak(text);
    // 期间又轮到了别的步骤：这一次的结果作废
    if (token !== this.token) return 'cancelled';
    this.set(result === 'played' ? 'played' : 'unavailable');
    this.runtime.markHeard(instanceId, goalId, result === 'played');
    return result;
  }
}
