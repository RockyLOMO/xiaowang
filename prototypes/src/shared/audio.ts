/**
 * 几个很短的合成音效（WebAudio 现场合成，没有音频文件）。
 *
 * E1 只需要「静音按钮是真的」；英文单词和短句的语音不在这一阶段做（docs/13 §6.4 是 G1 之后）。
 * 浏览器要用户先点过一下才允许出声，所以第一次播放发生在点击之后。
 */

export type SfxName = 'pick' | 'drop' | 'wrong' | 'undo' | 'tap' | 'serve' | 'coin';

export interface SoundKit {
  readonly muted: boolean;
  setMuted(muted: boolean): void;
  play(name: SfxName): void;
  dispose(): void;
}

interface Tone {
  from: number;
  to: number;
  duration: number;
  type?: OscillatorType;
  volume?: number;
  delay?: number;
}

const RECIPES: Record<SfxName, Tone[]> = {
  pick: [{ from: 520, to: 880, duration: 0.11 }],
  drop: [{ from: 320, to: 170, duration: 0.14, type: 'triangle', volume: 0.22 }],
  wrong: [
    { from: 240, to: 200, duration: 0.09, type: 'triangle' },
    { from: 200, to: 170, duration: 0.11, type: 'triangle', delay: 0.11 },
  ],
  undo: [{ from: 620, to: 380, duration: 0.12 }],
  tap: [{ from: 900, to: 700, duration: 0.05, volume: 0.1 }],
  serve: [
    { from: 523, to: 523, duration: 0.14 },
    { from: 659, to: 659, duration: 0.14, delay: 0.13 },
    { from: 784, to: 784, duration: 0.2, delay: 0.26 },
    { from: 1047, to: 1568, duration: 0.22, type: 'triangle', delay: 0.44 },
  ],
  coin: [
    { from: 1320, to: 1760, duration: 0.13, type: 'square', volume: 0.05 },
    { from: 1760, to: 1760, duration: 0.12, type: 'square', volume: 0.05, delay: 0.12 },
  ],
};

export function createSoundKit(muted = false): SoundKit {
  let context: AudioContext | null = null;
  let quiet = muted;

  const ready = (): AudioContext | null => {
    if (!context) {
      const ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!ctor) return null;
      try {
        context = new ctor();
      } catch {
        return null;
      }
    }
    if (context.state === 'suspended') void context.resume();
    return context;
  };

  const playTone = (ctx: AudioContext, tone: Tone) => {
    const start = ctx.currentTime + (tone.delay ?? 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = tone.type ?? 'sine';
    osc.frequency.setValueAtTime(tone.from, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, tone.to), start + tone.duration);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(tone.volume ?? 0.18, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + tone.duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + tone.duration + 0.02);
  };

  return {
    get muted() {
      return quiet;
    },
    setMuted(muted) {
      quiet = muted;
    },
    play(name) {
      if (quiet) return;
      const ctx = ready();
      if (!ctx || ctx.state !== 'running') return;
      for (const tone of RECIPES[name]) playTone(ctx, tone);
    },
    dispose() {
      void context?.close();
      context = null;
    },
  };
}
