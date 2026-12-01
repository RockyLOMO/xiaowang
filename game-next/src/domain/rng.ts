/**
 * 固定种子随机数（从旧工程 game/src/core/rng.ts 移植，算法不变）。
 * 任务参数、题目生成、委托的生成都用它，保证可复现、可测试；纯装饰性的动画才用 Math.random。
 */

/** FNV-1a：把任意字符串或数字散列成 uint32 种子 */
export function hashSeed(seed: string | number): number {
  let h = 2166136261 >>> 0;
  const s = String(seed);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** 由若干字段派生种子。各字段之间用不会出现在内容里的分隔符隔开，避免 "ab"+"c" 和 "a"+"bc" 撞车。 */
export function deriveSeed(...parts: (string | number)[]): number {
  return hashSeed(parts.join('\u0000'));
}

export class Rng {
  private a: number;

  constructor(seed: string | number) {
    this.a = hashSeed(seed);
  }

  /** mulberry32：返回 [0, 1) 的浮点数 */
  next(): number {
    this.a = (this.a + 0x6d2b79f5) >>> 0;
    let t = this.a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** 闭区间 [min, max] 内的整数 */
  int(min: number, max: number): number {
    if (max < min) [min, max] = [max, min];
    return min + Math.floor(this.next() * (max - min + 1));
  }

  pick<T>(arr: readonly T[]): T {
    if (!arr.length) throw new Error('RNG_EMPTY');
    return arr[Math.floor(this.next() * arr.length)];
  }

  /** 按权重抽取：weights 与 arr 等长且都大于等于 0；总权重为 0 时返回 -1 */
  weighted<T>(arr: readonly T[], weights: readonly number[]): T | undefined {
    let total = 0;
    for (const w of weights) total += Math.max(0, w);
    if (!arr.length || total <= 0) return undefined;
    let r = this.next() * total;
    for (let i = 0; i < arr.length; i++) {
      r -= Math.max(0, weights[i]);
      if (r < 0) return arr[i];
    }
    return arr[arr.length - 1];
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  shuffle<T>(arr: readonly T[]): T[] {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /** 不放回抽取 n 个 */
  sample<T>(arr: readonly T[], n: number): T[] {
    return this.shuffle(arr).slice(0, Math.max(0, n));
  }
}
