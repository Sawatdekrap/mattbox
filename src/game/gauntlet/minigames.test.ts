import { describe, expect, it } from 'vitest';
import {
  BIRDS_MS,
  HARD_FROM_LEVEL,
  levelForRound,
  candyScore,
  cleanDetail,
  cleanScore,
  compareScores,
  countdownPlan,
  countdownReading,
  durationMs,
  formatScore,
  formatThreshold,
  isEventKind,
  MINIGAME_IDS,
  passes,
  PIZZA_MS,
  polygonArea,
  seededRandom,
  splitPlan,
  candyPlan,
  lidAt,
  splitScore,
  splitShare,
  threshold,
  tilesPlan,
} from './minigames';
import type { Point } from './minigames';

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

const square: Point[] = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
];

/** True when no two edges that don't share a corner cross. */
function isSimplePolygon(points: readonly Point[]): boolean {
  const n = points.length;
  const cross = (o: Point, a: Point, b: Point) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 2; j < n; j += 1) {
      if (i === 0 && j === n - 1) continue;
      const [a, b] = [points[i], points[(i + 1) % n]];
      const [c, d] = [points[j], points[(j + 1) % n]];
      const d1 = cross(c, d, a);
      const d2 = cross(c, d, b);
      const d3 = cross(a, b, c);
      const d4 = cross(a, b, d);
      if (d1 * d2 < 0 && d3 * d4 < 0) return false;
    }
  }
  return true;
}

/** True when every corner turns the same way. */
function isConvex(points: readonly Point[]): boolean {
  let sign = 0;
  for (let i = 0; i < points.length; i += 1) {
    const [a, b, c] = [points[i], points[(i + 1) % points.length], points[(i + 2) % points.length]];
    const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(turn) < 1e-6) continue;
    if (sign === 0) sign = Math.sign(turn);
    else if (Math.sign(turn) !== sign) return false;
  }
  return true;
}

/** Whether a point is inside a polygon. */
function contains(points: readonly Point[], x: number, y: number): boolean {
  let inside = false;
  for (const [index, [x1, y1]] of points.entries()) {
    const [x2, y2] = points[(index + 1) % points.length];
    if (y1 > y !== y2 > y && x < x1 + ((y - y1) / (y2 - y1)) * (x2 - x1)) inside = !inside;
  }
  return inside;
}

