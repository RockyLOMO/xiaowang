/**
 * Web Audio 合成音效与八音盒背景乐。没有任何音频文件，不依赖网络。
 * 浏览器要求先有用户操作才能出声：第一次 pointerdown 时调用 unlock()。
 */

const NOTE: Record<string, number> = {};
const NAMES = ['C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B'];
for (let octave = 2; octave <= 6; octave++) {
  NAMES.forEach((name, i) => {
    NOTE[`${name}${octave}`] = 440 * Math.pow(2, (octave - 4) + (i - 9) / 12);
  });
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private soundOn = true;
  private bgmOn = true;
  private bgmTimer: number | null = null;
  private nextNoteAt = 0;
  private step = 0;
  private unlocked = false;

  configure(options: { sound: boolean; bgm: boolean }): void {
    this.soundOn = options.sound;
    this.bgmOn = options.bgm;
    if (!options.sound || !options.bgm) this.stopBgm();
    else if (this.unlocked && this.bgmOn) this.startBgm();
  }

  private getCtx(): AudioContext | null {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      try {
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.9;
        this.master.connect(this.ctx.destination);
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => undefined);
    return this.ctx;
  }

  /** 在第一次用户操作时调用；之后才允许播放背景乐 */
  unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    this.getCtx();
    if (this.soundOn && this.bgmOn) this.startBgm();
  }

  private tone(freq: number, at: number, duration: number, type: OscillatorType, gainVal: number): void {
    if (!this.soundOn) return;
    const c = this.getCtx();
    if (!c || !this.master) return;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(gainVal, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(at);
    osc.stop(at + duration + 0.03);
  }

  /** 换装 / 化妆：竖琴星光琶音 */
  sparkle(): void {
    const c = this.getCtx();
    if (!c) return;
    const now = c.currentTime;
    [NOTE.C5, NOTE.E5, NOTE.G5, NOTE.B5, NOTE.C6].forEach((f, i) => this.tone(f, now + i * 0.055, 0.28, 'triangle', 0.1));
  }

  petCall(kind: import('../core/types').PetKind): void {
    if (!this.soundOn || !this.unlocked) return;
    const c = this.getCtx();
    if (!c) return;
    const notes = { cat: [570, 710, 510], dog: [230, 310, 230], rabbit: [740, 920], duck: [370, 290, 340, 270] }[kind];
    const tone = kind === 'duck' || kind === 'dog' ? 'triangle' : 'sine';
    notes.forEach((frequency, i) => this.tone(frequency, c.currentTime + i * 0.095, 0.12, tone, 0.085));
  }

  /** Q 弹泡泡音 */
  pop(): void {
    const c = this.getCtx();
    if (!c || !this.soundOn || !this.master) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(380, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.11);
    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  /** 收银叮咚 */
  coin(): void {
    const c = this.getCtx();
    if (!c) return;
    const now = c.currentTime;
    this.tone(NOTE.E6, now, 0.14, 'sine', 0.13);
    this.tone(NOTE.B6, now + 0.09, 0.34, 'sine', 0.14);
  }

  /** 任务完成：欢快的小号角 */
  fanfare(): void {
    const c = this.getCtx();
    if (!c) return;
    const now = c.currentTime;
    [
      [NOTE.C5, 0, 0.14],
      [NOTE.E5, 0.11, 0.14],
      [NOTE.G5, 0.22, 0.16],
      [NOTE.C6, 0.35, 0.45],
    ].forEach(([f, t, d]) => this.tone(f, now + t, d, 'triangle', 0.14));
  }

  /** 温柔的木鱼低音：答错时用，绝不刺耳 */
  gentle(): void {
    const c = this.getCtx();
    if (!c) return;
    const now = c.currentTime;
    this.tone(320, now, 0.15, 'sine', 0.11);
    this.tone(270, now + 0.11, 0.2, 'sine', 0.1);
  }

  click(): void {
    const c = this.getCtx();
    if (!c) return;
    this.tone(620, c.currentTime, 0.06, 'sine', 0.06);
  }

  page(): void {
    const c = this.getCtx();
    if (!c) return;
    const now = c.currentTime;
    this.tone(NOTE.G5, now, 0.09, 'triangle', 0.06);
    this.tone(NOTE.C6, now + 0.07, 0.14, 'triangle', 0.06);
  }

  camera(): void {
    const c = this.getCtx();
    if (!c || !this.soundOn || !this.master) return;
    const now = c.currentTime;
    const len = Math.floor(c.sampleRate * 0.06);
    const buffer = c.createBuffer(1, len, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource();
    const gain = c.createGain();
    gain.gain.value = 0.12;
    src.buffer = buffer;
    src.connect(gain);
    gain.connect(this.master);
    src.start(now);
    this.tone(NOTE.C6, now + 0.1, 0.2, 'triangle', 0.09);
  }

  /** 小哈欠：休息提醒 */
  yawn(): void {
    const c = this.getCtx();
    if (!c) return;
    const now = c.currentTime;
    [NOTE.E5, NOTE.D5, NOTE.C5, NOTE.G4].forEach((f, i) => this.tone(f, now + i * 0.22, 0.36, 'sine', 0.09));
  }

  // ───────────── 八音盒背景乐：一段 16 拍的原创摇篮曲循环 ─────────────
  private static MELODY: Array<[string | null, number]> = [
    ['E5', 1], ['G5', 1], ['C6', 2], ['B5', 1], ['G5', 1], ['E5', 2],
    ['F5', 1], ['A5', 1], ['C6', 2], ['A5', 1], ['G5', 1], ['E5', 2],
    ['D5', 1], ['E5', 1], ['G5', 2], ['E5', 1], ['G5', 1], ['C6', 4],
    [null, 4],
  ];
  private static BASS = ['C3', 'C3', 'F3', 'C3', 'G3', 'C3'];

  startBgm(): void {
    if (this.bgmTimer !== null || !this.soundOn || !this.bgmOn || !this.unlocked) return;
    const c = this.getCtx();
    if (!c) return;
    this.nextNoteAt = c.currentTime + 0.2;
    this.step = 0;
    this.bgmTimer = window.setInterval(() => this.schedule(), 300);
    this.schedule();
  }

  stopBgm(): void {
    if (this.bgmTimer !== null) window.clearInterval(this.bgmTimer);
    this.bgmTimer = null;
  }

  private schedule(): void {
    const c = this.ctx;
    if (!c || !this.master || !this.soundOn || !this.bgmOn) return;
    const beat = 0.5;
    const now = c.currentTime;
    this.nextNoteAt = Math.max(this.nextNoteAt, now);
    while (this.nextNoteAt < now + 0.6) {
      const note = AudioEngine.MELODY[this.step % AudioEngine.MELODY.length];
      const [name, beats] = note;
      if (name) this.musicBox(NOTE[name], this.nextNoteAt, beats * beat);
      if (this.step % 8 === 0) {
        const bass = NOTE[AudioEngine.BASS[Math.floor(this.step / 8) % AudioEngine.BASS.length]];
        this.tone(bass, this.nextNoteAt, beat * 3.4, 'sine', 0.05);
        this.musicBox(bass * 2, this.nextNoteAt + beat * 2, beat * 2);
      }
      this.nextNoteAt += beats * beat;
      this.step += 1;
    }
  }

  private musicBox(freq: number, at: number, duration: number): void {
    const c = this.ctx;
    if (!c || !this.master) return;
    // 八音盒音色：基音 + 明亮的二次泛音，快速衰减
    const osc = c.createOscillator();
    const overtone = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    overtone.type = 'sine';
    osc.frequency.value = freq;
    overtone.frequency.value = freq * 4;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.045, at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + Math.min(duration * 1.6, 1.6));
    const overtoneGain = c.createGain();
    overtoneGain.gain.value = 0.12;
    osc.connect(gain);
    overtone.connect(overtoneGain);
    overtoneGain.connect(gain);
    gain.connect(this.master);
    osc.start(at);
    overtone.start(at);
    osc.stop(at + duration * 1.7);
    overtone.stop(at + duration * 1.7);
  }

  /** 页面隐藏时暂停背景乐，回来再继续 */
  pause(): void {
    this.stopBgm();
    this.ctx?.suspend().catch(() => undefined);
  }

  resume(): void {
    if (!this.unlocked) return;
    this.ctx?.resume().catch(() => undefined);
    if (this.soundOn && this.bgmOn) this.startBgm();
  }
}
