import type { FlowerId, Outfit, PlayQuestMode, Slot, Tier } from './types';
import { FLOWER_IDS } from './types';
import { Rng } from './rng';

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

export function activityRng(questId: string, stepIndex: number): Rng {
  return new Rng(`${questId}:${stepIndex}`);
}

export const SORT_THINGS = [
  { art: 'furn.teddy', en: 'Teddy Bear', zh: '小熊玩偶', kind: 0, tall: true },
  { art: 'furn.toy_phone', en: 'Toy Phone', zh: '小屋电话', kind: 0, tall: false },
  { art: 'furn.toy_kitchen', en: 'Toy Kitchen', zh: '玩具厨房', kind: 0, tall: true },
  { art: 'furn.bookshelf', en: 'Bookshelf', zh: '书架', kind: 1, tall: true },
  { art: 'furn.wallshelf', en: 'Wall Shelf', zh: '墙面小架', kind: 1, tall: false },
  { art: 'furn.rainbow_desk', en: 'Desk', zh: '彩虹书桌', kind: 1, tall: true },
  { art: 'furn.flower', en: 'Flower', zh: '花朵', kind: 2, tall: false },
  { art: 'furn.plant', en: 'Plant', zh: '盆栽', kind: 2, tall: true },
  { art: 'furn.bouquet_rack', en: 'Bouquet Rack', zh: '花束展示架', kind: 2, tall: true },
] as const;

export function sortTargets(things: readonly (typeof SORT_THINGS)[number][], tier: PlayLevel): number[] {
  return things.map((thing) => tier === 2 ? (thing.tall ? 0 : 1) : tier === 3 ? (thing.tall ? (thing.kind === 0 ? 0 : 1) : 2) : thing.kind);
}

/** 找物房间里每件东西落在哪一层：墙上的挂架、桌上的小东西、地上的家具 */
const FIND_LAYERS: Record<string, 'wall' | 'table' | 'floor'> = {
  'furn.wallshelf': 'wall', 'furn.toy_phone': 'table', 'furn.flower': 'table', 'furn.bouquet_rack': 'table',
  'furn.teddy': 'floor', 'furn.plant': 'floor', 'furn.toy_kitchen': 'floor', 'furn.bookshelf': 'floor', 'furn.rainbow_desk': 'floor',
};

export interface FindSpot {
  /** 落在左 / 中 / 右哪一侧（0、1、2）：二星题的英文提示（on the left / in the middle / on the right）说的就是这个 */
  side: number;
  layer: 'wall' | 'table' | 'floor';
  /** 在这一侧里的横向落点：0.25 偏左、0.5 正中、0.75 偏右 */
  offset: number;
  /** 同一侧第二件地上的东西：窄屏（每侧只放得下一列）时放到靠前的一排 */
  front: boolean;
}

/**
 * 找物房间里 9 件东西的落点。墙上那件先占一侧，三件桌上的东西每侧一件，
 * 地上的东西从它右边那一侧起轮流放、每侧最多两件。
 * 这样每个格子里最多一件东西：宽屏三层、每层每侧两个落点；窄屏四层、每层每侧一个落点——两种排法都不会互相压住。
 */
export function findSpots(arts: readonly string[]): FindSpot[] {
  const layers = arts.map((art) => FIND_LAYERS[art] ?? 'floor');
  const base = Math.max(0, layers.indexOf('wall')) % 3;
  const floorTaken = [0, 0, 0];
  let table = 0;
  let floor = 0;
  return layers.map((layer) => {
    if (layer === 'wall') return { side: base, layer, offset: 0.25, front: false };
    if (layer === 'table') return { side: (base + 1 + table++) % 3, layer, offset: 0.5, front: false };
    const side = (base + 1 + floor++) % 3;
    const n = floorTaken[side]++;
    return { side, layer, offset: n === 0 ? (side === base ? 0.75 : 0.25) : 0.75, front: n > 0 };
  });
}

export function pairDeck(tier: Tier, rng: Rng): number[] {
  const cards = rng.shuffle([0, 1, 2, 3, 4, 5]).slice(0, [3, 4, 6][tier - 1]);
  return rng.shuffle([...cards, ...cards]);
}

export function treasureTargets(tier: Tier, rng: Rng): FlowerId[] {
  return rng.shuffle(FLOWER_IDS).slice(0, tier + 1);
}

export function validActivityProof(mode: PlayQuestMode, tier: Tier, questId: string, stepIndex: number, values: (string | number)[], flower?: FlowerId): boolean {
  const rng = activityRng(questId, stepIndex);
  switch (mode) {
    case 'sharing': return matchesSequence(values, sharingTargets(tier, rng.chance(0.5)));
    case 'bouquet': return matchesSequence(values, bouquetSequence(tier, rng).target.map((id) => flower ?? id));
    case 'sorting': return matchesSequence(values, sortTargets(rng.shuffle(SORT_THINGS), tier));
    case 'treasure': return matchesSequence(values, treasureTargets(tier, rng));
    case 'puzzle': {
      const size = [4, 9, 12][tier - 1];
      if (!values.length || values.length % 2 || values.length > 200) return false;
      if (!Array.from(values).every((value) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < size)) return false;
      const swaps = values as number[];
      const pieces = shuffledPieces(size, rng);
      for (let i = 0; i < swaps.length; i += 2) {
        const [from, to] = [swaps[i], swaps[i + 1]];
        [pieces[from], pieces[to]] = [pieces[to], pieces[from]];
      }
      return pieces.every((piece, index) => piece === index);
    }
    case 'pairs': {
      const deck = pairDeck(tier, rng);
      if (values.length !== deck.length || new Set(values).size !== deck.length) return false;
      if (!Array.from(values).every((value) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < deck.length)) return false;
      const pairs = values as number[];
      return pairs.every((index, i) => i % 2 === 1 || deck[index] === deck[pairs[i + 1]]);
    }
  }
}
