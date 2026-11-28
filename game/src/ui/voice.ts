/**
 * 语音朗读。优先级：
 * 1. 清单里已就绪的本地语音文件（目前尚未入库，见 public/assets/CREDITS.md）；
 * 2. 浏览器 / 系统自带的 speechSynthesis（不保证离线可用，效果因设备而异）。
 * 无论有没有声音，界面始终显示文字和图标，不阻塞游戏。
 */
import type { Content } from '../core/content';

export class VoiceEngine {
  private enabled = true;
  private audio: HTMLAudioElement | null = null;
  private base = '';

  configure(options: { voice: boolean }): void {
    this.enabled = options.voice;
    if (!options.voice) this.stop();
  }

  setBase(base: string): void {
    this.base = base;
  }

  available(): 'file' | 'system' | 'none' {
    if (typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined') return 'system';
    return 'none';
  }

  stop(): void {
    this.audio?.pause();
    this.audio = null;
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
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
   * 朗读一段文字。voiceId 形如 "en-US.hello"，对应清单里的 voice.en-US.hello。
   */
  speak(text: string, lang: 'en-US' | 'zh-CN', content?: Content, voiceId?: string): void {
    if (!this.enabled || !text) return;
    const entry = content && voiceId ? content.assets.get(`voice.${voiceId}`) : undefined;
    if (entry && entry.type === 'audio' && entry.status === 'ready' && entry.path) {
      try {
        this.audio?.pause();
        this.audio = new Audio(`${this.base}${entry.path}`);
        this.audio.play().catch(() => this.systemSpeak(text, lang));
        return;
      } catch {
        this.systemSpeak(text, lang);
        return;
      }
    }
    this.systemSpeak(text, lang);
  }

  private systemSpeak(text: string, lang: 'en-US' | 'zh-CN'): void {
    if (typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(lang === 'en-US' ? text : text.replace(/[A-Za-z!'’,.?]+/g, (m) => ` ${m} `));
      u.lang = lang;
      u.rate = lang === 'en-US' ? 0.86 : 1.0;
      u.pitch = 1.12;
      const voice = this.pickVoice(lang);
      if (voice) u.voice = voice;
      speechSynthesis.speak(u);
    } catch {
      // 朗读失败只是没有声音，不影响任何操作
    }
  }
}
