/**
 * 语音朗读。
 * 1. 英语：家长在设置里选了声音包时，播放这套声音里预先生成的音频——整句一句一段，动态句子由几段拼起来
 *    （片段名单见 src/core/voice-catalog.mjs；不依赖设备，离线也能用）；
 * 2. 声音包里没有这一段、播放失败，或家长选了「设备自带」：用浏览器 / 系统自带的 speechSynthesis（不保证离线可用）。
 *    家长关掉「系统语音兜底」后，选了声音包而没有这一段时就不读；
 * 3. 中文：始终用设备自带的语音。
 * 无论有没有声音，界面始终显示文字与图标，不阻塞游戏；朗读失败只是没有声音，不影响任何操作。
 */
import { SYSTEM_VOICE, type Content, type ManifestEntry } from '../core/content';

export interface Playback {
  started: () => void;
  failed: () => void;
}

export interface SpeakOptions {
  content?: Content;
  /** 临时换一套声音（家长中心的「试听」）；不传 = 设置里选的 */
  voiceId?: string;
  /** true = 普通操作触发的朗读，题干朗读期间让路 */
  action?: boolean;
  playback?: Playback;
}

/** 预加载器提供的「从缓存播放」：给清单路径和版本，返回可播放的 object URL（没有缓存时返回 null），用完 release */
export interface ClipSource {
  clipUrl(path: string, version: string): Promise<string | null>;
  release(url: string): void;
}

/** 拼句时两段之间留的间隔（毫秒） */
const GAP_MS = 90;
/** 设备语音迟迟不出声（被系统策略拦住、语音列表是空的）时，多久算失败 */
const SYSTEM_START_TIMEOUT_MS = 4000;

export class VoiceEngine {
  private enabled = true;
  private voiceEn: string = SYSTEM_VOICE;
  private fallback = true;
  private base = '';
  private priorityUntil = 0;
  private revision = 0;
  private stopCurrent: (() => void) | null = null;
  private clips: ClipSource | null = null;
  private downloadingPack: string | null = null;
  private systemVoices: SpeechSynthesisVoice[] = [];

  constructor() {
    if (typeof speechSynthesis === 'undefined') return;
    const load = () => { this.systemVoices = speechSynthesis.getVoices(); };
    load();
    // 很多浏览器要等 voiceschanged 之后才有列表；没有事件接口的旧浏览器只读一次
    if (typeof speechSynthesis.addEventListener === 'function') speechSynthesis.addEventListener('voiceschanged', load);
  }

  configure(options: { voice: boolean; voiceEn: string; voiceFallback?: boolean }): void {
    this.enabled = options.voice;
    this.voiceEn = options.voiceEn;
    this.fallback = options.voiceFallback !== false;
    if (!options.voice) this.stop();
  }

  setBase(base: string): void {
    this.base = base;
  }

  /** 预加载器接进来之后，播放优先读缓存里的音频（不再联网） */
  setClipSource(source: ClipSource | null): void {
    this.clips = source;
  }

  setDownloadingPack(voiceId: string | null): void {
    this.downloadingPack = voiceId;
  }

