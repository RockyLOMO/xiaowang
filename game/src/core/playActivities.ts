import type { FlowerId, Outfit, Slot, Tier } from './types';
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

export function bouquetSequence(level: Tier, rng: Rng): { target: FlowerId[]; cue: number } {
  const flowers = rng.shuffle<FlowerId>(['rose', 'tulip', 'sunflower', 'lily', 'lavender', 'bluebell']);
  const [a, b, c] = flowers;
  if (level === 1) return { target: Array<FlowerId>(rng.int(3, 5)).fill(a), cue: 2 };
  if (level === 2) return rng.chance(0.5) ? { target: [a, b, a, b, a], cue: 4 } : { target: [a, a, b, a, a, b], cue: 4 };
  return { target: [a, b, c, a, b, c], cue: rng.int(3, 5) };
}

export function matchesSequence<T>(actual: readonly (T | null)[], expected: readonly T[]): boolean {
  return actual.length === expected.length && expected.every((item, index) => actual[index] === item);
}

export function routeNeighbors(cell: number): number[] {
  const row = Math.floor(cell / 4);
  const col = cell % 4;
  return [row > 0 ? cell - 4 : -1, row < 3 ? cell + 4 : -1, col > 0 ? cell - 1 : -1, col < 3 ? cell + 1 : -1].filter((value) => value >= 0);
}

export function petRoute(level: Tier, rng: Rng): Set<number> {
  const candidates = rng.shuffle(Array.from({ length: 14 }, (_, index) => index + 1));
  const blocked = new Set<number>();
  for (const cell of candidates) {
    if (blocked.size >= level + 1) break;
    blocked.add(cell);
    const reached = new Set([0]);
    for (const next of reached) for (const neighbor of routeNeighbors(next)) if (!blocked.has(neighbor)) reached.add(neighbor);
    if (!reached.has(15)) blocked.delete(cell);
  }
  return blocked;
}

export function shuffledPieces(size: number, rng: Rng): number[] {
  const solved = Array.from({ length: size }, (_, index) => index);
  const pieces = rng.shuffle(solved);
  if (matchesSequence(pieces, solved)) [pieces[0], pieces[1]] = [pieces[1], pieces[0]];
  return pieces;
}
