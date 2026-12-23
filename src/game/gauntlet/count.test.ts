import { describe, expect, it } from 'vitest';
import { COUNT_ASPECT, COUNT_KINDS, countPlan, countRange, countScore } from './count';
import type { CountPlan } from './count';
import { formatScore, HARD_FROM_LEVEL } from './minigames';

const SEEDS = Array.from({ length: 120 }, (_, index) => index * 7919 + 1);

/** True when every shape sits inside the board with clear space around it. */
function laidOutCleanly(plan: CountPlan): boolean {
  return plan.shapes.every((shape, index) => {
    const radius = shape.size / 2;
    const inside =
      shape.x - radius >= 0 &&
      shape.x + radius <= 1 &&
      shape.y - radius / COUNT_ASPECT >= 0 &&
      shape.y + radius / COUNT_ASPECT <= 1;
    const clear = plan.shapes
      .slice(index + 1)
      .every(
        other =>
          Math.hypot(other.x - shape.x, (other.y - shape.y) * COUNT_ASPECT) >
          radius + other.size / 2
      );
    return inside && clear;
  });
}

describe('head count', () => {
  it('builds the same plan from the same seed, and a different one from another', () => {
    expect(countPlan(42, 3)).toEqual(countPlan(42, 3));
    expect(countPlan(42, HARD_FROM_LEVEL + 2)).toEqual(countPlan(42, HARD_FROM_LEVEL + 2));
    expect(countPlan(42, 3)).not.toEqual(countPlan(43, 3));
  });

  it('flashes 5 to 12 shapes of one size and kind at level 0', () => {
    const counts = new Set<number>();
    const kinds = new Set<string>();
    for (const seed of SEEDS) {
      const { shapes, flashMs } = countPlan(seed, 0);
      expect(flashMs).toBe(1500);
      expect(shapes.length).toBeGreaterThanOrEqual(5);
      expect(shapes.length).toBeLessThanOrEqual(12);
      expect(new Set(shapes.map(shape => shape.size)).size).toBe(1);
      expect(new Set(shapes.map(shape => shape.kind)).size).toBe(1);
      counts.add(shapes.length);
      kinds.add(shapes[0].kind);
    }
    expect(counts.size).toBeGreaterThan(4);
    expect(kinds.size).toBe(COUNT_KINDS.length);
  });

  it('never overlaps shapes or lets them off the board, at any level', () => {
    for (const level of [0, 2, 4, HARD_FROM_LEVEL, HARD_FROM_LEVEL + 3, HARD_FROM_LEVEL + 10]) {
      for (const seed of SEEDS) expect(laidOutCleanly(countPlan(seed, level))).toBe(true);
    }
  });

  it('places every shape it means to, so the count stays in the level range', () => {
    for (const level of [0, 4, HARD_FROM_LEVEL, HARD_FROM_LEVEL + 4, HARD_FROM_LEVEL + 20]) {
      const { lo, hi } = countRange(level);
      for (const seed of SEEDS) {
        const count = countPlan(seed, level).shapes.length;
        expect(count).toBeGreaterThanOrEqual(lo);
        expect(count).toBeLessThanOrEqual(hi);
      }
    }
  });

  it('adds shapes and shortens the flash as the level rises', () => {
    const average = (level: number) =>
      SEEDS.reduce((sum, seed) => sum + countPlan(seed, level).shapes.length, 0) / SEEDS.length;
    for (let level = 0; level < 12; level += 1) {
      expect(countRange(level + 1).lo).toBeGreaterThanOrEqual(countRange(level).lo);
      expect(countPlan(1, level + 1).flashMs).toBeLessThanOrEqual(countPlan(1, level).flashMs);
    }
    expect(average(4)).toBeGreaterThan(average(0));
    expect(average(HARD_FROM_LEVEL + 6)).toBeGreaterThan(average(HARD_FROM_LEVEL));
    expect(countPlan(1, 10).flashMs).toBe(900);
    expect(countPlan(1, 30).flashMs).toBe(900);
  });

  it('mixes sizes and kinds when hard, with 15 to 40 shapes', () => {
    let mixedKinds = 0;
    for (const seed of SEEDS) {
      const { shapes } = countPlan(seed, HARD_FROM_LEVEL);
      expect(shapes.length).toBeGreaterThanOrEqual(15);
      const sizes = shapes.map(shape => shape.size);
      expect(new Set(sizes).size).toBe(3);
      expect(Math.max(...sizes) / Math.min(...sizes)).toBeGreaterThan(2);
      if (new Set(shapes.map(shape => shape.kind)).size > 1) mixedKinds += 1;
      expect(countPlan(seed, HARD_FROM_LEVEL + 20).shapes.length).toBeLessThanOrEqual(40);
    }
    expect(mixedKinds).toBe(SEEDS.length);
  });

  it('scores a guess by how far off it is, in percent', () => {
    expect(countScore(52, 52)).toBe(0);
    expect(countScore(47, 52)).toBeCloseTo(9.6);
    expect(countScore(57, 52)).toBeCloseTo(9.6);
    expect(countScore(10, 8)).toBe(25);
    expect(countScore(999, 8)).toBe(100);
    expect(countScore(0, 8)).toBe(100);
    expect(countScore(null, 8)).toBe(100);
    expect(formatScore('count', countScore(52, 52))).toBe('Exact!');
    expect(formatScore('count', countScore(47, 52))).toBe('9.6% off');
    expect(formatScore('count', countScore(10, 8))).toBe('25% off');
  });
});
