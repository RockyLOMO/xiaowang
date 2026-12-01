/**
 * 等级曲线（docs/9 §8.1）。经验用总量持久化，等级由规则推导，不同时维护两个容易不一致的字段。
 */
export interface LevelCurve {
  max: number;
  base: number;
  step: number;
}

export interface LevelView {
  level: number;
  xp: number;
  /** 升到下一级还需要多少经验；已到上限时为 null */
  xpToNext: number | null;
  /** 这一级需要多少经验 */
  xpForLevel: number;
}

/** 从 1 级升到 level+1 级需要的经验 */
export function xpForLevel(curve: LevelCurve, level: number): number {
  return curve.base + curve.step * (level - 1);
}

export function levelFromXP(xp: number, curve: LevelCurve): LevelView {
  let level = 1;
  let rest = Math.max(0, Math.floor(xp));
  for (;;) {
    if (level >= curve.max) return { level, xp: Math.max(0, Math.floor(xp)), xpToNext: null, xpForLevel: 0 };
    const need = xpForLevel(curve, level);
    if (rest < need) return { level, xp: Math.max(0, Math.floor(xp)), xpToNext: need - rest, xpForLevel: need };
    rest -= need;
    level += 1;
  }
}