describe('gauntlet minigames', () => {
  it('makes every threshold harder, or no easier, as the level rises', () => {
    for (const id of MINIGAME_IDS) {
      for (let level = 0; level < 30; level += 1) {
        const now = threshold(id, level);
        const next = threshold(id, level + 1);
        // The next bar is at least as hard to pass: anything that passes it passes this one.
        expect(passes(id, next, now)).toBe(true);
      }
      expect(passes(id, threshold(id, 10), threshold(id, 0))).toBe(true);
    }
    // Cup Shuffle is pass or fail at every level: the game gets harder instead.
    for (const id of MINIGAME_IDS.filter(game => game !== 'cups')) {
      expect(threshold(id, 10)).not.toBe(threshold(id, 0));
    }
  });

  it('ranks scores by which way is better, with no score last', () => {
    expect(compareScores('tiles', 10, 5)).toBeLessThan(0);
    expect(compareScores('candy', 10, 5)).toBeGreaterThan(0);
    expect(compareScores('tiles', null, 0)).toBeGreaterThan(0);
    expect(compareScores('tiles', 0, null)).toBeLessThan(0);
    expect(compareScores('tiles', null, null)).toBe(0);
  });

  it('clamps scores into range and rejects anything else', () => {
    expect(cleanScore('countdown', -3)).toBe(0);
    expect(cleanScore('countdown', 400)).toBeCloseTo(9.99);
    expect(cleanScore('moles', -2)).toBe(0);
    expect(cleanScore('split', Number.NaN)).toBeUndefined();
    expect(cleanScore('split', '4')).toBeUndefined();
  });

  it('builds the same plan from the same seed', () => {
    expect(seededRandom(7)()).toBe(seededRandom(7)());
    expect(seededRandom(7)()).not.toBe(seededRandom(8)());
    expect(tilesPlan(42, 6)).toEqual(tilesPlan(42, 6));
  });

  it('runs the countdown from 5, with time jumps only when hard', () => {
    const easy = countdownPlan(1, 0);
    expect(easy).toMatchObject({ from: 5, fadeAfterMs: 2000, jumps: [], zeroMs: 5000 });
    expect(durationMs('countdown', 0, 1)).toBe(7500);
    expect(countdownReading(easy, 1500)).toBe(3.5);

    for (let seed = 0; seed < 200; seed += 1) {
      const plan = countdownPlan(seed, HARD_FROM_LEVEL + 6);
      expect(plan.jumps.length).toBeGreaterThan(0);
      expect(plan.zeroMs).toBeGreaterThanOrEqual(3000);
      expect(plan.zeroMs).toBeLessThanOrEqual(7000);
      expect(Math.abs(countdownReading(plan, plan.zeroMs))).toBeLessThan(1e-9);
      for (const jump of plan.jumps) {
        const after = countdownReading(plan, jump.atMs);
        expect(after).toBeGreaterThanOrEqual(1);
        expect(after).toBeLessThanOrEqual(5);
      }
    }
  });

  it('measures how a line splits a shape', () => {
    expect(polygonArea(square)).toBe(100);
    // y points down, so "left" of a line heading down the screen is the right-hand side as seen.
    expect(splitShare(square, [3, -5], [3, 20])).toEqual({ share: 30, left: true });
    expect(splitShare(square, [3, 20], [3, -5])).toEqual({ share: 30, left: false });
    expect(splitShare(square, [-5, 5], [20, 5]).share).toBe(50);
    expect(splitShare(square, [20, 0], [20, 10]).share).toBe(0); // misses
    expect(splitShare(square, [2, 2], [2, 2]).share).toBe(0); // not a line
    // A concave U: a line across both arms cuts off two pieces that count together.
    const u: Point[] = [
      [0, 0],
      [3, 0],
      [3, 7],
      [7, 7],
      [7, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ];
    expect(polygonArea(u)).toBe(72);
    expect(splitShare(u, [-1, 2], [11, 2]).share).toBeCloseTo((12 / 72) * 100);
  });

  it('scores a split against its target, with regular shapes when easy and blobs when hard', () => {
    const plan = { shape: square, target: 30 };
    expect(splitScore(plan, [5, -5], [5, 20])).toBe(20);
    for (let seed = 0; seed < 50; seed += 1) {
      const easy = splitPlan(seed, 0);
      expect([3, 4, 6, 48]).toContain(easy.shape.length);
      expect([15, 20, 30, 35, 40, 45]).toContain(easy.target);
      for (const level of [1, 3, HARD_FROM_LEVEL, HARD_FROM_LEVEL + 6]) {
        const sliced = splitPlan(seed, level);
        // Odd shares that are hard to eyeball, never a round one.
        expect(sliced.target % 5).not.toBe(0);
        expect(sliced.target).toBeGreaterThanOrEqual(6);
        expect(sliced.target).toBeLessThan(50);
        expect(isSimplePolygon(sliced.shape)).toBe(true);
        // Inside the box, and clear of the dots' starting line along the top.
        for (const [x, y] of sliced.shape) {
          expect(x).toBeGreaterThanOrEqual(12.9);
          expect(x).toBeLessThanOrEqual(87.1);
          expect(y).toBeGreaterThanOrEqual(12.9);
          expect(y).toBeLessThanOrEqual(87.1);
        }
      }
      // Hard shapes all have a dent or a hole: some line through the shape leaves it and comes back.
      const hard = splitPlan(seed, HARD_FROM_LEVEL);
      expect(isConvex(hard.shape) && !hard.holes?.length).toBe(false);
    }
  });

  it("leaves a shape's holes out of its share", () => {
    const hole: Point[] = [
      [1, 1],
      [4, 1],
      [4, 9],
      [1, 9],
    ];
    // 100 less a hole of 24 is 76, and the left half is 50 less all of the hole.
    expect(splitShare(square, [5, -5], [5, 20], [hole]).share).toBeCloseTo((26 / 76) * 100);
    // Through the middle of the hole.
    expect(splitShare(square, [-5, 5], [20, 5], [hole]).share).toBeCloseTo(50);
  });

  it('puts holes in some hard shapes, well inside them and apart from each other', () => {
    let holed = 0;
    for (let seed = 0; seed < 300; seed += 1) {
      expect(splitPlan(seed, HARD_FROM_LEVEL - 1).holes ?? []).toEqual([]);
      const { shape, holes = [] } = splitPlan(seed, HARD_FROM_LEVEL);
      if (holes.length > 0) holed += 1;
      for (const [index, hole] of holes.entries()) {
        expect(isSimplePolygon(hole)).toBe(true);
        for (const other of [shape, ...holes.slice(index + 1)]) {
          const nearest = Math.min(
            ...hole.flatMap(([x, y]) => other.map(([ox, oy]) => Math.hypot(x - ox, y - oy)))
          );
          expect(nearest).toBeGreaterThan(2);
        }
        for (const [x, y] of hole) expect(contains(shape, x, y)).toBe(true);
      }
    }
    expect(holed).toBeGreaterThan(50);
    expect(holed).toBeLessThan(200);
  });

  it('shuts the candy jar lid more often, with less warning, as the level rises', () => {
    const lids = (level: number) =>
      mean(Array.from({ length: 100 }, (_, seed) => candyPlan(seed, level).lids.length));
    expect(lids(0)).toBeGreaterThanOrEqual(1);
    expect(lids(4)).toBeGreaterThan(lids(0));
    expect(lids(HARD_FROM_LEVEL + 4)).toBeGreaterThan(lids(4));
    for (let seed = 0; seed < 100; seed += 1) {
      for (const level of [0, 3, HARD_FROM_LEVEL, HARD_FROM_LEVEL + 8]) {
        const plan = candyPlan(seed, level);
        expect(plan).toEqual(candyPlan(seed, level));
        let last = 0;
        for (const lid of plan.lids) {
          // Always a rattle first, never overlapping, and open again before time's up.
          expect(lid.warnAt).toBeGreaterThanOrEqual(last);
          expect(lid.shutAt - lid.warnAt).toBeGreaterThanOrEqual(220);
          expect(lid.openAt).toBeGreaterThan(lid.shutAt);
          expect(lid.openAt).toBeLessThanOrEqual(durationMs('candy', level, seed));
          last = lid.openAt;
          expect(lidAt(plan, lid.warnAt)).toBe('warn');
          expect(lidAt(plan, lid.shutAt)).toBe('shut');
          expect(lidAt(plan, lid.openAt)).toBe('open');
        }
      }
    }
    const warning = (level: number) => {
      const [first] = candyPlan(3, level).lids;
      return first.shutAt - first.warnAt;
    };
    expect(warning(HARD_FROM_LEVEL)).toBeLessThan(warning(0));
  });

  it('adds double rows and longer freezes to tiles when hard', () => {
    const easy = tilesPlan(9, 0);
    expect(easy.freezeMs).toBe(600);
    expect(easy.rows.every(row => row.length === 1)).toBe(true);
    const hard = tilesPlan(9, HARD_FROM_LEVEL + 2);
    expect(hard.freezeMs).toBe(900);
    expect(hard.rows.some(row => row.length === 2)).toBe(true);
    for (const row of hard.rows) expect(new Set(row).size).toBe(row.length);
  });

  it('keeps only the detail fields each minigame sends', () => {
    expect(cleanDetail('countdown', { offset: -0.123, a: [1, 2] })).toEqual({ offset: -0.12 });
    expect(cleanDetail('split', { a: [-50, 40], b: [60, 'x'] })).toEqual({ a: [-10, 40] });
    expect(cleanDetail('candy', { spilled: 3 })).toEqual({ spilled: 3 });
    expect(cleanDetail('tiles', { spilled: 3 })).toBeUndefined();
    expect(cleanDetail('moles', null)).toBeUndefined();
    expect(cleanDetail('moles', { decoys: 2, pets: 1 })).toEqual({ decoys: 2 });
    expect(isEventKind('bomb')).toBe(true);
    expect(isEventKind('nope')).toBe(false);
  });

  it('scores the candy jar by time, and an unfinished jar by how far it got', () => {
    expect(candyScore(9876, 100)).toBeCloseTo(9.88);
    expect(candyScore(null, 100)).toBeCloseTo(15.1);
    expect(candyScore(null, 73)).toBeCloseTo(17.8);
    expect(formatScore('candy', 9.88)).toBe('9.88s');
    expect(formatScore('candy', 15.1)).toBe('100/100');
    expect(formatScore('candy', 17.8)).toBe('73/100');
    expect(formatScore('candy', candyScore(null, 0))).toBe('0/100');
  });

  it('formats every kind of score', () => {
    expect(formatScore('countdown', 0.123)).toBe('0.12s off');
    expect(formatScore('countdown', 9.99)).toBe('No tap');
    expect(formatScore('split', 4)).toBe('4.0% off');
    expect(formatScore('tiles', 1)).toBe('1 tile');
    expect(formatScore('moles', 1)).toBe('1 mole');
    expect(formatScore('moles', 12)).toBe('12 moles');
    expect(formatThreshold('moles', threshold('moles', 0))).toBe('6+ moles');
    expect(formatScore('tiles', null)).toBe('No score');
    expect(formatScore('keeper', 1)).toBe('1 save');
    expect(formatScore('keeper', 7)).toBe('7 saves');
    expect(formatScore('birds', 3)).toBe('3 birds');
    expect(formatScore('pizza', 2.5)).toBe('2.5 pizzas');
    expect(formatThreshold('keeper', 5)).toBe('5+ saves');
    expect(formatThreshold('birds', 2)).toBe('2+ birds');
    expect(formatThreshold('pizza', 1.5)).toBe('1.5+ pizzas');
  });

  it('gives Birdwatching and Pizza Maker longer rounds', () => {
    expect(durationMs('birds', 0, 1)).toBe(BIRDS_MS);
    expect(durationMs('pizza', 0, 1)).toBe(PIZZA_MS);
    expect(durationMs('keeper', 0, 1)).toBe(10_000);
    expect(cleanDetail('keeper', { goals: 2, blurry: 1 })).toEqual({ goals: 2 });
    expect(cleanDetail('birds', { blurry: 1 })).toEqual({ blurry: 1 });
    expect(cleanDetail('pizza', { binned: 3 })).toEqual({ binned: 3 });
  });

  it('ramps difficulty up slower than one level a round, turning hard from round 8', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(levelForRound)).toEqual([0, 0, 1, 2, 3, 3, 4, 5, 6]);
    expect(levelForRound(7)).toBeLessThan(HARD_FROM_LEVEL);
    expect(levelForRound(8)).toBe(HARD_FROM_LEVEL);
  });
});
