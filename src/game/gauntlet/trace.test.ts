import { describe, expect, it } from 'vitest';
import { formatScore, HARD_FROM_LEVEL, MINIGAMES, PATH_POINTS, threshold } from './minigames';
import type { Point } from './minigames';
import {
  COMPLEX_KINDS,
  diagonal,
  MIN_DRAWING_POINTS,
  resample,
  SIMPLE_KINDS,
  thinPath,
  tracePlan,
  traceScore,
} from './trace';
import type { TracePlan } from './trace';

const SEEDS = Array.from({ length: 150 }, (_, index) => index * 7919 + 1);

/** A circle of points, as a phone might draw one. */
const circle = (cx: number, cy: number, radius: number, count = 80, sweep = 1): Point[] =>
  Array.from({ length: count + 1 }, (_, index) => {
    const angle = (index / count) * sweep * Math.PI * 2;
    return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius];
  });

const box = (points: readonly Point[]) => {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
};

const middle = (plan: TracePlan) => {
  const { left, right, top, bottom } = box(plan.shape);
  return [(left + right) / 2, (top + bottom) / 2];
};

const longest = (plan: TracePlan) => {
  const { left, right, top, bottom } = box(plan.shape);
  return Math.max(right - left, bottom - top);
};

describe('trace it', () => {
  it('builds the same plan from the same seed, and a different one from another', () => {
    expect(tracePlan(42, 3)).toEqual(tracePlan(42, 3));
    expect(tracePlan(42, HARD_FROM_LEVEL + 2)).toEqual(tracePlan(42, HARD_FROM_LEVEL + 2));
    const shapes = new Set(SEEDS.slice(0, 20).map(seed => JSON.stringify(tracePlan(seed, 3))));
    expect(shapes.size).toBe(20);
  });

  it('keeps every shape inside the 100 × 100 box with room to spare', () => {
    for (const level of [0, 1, 3, HARD_FROM_LEVEL, HARD_FROM_LEVEL + 4, HARD_FROM_LEVEL + 20]) {
      for (const seed of SEEDS) {
        const { left, right, top, bottom } = box(tracePlan(seed, level).shape);
        expect(left).toBeGreaterThanOrEqual(5.9);
        expect(top).toBeGreaterThanOrEqual(5.9);
        expect(right).toBeLessThanOrEqual(94.1);
        expect(bottom).toBeLessThanOrEqual(94.1);
      }
    }
  });

  it('shows simple shapes, big and dead centre, at level 0', () => {
    const kinds = new Set<string>();
    for (const seed of SEEDS) {
      const plan = tracePlan(seed, 0);
      kinds.add(plan.kind);
      expect(middle(plan)[0]).toBeCloseTo(50, 1);
      expect(middle(plan)[1]).toBeCloseTo(50, 1);
      expect(longest(plan)).toBeCloseTo(76, 0);
    }
    expect(kinds).toEqual(new Set(SIMPLE_KINDS));
  });

  it('mixes in more complex shapes as the level rises', () => {
    const complexShare = (level: number) =>
      SEEDS.filter(seed => COMPLEX_KINDS.includes(tracePlan(seed, level).kind)).length /
      SEEDS.length;
    expect(complexShare(0)).toBe(0);
    expect(complexShare(1)).toBe(0);
    expect(complexShare(2)).toBeGreaterThan(0.1);
    expect(complexShare(4)).toBeGreaterThan(complexShare(2));
    expect(complexShare(HARD_FROM_LEVEL)).toBe(1);
  });

  it('shows only complex shapes when hard, smaller and off-centre', () => {
    const kinds = new Set<string>();
    for (const seed of SEEDS) {
      const easy = tracePlan(seed, HARD_FROM_LEVEL - 1);
      const plan = tracePlan(seed, HARD_FROM_LEVEL);
      kinds.add(plan.kind);
      expect(longest(plan)).toBeLessThan(longest(easy));
      expect(longest(plan)).toBeLessThanOrEqual(60.1);
      const [x, y] = middle(plan);
      expect(Math.hypot(x - 50, y - 50)).toBeGreaterThan(8);
      expect(longest(tracePlan(seed, HARD_FROM_LEVEL + 10))).toBeLessThanOrEqual(46.1);
    }
    expect(kinds).toEqual(new Set(COMPLEX_KINDS));
  });

  it('scores a perfect trace 0 and a slightly-off one a little', () => {
    const plan = tracePlan(1, 0);
    // A closed shape traced all the way round, back to where it started.
    expect(traceScore(plan.shape, plan.closed, [...plan.shape, plan.shape[0]])).toBe(0);
    const ring = circle(50, 50, 30);
    expect(traceScore(ring, true, ring)).toBe(0);
    // Drawn round the same middle, 3 units too big: about 3 / 85 off.
    expect(traceScore(ring, true, circle(50, 50, 33))).toBeCloseTo(3.5, 0);
    // The same size, 6 units too far right.
    const nudged = traceScore(ring, true, circle(56, 50, 30));
    expect(nudged).toBeGreaterThan(3);
    expect(nudged).toBeLessThan(7);
    // Starting somewhere else, or going the other way round, makes no difference.
    expect(traceScore(ring, true, ring.toReversed())).toBe(0);
  });

  it('scores half a shape, a scribble or a dot badly, past even the first bar', () => {
    const ring = circle(50, 50, 30);
    const bar = threshold('trace', 0);
    const half = traceScore(ring, true, circle(50, 50, 30, 40, 0.5));
    expect(half).toBeGreaterThan(bar * 1.5);
    const scribble: Point[] = [];
    for (let row = 0; row <= 10; row += 1) scribble.push([5, row * 9 + 5], [95, row * 9 + 5]);
    // A scribble over the whole box covers the shape, but most of it is nowhere near.
    expect(traceScore(ring, true, scribble)).toBeGreaterThan(bar * 1.3);
    const dot: Point[] = [
      [50, 50],
      [50.2, 50],
      [50, 50.2],
      [50.1, 50.1],
      [50, 50],
    ];
    expect(traceScore(ring, true, dot)).toBeGreaterThan(30);
  });

  it('scores nothing drawn, or barely anything, the worst', () => {
    const ring = circle(50, 50, 30);
    expect(traceScore(ring, true, [])).toBe(MINIGAMES.trace.worst);
    const short = circle(50, 50, 30).slice(0, MIN_DRAWING_POINTS - 1);
    expect(traceScore(ring, true, short)).toBe(MINIGAMES.trace.worst);
    const far: Point[] = [
      [-500, -500],
      [-400, -500],
      [-400, -400],
      [-500, -400],
    ];
    expect(traceScore(ring, true, far)).toBe(MINIGAMES.trace.worst);
    expect(formatScore('trace', traceScore(ring, true, circle(50, 50, 33)))).toMatch(
      /^\d\.\d% off$/
    );
  });

  it('counts the closing edge of a closed shape but not an open one', () => {
    const corner: Point[] = [
      [10, 10],
      [90, 10],
      [90, 90],
    ];
    const drawn: Point[] = [
      [10, 10],
      [50, 10],
      [90, 10],
      [90, 50],
      [90, 90],
    ];
    expect(traceScore(corner, false, drawn)).toBe(0);
    expect(traceScore(corner, true, drawn)).toBeGreaterThan(5);
  });

  it('resamples evenly along a polyline', () => {
    const samples = resample(
      [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
      false,
      5
    );
    expect(samples).toEqual([
      [0, 0],
      [5, 0],
      [10, 0],
      [10, 5],
      [10, 10],
    ]);
    expect(
      resample(
        [
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 10],
        ],
        true,
        4
      )
    ).toEqual([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ]);
    expect(
      diagonal([
        [0, 0],
        [30, 40],
      ])
    ).toBe(50);
  });

  it('thins a drawing to at most PATH_POINTS, keeping its ends, order and shape', () => {
    const ring = circle(50, 50, 30, 400);
    const thin = thinPath(ring, PATH_POINTS);
    expect(thin).toHaveLength(PATH_POINTS);
    expect(thin[0]).toEqual(ring[0]);
    expect(thin.at(-1)).toEqual(ring.at(-1));
    const order = thin.map(point => ring.indexOf(point));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(traceScore(ring, true, thin)).toBeLessThan(0.5);
    // A sharp zigzag keeps every corner, even with lots of points along each leg.
    const legs: Point[] = [];
    for (let index = 0; index <= 400; index += 1) {
      const leg = Math.floor(index / 100);
      const t = (index % 100) / 100;
      legs.push([index / 4, leg % 2 ? 80 - 60 * t : 20 + 60 * t]);
    }
    const thinLegs = thinPath(legs, 10);
    for (const corner of [legs[100], legs[200], legs[300]]) expect(thinLegs).toContainEqual(corner);
    expect(thinPath(legs.slice(0, 5), PATH_POINTS)).toEqual(legs.slice(0, 5));
  });
});
