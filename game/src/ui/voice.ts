/**
 * 语音朗读。
 * 1. 英语的单词和物品名（"strawberry"、"pink dress"）：家长在设置里选了声音包、并且这段音频已经入库时，播放清单里的音频文件
 *    （三套声音见 scripts/voices.mjs；不依赖设备，离线也能用）；
 * 2. 其余情况（英语句子、中文，或者没选声音包）用浏览器 / 系统自带的 speechSynthesis（不保证离线可用，效果因设备而异）。
 * 无论有没有声音，界面始终显示文字和图标，不阻塞游戏。
 */
import { SYSTEM_VOICE, type Content } from '../core/content';

interface Playback {
  started: () => void;
  failed: () => void;
}

export class VoiceEngine {
  private enabled = true;
  private voiceEn: string = SYSTEM_VOICE;
  private audio: HTMLAudioElement | null = null;
  private base = '';
  private priorityUntil = 0;
  private revision = 0;

  configure(options: { voice: boolean; voiceEn: string }): void {
    this.enabled = options.voice;
    this.voiceEn = options.voiceEn;
    if (!options.voice) this.stop();
  }

  setBase(base: string): void {
    this.base = base;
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
    this.audio?.pause();
    this.audio = null;
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  }

  canSpeakEnglish(content: Content, key?: string): boolean {
    if (!this.enabled) return false;
    const clip = key && this.voiceEn !== SYSTEM_VOICE ? content.assets.get('voice.' + this.voiceEn + '.' + key) : undefined;
    return (clip?.type === 'audio' && clip.status === 'ready' && Boolean(clip.path)) ||
      (typeof SpeechSynthesisUtterance !== 'undefined' && this.pickVoice('en-US') !== null);
  }

  private pickVoice(lang: string): SpeechSynthesisVoice | null {
    if (typeof speechSynthesis === 'undefined') return null;
    const voices = speechSynthesis.getVoices();
    const short = lang.split('-')[0];
    const same = voices.filter((v) => v.lang === lang);
    const family = voices.filter((v) => v.lang.startsWith(short));
    // 优先名字里带 Google / Samantha / Zira 这类比较自然的发音人，其次任意同语言发音人
    const pool = same.length ? same : family;
    return pool.find((v) => /google|samantha|zira|aria|karen|serena|ting-?ting|xiaoxiao/i.test(v.name)) ?? pool[0] ?? null;
  }

  /**
   * 朗读一段文字。
   * clipKey：这段文字是「会朗读的片段」时，传它在声音包里的文件名（Content.clipKey），才会去播放音频文件；
   * voiceId：用哪套声音（不传 = 家长在设置里选的那一套）；'system' 表示用设备自带语音。
   */
  speak(text: string, lang: 'en-US' | 'zh-CN', content?: Content, clipKey?: string, voiceId?: string, action = false, playback?: Playback): void {
    if (!this.enabled || !text || (action && Date.now() < this.priorityUntil)) return;
    this.stop();
    const token = this.revision;
    if (!action) this.priorityUntil = Date.now() + Math.max(2500, Math.min(15000, text.length * 120));
    const finish = () => { if (this.revision === token) this.priorityUntil = 0; };
    const started = () => { if (this.revision === token) playback?.started(); };
    const failed = () => { if (this.revision === token) { finish(); playback?.failed(); } };
    const chosen = voiceId ?? this.voiceEn;
    const entry = lang === 'en-US' && clipKey && chosen !== SYSTEM_VOICE ? content?.assets.get(`voice.${chosen}.${clipKey}`) : undefined;
    if (entry && entry.type === 'audio' && entry.status === 'ready' && entry.path) {
      try {
        const clip = new Audio(`${this.base}${entry.path}`);
        this.audio = clip;
        clip.addEventListener('ended', finish, { once: true });
        clip.play().then(started, () => {
          if (this.audio === clip) this.systemSpeak(text, lang, finish, started, failed);
        });
        return;
      } catch {
        this.systemSpeak(text, lang, finish, started, failed);
        return;
      }
    }
    this.systemSpeak(text, lang, finish, started, failed);
  }

  private systemSpeak(text: string, lang: 'en-US' | 'zh-CN', finish: () => void, started: () => void, failed: () => void): void {
    this.audio?.pause();
    this.audio = null;
    if (typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') { failed(); return; }
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(lang === 'en-US' ? text : text.replace(/[A-Za-z!'’,.?]+/g, (m) => ` ${m} `));
      u.lang = lang;
      u.rate = lang === 'en-US' ? 0.86 : 1.0;
      u.pitch = 1.12;
      const voice = this.pickVoice(lang);
      if (voice) u.voice = voice;
      u.onend = finish;
      u.onstart = started;
      u.onerror = failed;
      speechSynthesis.speak(u);
    } catch {
      failed();
      // 朗读失败只是没有声音，不影响任何操作
    }
  }
}
