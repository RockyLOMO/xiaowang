/**
 * 音频（docs/9 §11.7）：音效和英语语音。BGM 目前没有素材，设置项已预留。
 *
 * - 浏览器要求先有用户手势才能出声：第一次触摸或按键时解锁。
 * - 语音的顺序：本地语音文件 → 系统朗读（家长没关的话）→ 都不行就返回 unavailable，
 *   由调用方切换成「看英文文字」并按阅读记证据，绝不把无声题记成听力。
 * - voiceToken：每次播放一个新 token，旧的播放回来时发现 token 变了就算作取消。
 */
import type { AppRuntime } from '../app/runtime';
import type { AssetRegistry } from './AssetRegistry';
import type { AudioManifestEntry } from './manifest';

export type SpeakResult = 'played' | 'unavailable' | 'cancelled';

/** 本地语音迟迟播不出来（文件损坏、网络很慢）时的等待上限 */
const CLIP_TIMEOUT_MS = 4000;
/** 系统朗读迟迟不开始（没有语音引擎）时的等待上限 */
const SYSTEM_TIMEOUT_MS = 1500;

export class AudioService {
  private token = 0;
  private currentClip: HTMLAudioElement | null = null;
  private readonly sfx = new Map<string, HTMLAudioElement>();
  private unlockListeners: Array<() => void> = [];

  constructor(
    private assets: AssetRegistry,
    private runtime: AppRuntime,
  ) {}

  private get settings() {
    return this.runtime.store.get().view?.settings;
  }

  /** 在第一次触摸或按键时解锁音频，之后不再监听 */
  installUnlock(): () => void {
    const unlock = (): void => {
      for (const audio of this.sfx.values()) void audio.play().then(
        () => {
          audio.pause();
          audio.currentTime = 0;
        },
        () => undefined,
      );
      for (const remove of this.unlockListeners) remove();
      this.unlockListeners = [];
    };
    const options: AddEventListenerOptions = { passive: true };
    document.addEventListener('pointerdown', unlock, options);
    document.addEventListener('keydown', unlock);
    const remove = (): void => {
      document.removeEventListener('pointerdown', unlock, options);
      document.removeEventListener('keydown', unlock);
    };
    this.unlockListeners = [remove];
    return remove;
  }

  /** 预先把音效文件取回来，第一次点的时候才跟手 */
  prefetchSfx(): void {
    for (const entry of this.assets.audioEntries()) {
      if (entry.kind !== 'sfx') continue;
      const audio = new Audio(this.assets.url(entry.path));
      audio.preload = 'auto';
      this.sfx.set(entry.assetId, audio);
    }
  }

  /** 播一个音效。关了声音、或者没有音频设备（例如无头浏览器）时什么都不做 */
  playSfx(assetId: string): void {
    const settings = this.settings;
    if (settings && !settings.sound) return;
    const entry: AudioManifestEntry | undefined = this.assets.audio(assetId);
    if (!entry || entry.kind !== 'sfx') return;
    try {
      // 每次用一份拷贝，连续快点也能各自播完
      const base = this.sfx.get(entry.assetId) ?? new Audio(this.assets.url(entry.path));
      const clip = base.cloneNode() as HTMLAudioElement;
      clip.volume = 0.6;
      void clip.play().catch(() => undefined);
    } catch {
      // 播不出来不影响游戏
    }
  }

  /** 停掉正在播的语音（切换步骤、离开场景、关声音时） */
  stopVoice(): void {
    this.token += 1;
    if (this.currentClip) {
      this.currentClip.pause();
      this.currentClip = null;
    }
    if (typeof speechSynthesis !== 'undefined') {
      try {
        speechSynthesis.cancel();
      } catch {
        // 某些浏览器在没有语音引擎时会抛错
      }
    }
  }

  /** 念一句英语：本地语音 → 系统朗读 → unavailable */
  async speak(text: string): Promise<SpeakResult> {
    const settings = this.settings;
    if (!settings?.voice || !text.trim()) return 'unavailable';
    const token = ++this.token;
    const clip = this.assets.voiceForText(text);
    if (clip) {
      const result = await this.playClip(clip, token);
      if (result !== 'unavailable') return result;
    }
    if (settings.systemVoice && typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined') {
      return this.speakWithSystem(text, token);
    }
    return 'unavailable';
  }

  private playClip(clip: AudioManifestEntry, token: number): Promise<SpeakResult> {
    return new Promise((resolve) => {
      const audio = new Audio(this.assets.url(clip.path));
      audio.preload = 'auto';
      let settled = false;
      const settle = (result: SpeakResult): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (result !== 'played') {
          audio.pause();
          if (this.currentClip === audio) this.currentClip = null;
        }
        resolve(result);
      };
      const timer = setTimeout(() => settle('unavailable'), CLIP_TIMEOUT_MS);
      audio.addEventListener('playing', () => settle(token === this.token ? 'played' : 'cancelled'), { once: true });
      audio.addEventListener('error', () => settle('unavailable'), { once: true });
      audio.addEventListener('ended', () => {
        if (this.currentClip === audio) this.currentClip = null;
      });
      this.currentClip = audio;
      audio.play().catch(() => settle('unavailable'));
    });
  }

  private speakWithSystem(text: string, token: number): Promise<SpeakResult> {
    return new Promise((resolve) => {
      let settled = false;
      let timer = 0;
      const settle = (result: SpeakResult): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };
      try {
        const synth = speechSynthesis;
        synth.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'en-GB';
        utterance.rate = 0.86;
        utterance.pitch = 1.1;
        utterance.onstart = (): void => settle(token === this.token ? 'played' : 'cancelled');
        utterance.onerror = (): void => settle('unavailable');
        timer = window.setTimeout(() => {
          synth.cancel();
          settle('unavailable');
        }, SYSTEM_TIMEOUT_MS);
        synth.speak(utterance);
      } catch {
        settle('unavailable');
      }
    });
  }
}
