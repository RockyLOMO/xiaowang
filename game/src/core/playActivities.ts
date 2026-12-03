import type { Outfit, Slot, Tier } from './types';
import type { Rng } from './rng';

export type PlayLevel = 'free' | Tier;

export type PlateMathKind = 'compare' | 'sub';

/** Counts are frozen for the round. Each group represents ten portions. */
export function plateMathRound(kind: PlateMathKind, level: Tier, rng: Rng): [number, number] {
  const max = level === 1 ? 10 : level === 2 ? 20 : kind === 'compare' ? 39 : 99;
  const first = rng.int(level === 3 ? 21 : 2, max);
  return [first, kind === 'compare' ? rng.int(1, max) : rng.int(1, first)];
}

export function plateMathAnswer(kind: PlateMathKind, counts: readonly [number, number]): number {
  return kind === 'compare' ? Math.sign(counts[0] - counts[1]) : counts[0] - counts[1];
}

export function sharingTargets(level: PlayLevel, alternate: boolean): readonly number[] {
  if (level === 1) return [2, 2];
  if (level === 3) return alternate ? [4, 2, 3] : [2, 3, 4];
  return [4, 4, 4];
}

export function givePortion(plates: readonly number[], total: number, plate: number, delta: 1 | -1): number[] {
  const current = plates[plate];
  if (current === undefined || current + delta < 0 || plates.reduce((sum, value) => sum + value, 0) + delta > total) return [...plates];
  return plates.map((value, index) => index === plate ? value + delta : value);
}

export function sharingComplete(plates: readonly number[], targets: readonly number[]): boolean {
  return plates.length === targets.length && targets.every((value, index) => plates[index] === value);
}

export function outfitMatches(actual: Outfit, expected: Outfit, slots: readonly Slot[]): boolean {
  return slots.every((slot) => actual[slot] === expected[slot]);
}

export function sortingComplete(positions: readonly number[], targets: readonly number[]): boolean {
  return positions.length === targets.length && targets.every((target, index) => positions[index] === target);
}