  /** 朗读声音来自哪里：file = 至少有一套声音包可用；system = 设备自带语音；none = 都没有 */
  available(content: Content): 'file' | 'system' | 'none' {
    if (content.voices().length) return 'file';
    if (typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined') return 'system';
    return 'none';
  }

  stop(): void {
    this.priorityUntil = 0;
    this.revision++;
    this.stopCurrent?.();
    this.stopCurrent = null;
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  }

  /** 这段英文能不能读出来：当前声音包里有它的全部片段，或者开着兜底且设备有英语语音 */
  canSpeakEnglish(content: Content, text: string): boolean {
    if (!this.enabled) return false;
    if (this.voiceEn !== this.downloadingPack && this.hasClip(content, text)) return true;
    return this.fallback && this.pickEnglishVoice(content, this.voiceEn) !== null;
  }

  /** 这段英文在指定声音包里是否每一段都已入库 */
  hasClip(content: Content, text: string, voiceId = this.voiceEn): boolean {
    if (voiceId === SYSTEM_VOICE) return false;
    const parts = content.voicePlan(text);
    if (!parts?.length) return false;
    return parts.every((id) => {
      const entry = content.assets.get(`voice.${voiceId}.${id}`);
      return entry?.type === 'audio' && entry.status === 'ready' && Boolean(entry.path);
    });
  }

  /**
   * 朗读一段文字。英语优先用声音包里的音频（整句或片段拼接），没有或失败时按设置退回设备自带语音。
   * 同一时刻只有一段在读：新的朗读会打断旧的；被新朗读打断的回调不会触发。
   */
  speak(text: string, lang: 'en-US' | 'zh-CN', options: SpeakOptions = {}): void {
    const { content, voiceId, action = false, playback } = options;
    if (!this.enabled || !text || (action && Date.now() < this.priorityUntil)) return;
    this.stop();
    const token = this.revision;
    if (!action) this.priorityUntil = Date.now() + Math.max(2500, Math.min(15000, text.length * 120));
    const finish = () => { if (this.revision === token) this.priorityUntil = 0; };
    const started = () => { if (this.revision === token) playback?.started(); };
    const failed = () => { if (this.revision === token) { finish(); playback?.failed(); } };
    const chosen = voiceId ?? this.voiceEn;
    const english = lang === 'en-US';
    const useSystem = () => {
      // 选了声音包、又关掉了兜底：没有这一段或播放失败时就不读
      if (english && chosen !== SYSTEM_VOICE && !this.fallback) { failed(); return; }
      this.systemSpeak(text, lang, content, chosen, finish, started, failed);
    };
    if (english && chosen !== SYSTEM_VOICE && chosen !== this.downloadingPack && content) {
      const parts = content.voicePlan(text);
      const entries = parts?.map((id) => content.assets.get(`voice.${chosen}.${id}`));
      const ready = parts?.length && entries?.every((entry): entry is ManifestEntry => entry?.type === 'audio' && entry.status === 'ready' && Boolean(entry.path));
      if (ready && entries) {
        this.playSequence(entries as ManifestEntry[], token, finish, started, useSystem);
        return;
      }
    }
    useSystem();
  }

  /** 依次播放几段音频（整句只有一段）。任何一段失败都只退回设备语音一次，不会半句重读。 */
  private playSequence(entries: ManifestEntry[], token: number, finish: () => void, started: () => void, onFail: () => void): void {
    let index = 0;
    let current: HTMLAudioElement | null = null;
    let objectUrl: string | null = null;
    let timer = 0;
    let ended = false;
    const release = () => {
      if (!objectUrl) return;
      this.clips?.release(objectUrl);
      objectUrl = null;
    };
    const halt = () => {
      ended = true;
      window.clearTimeout(timer);
      current?.pause();
      current = null;
      release();
    };
    const fail = () => {
      if (ended || this.revision !== token) return;
      halt();
      onFail();
    };
    const next = () => {
      if (ended || this.revision !== token) return;
      if (index >= entries.length) { halt(); finish(); return; }
      const entry = entries[index++];
      const version = `${entry.hash ?? ''}${entry.gen ?? ''}${entry.version}`;
      const url = entry.path ? this.clips?.clipUrl(entry.path, version) : null;
      void Promise.resolve(url).then((cached) => {
        if (ended || this.revision !== token) { if (cached) this.clips?.release(cached); return; }
        const clip = new Audio(cached ?? `${this.base}${entry.path}?v=${encodeURIComponent(version)}`);
        if (cached) objectUrl = cached;
        current = clip;
        clip.addEventListener('ended', () => {
          if (current !== clip) return;
          release();
          timer = window.setTimeout(next, GAP_MS);
        }, { once: true });
        clip.addEventListener('error', fail, { once: true });
        clip.play().then(() => {
          // 端到端测试用它核对「刚才读的是哪一段」（音频从缓存播放时没有网络请求可看）；
          // 只有真的开始播放才记——下载失败退回设备语音时不留声音包的记录
          document.documentElement.dataset.lastClip = entry.assetId;
          if (index === 1) started();
        }, fail);
      }, fail);
    };
    this.stopCurrent = halt;
    next();
  }

  private systemSpeak(text: string, lang: 'en-US' | 'zh-CN', content: Content | undefined, chosen: string, finish: () => void, started: () => void, failed: () => void): void {
    this.stopCurrent?.();
    this.stopCurrent = null;
    if (typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') { failed(); return; }
    const voice = lang === 'en-US' ? this.pickEnglishVoice(content, chosen) : this.pickVoice(lang);
    // 一个英语语音都没有：不假装在读，直接算失败（界面会改成文字模式）
    if (!voice) { failed(); return; }
    try {
      speechSynthesis.cancel();
      // 中文里夹着的英文词前后留空格，系统语音才不会把它和汉字连着读
      const u = new SpeechSynthesisUtterance(lang === 'en-US' ? text : text.replace(/[A-Za-z!'’,.?]+/g, (match) => ` ${match} `));
      u.lang = voice.lang;
      u.voice = voice;
      u.rate = lang === 'en-US' ? 0.86 : 1.0;
      u.pitch = 1;
      let watchdog = window.setTimeout(failed, SYSTEM_START_TIMEOUT_MS);
      const clear = () => window.clearTimeout(watchdog);
      u.onstart = () => { clear(); started(); };
      u.onend = () => { clear(); finish(); };
      u.onerror = () => { clear(); failed(); };
      speechSynthesis.speak(u);
      this.stopCurrent = () => { clear(); speechSynthesis.cancel(); };
    } catch {
      failed();
    }
  }

  /** 英语的设备语音：先和声音包同地区（en-GB），再 en-US，最后任意英语；都听同一个地区的声音更一致 */
  private pickEnglishVoice(content: Content | undefined, chosen: string): SpeechSynthesisVoice | null {
    const preferred = content?.voice(chosen)?.lang ?? 'en-GB';
    return this.pickVoice(preferred) ?? (preferred !== 'en-US' ? this.pickVoice('en-US') : null) ?? this.pickVoice('en');
  }

  private pickVoice(lang: string): SpeechSynthesisVoice | null {
    const wanted = lang.toLowerCase();
    const short = wanted.split('-')[0];
    const available = typeof speechSynthesis === 'undefined' ? this.systemVoices : speechSynthesis.getVoices();
    const local = (available.length ? available : this.systemVoices).filter((voice) => voice.localService);
    const same = local.filter((voice) => voice.lang.toLowerCase() === wanted);
    const family = local.filter((voice) => voice.lang.toLowerCase().startsWith(short));
    // 只用本机自带的语音（localService）：默认兜底不能联网（docs/game/28 §6.3）。没有本地语音就返回 null，界面改成文字
    const pool = same.length ? same : family;
    // 名字里带 Google / Samantha / Zira 这类比较自然的发音人优先
    return pool.find((voice) => /samantha|zira|aria|karen|serena|ting-?ting|xiaoxiao/i.test(voice.name)) ?? pool[0] ?? null;
  }
}
