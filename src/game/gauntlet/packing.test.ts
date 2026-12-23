import { describe, expect, it } from 'vitest';
import { formatScore, HARD_FROM_LEVEL, passes, threshold } from './minigames';
import {
  fitsIn,
  PACKING_CRATES,
  PACKING_MOST_PIECES,
  packingPlan,
  packingScore,
  piecesFor,
} from './packing';
import type { PackingCrate } from './packing';

const SEEDS = Array.from({ length: 60 }, (_, index) => index * 7919 + 3);

/** Whether the crate's pieces, the way round the solution has them, fill it exactly. */
function tiles(crate: PackingCrate): boolean {
  const filled = Array.from({ length: crate.w * crate.h }, () => false);
  const used = crate.pieces.map(() => false);
  const mark = (spot: { x: number; y: number; w: number; h: number }, value: boolean) => {
    for (let row = spot.y; row < spot.y + spot.h; row += 1) {
      for (let column = spot.x; column < spot.x + spot.w; column += 1) {
        filled[row * crate.w + column] = value;
      }
    }
  };
  const solve = (): boolean => {
    const first = filled.indexOf(false);
    if (first === -1) return true;
    const x = first % crate.w;
    const y = Math.floor(first / crate.w);
    const tried = new Set<string>();
    for (const [index, piece] of crate.pieces.entries()) {
      const key = `${piece.w}x${piece.h}`;
      if (used[index] || tried.has(key)) continue;
      tried.add(key);
      const spot = { x, y, w: piece.w, h: piece.h };
      if (!fitsIn(crate, filled, spot)) continue;
      mark(spot, true);
      used[index] = true;
      if (solve()) return true;
      mark(spot, false);
      used[index] = false;
    }
    return false;
  };
  return solve();
}

describe('pack it', () => {
  it('builds the same plan from the same seed, and a different one from another', () => {
    expect(packingPlan(42, 6)).toEqual(packingPlan(42, 6));
    expect(packingPlan(42, 6)).not.toEqual(packingPlan(43, 6));
    const firsts = new Set(SEEDS.map(seed => JSON.stringify(packingPlan(seed, 4).crates[0])));
    expect(firsts.size).toBeGreaterThan(10);
  });

  it('makes plenty of crates, each cut into boxes that exactly fill it', () => {
    for (const level of [0, 3, HARD_FROM_LEVEL, 9, 20]) {
      for (const seed of SEEDS.slice(0, 20)) {
        const { crates } = packingPlan(seed, level);
        expect(crates).toHaveLength(PACKING_CRATES);
        for (const crate of crates) {
          const area = crate.pieces.reduce((sum, piece) => sum + piece.w * piece.h, 0);
          expect(area).toBe(crate.w * crate.h);
          expect(crate.pieces.every(piece => piece.w <= crate.w && piece.h <= crate.h)).toBe(true);
          expect(tiles(crate)).toBe(true);
        }
      }
    }
  });

  it('starts with small crates of 3 boxes and grows to bigger ones of 9', () => {
    for (const seed of SEEDS) {
      for (const crate of packingPlan(seed, 0).crates) {
        expect(crate.pieces).toHaveLength(3);
        expect([crate.w, crate.h]).toEqual([4, 3]);
      }
      for (const crate of packingPlan(seed, 30).crates) {
        expect(crate.pieces).toHaveLength(PACKING_MOST_PIECES);
        expect(crate.w * crate.h).toBeGreaterThanOrEqual(35);
        expect(crate.w).toBeLessThanOrEqual(7);
        expect(crate.h).toBeLessThanOrEqual(6);
      }
    }
    for (let level = 0; level < 30; level += 1) {
      expect(piecesFor(level + 1)).toBeGreaterThanOrEqual(piecesFor(level));
    }
    expect(piecesFor(4)).toBeGreaterThan(piecesFor(0));
  });

  it('only turns boxes the wrong way round when hard, and only boxes that are not square', () => {
    for (const seed of SEEDS) {
      for (const level of [0, 2, HARD_FROM_LEVEL - 1]) {
        const pieces = packingPlan(seed, level).crates.flatMap(crate => crate.pieces);
        expect(pieces.some(piece => piece.rotated)).toBe(false);
      }
      for (const crate of packingPlan(seed, HARD_FROM_LEVEL).crates) {
        const turned = crate.pieces.filter(piece => piece.rotated);
        expect(turned.every(piece => piece.w !== piece.h)).toBe(true);
        // Every crate with a box that isn't square has at least one turned.
        const oblong = crate.pieces.some(piece => piece.w !== piece.h);
        expect(turned.length > 0).toBe(oblong);
      }
    }
  });

  it('checks a box fits inside the crate and over no filled cell', () => {
    const crate = { w: 4, h: 3 };
    const filled = Array.from({ length: 12 }, (_, index) => index === 5);
    expect(fitsIn(crate, filled, { x: 2, y: 0, w: 2, h: 3 })).toBe(true);
    expect(fitsIn(crate, filled, { x: 0, y: 0, w: 2, h: 2 })).toBe(false);
    expect(fitsIn(crate, filled, { x: 3, y: 0, w: 2, h: 1 })).toBe(false);
    expect(fitsIn(crate, filled, { x: 0, y: -1, w: 1, h: 1 })).toBe(false);
    expect(fitsIn(crate, filled, { x: 0, y: 2, w: 4, h: 1 })).toBe(true);
  });

  it('scores crates filled plus the share of the current one, rounding down', () => {
    expect(packingScore(0, 0, 12)).toBe(0);
    expect(packingScore(2, 5, 12)).toBeCloseTo(2.4);
    expect(packingScore(1, 41, 42)).toBeCloseTo(1.9);
    expect(packingScore(3, 12, 12)).toBe(4);
    expect(packingScore(0, 6, 12)).toBeCloseTo(0.5);
    expect(packingScore(0, 7, 10)).toBeCloseTo(0.7);
    expect(formatScore('packing', packingScore(2, 5, 12))).toBe('2.4 crates');
    expect(passes('packing', packingScore(1, 0, 12), threshold('packing', 0))).toBe(true);
    expect(passes('packing', packingScore(0, 11, 12), threshold('packing', 0))).toBe(false);
  });
});
