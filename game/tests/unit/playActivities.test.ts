import { expect, test } from 'vitest';
import { bouquetSequence, matchesSequence, petRoute, plateMathAnswer, plateMathRound, routeNeighbors, shuffledPieces } from '../../src/core/playActivities';
import { Rng } from '../../src/core/rng';

test('活动生成稳定可解，覆盖相等、减到零和十进制数量', () => {
  const rng = new Rng('play-activities');
  expect(plateMathAnswer('compare', [4, 4])).toBe(0);
  expect(plateMathAnswer('sub', [60, 60])).toBe(0);
  for (const tier of [1, 2, 3] as const) {
    for (let i = 0; i < 30; i++) {
      const sub = plateMathRound('sub', tier, rng);
      expect(sub[1]).toBeLessThanOrEqual(sub[0]);
      expect(sub[0]).toBeLessThanOrEqual([10, 20, 99][tier - 1]);
      const round = bouquetSequence(tier, rng);
      expect(round.target.length).toBeGreaterThan(round.cue);
      expect(matchesSequence(round.target, round.target)).toBe(true);
      expect(matchesSequence([...round.target.slice(0, -1), null], round.target)).toBe(false);
      const blocked = petRoute(tier, rng);
      const reachable = new Set([0]);
      for (const cell of reachable) for (const next of routeNeighbors(cell)) if (!blocked.has(next)) reachable.add(next);
      expect(reachable.has(15)).toBe(true);
      const size = [4, 9, 12][tier - 1];
      const pieces = shuffledPieces(size, rng);
      const solved = Array.from({ length: size }, (_, index) => index);
      expect(pieces).not.toEqual(solved);
      expect([...pieces].sort((a, b) => a - b)).toEqual(solved);
    }
  }
});
