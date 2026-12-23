import { describe, expect, it } from 'vitest';
import { HARD_FROM_LEVEL, threshold } from './minigames';
import {
  DECOY_COST,
  decoyKinds,
  decoyShare,
  fakeShare,
  FIRST_POP_MS,
  LAST_DOWN_MS,
  maskShare,
  MOLE_HOLES,
  moleShowMs,
  molesPlan,
  molesUp,
  PEEK_MS,
  SINK_MS,
  whackValue,
} from './moles';
import type { Pop } from './moles';

const SEEDS = Array.from({ length: 120 }, (_, index) => index * 7919 + 5);
const LEVELS = [0, 1, 2, 3, 4, HARD_FROM_LEVEL, HARD_FROM_LEVEL + 2, HARD_FROM_LEVEL + 5, 40];

/** Moles that can be whacked: fake-outs only peek. */
const molesIn = (pops: Pop[]) => pops.filter(pop => pop.kind === 'mole' && !pop.peek).length;
const allPops = (level: number) => SEEDS.flatMap(seed => molesPlan(seed, level).pops);

describe('whack-a-mole', () => {
  it('builds the same plan from the same seed', () => {
    expect(molesPlan(42, 6)).toEqual(molesPlan(42, 6));
    expect(molesPlan(42, 6)).not.toEqual(molesPlan(43, 6));
  });

  it('pops up more at once, for less time, as the level rises', () => {
    expect(molesUp(0)).toBe(2);
    expect(molesUp(2)).toBe(3);
    expect(molesUp(HARD_FROM_LEVEL)).toBe(4);
    expect(molesUp(40)).toBe(4);
    expect(moleShowMs(0)).toBe(1150);
    expect(moleShowMs(5)).toBeLessThan(moleShowMs(0));
    expect(moleShowMs(40)).toBe(500);
    for (let level = 0; level < 30; level += 1) {
      expect(molesUp(level + 1)).toBeGreaterThanOrEqual(molesUp(level));
      expect(moleShowMs(level + 1)).toBeLessThanOrEqual(moleShowMs(level));
      expect(decoyShare(level + 1)).toBeGreaterThanOrEqual(decoyShare(level));
      expect(fakeShare(level + 1)).toBeGreaterThanOrEqual(fakeShare(level));
      expect(maskShare(level + 1)).toBeGreaterThanOrEqual(maskShare(level));
    }
    const average = (level: number) =>
      SEEDS.reduce((sum, seed) => sum + molesIn(molesPlan(seed, level).pops), 0) / SEEDS.length;
    expect(average(3)).toBeGreaterThan(average(0));
    expect(average(HARD_FROM_LEVEL + 5)).toBeGreaterThan(average(3));
  });

  it('keeps every pop in the round, its own hole, and the time the level allows', () => {
    for (const level of LEVELS) {
      const show = moleShowMs(level);
      for (const seed of SEEDS) {
        const { pops } = molesPlan(seed, level);
        for (const [index, pop] of pops.entries()) {
          expect(pop.hole).toBeGreaterThanOrEqual(0);
          expect(pop.hole).toBeLessThan(MOLE_HOLES);
          expect(pop.upAt).toBeGreaterThanOrEqual(FIRST_POP_MS);
          expect(pop.downAt).toBeLessThanOrEqual(LAST_DOWN_MS);
          const length = pop.downAt - pop.upAt;
          const [least, most] = pop.peek
            ? [PEEK_MS.least, PEEK_MS.most]
            : [Math.floor(show * 0.85), Math.ceil(show * 1.15)];
          expect(length).toBeGreaterThanOrEqual(least);
          expect(length).toBeLessThanOrEqual(most);
          expect(pop.upAt).toBeGreaterThanOrEqual(pops[Math.max(0, index - 1)].upAt);
          // Nothing pops up in a hole until whatever was in it has sunk back down.
          const before = pops.slice(0, index).findLast(other => other.hole === pop.hole);
          expect(pop.upAt).toBeGreaterThanOrEqual((before?.downAt ?? 0) + (before ? SINK_MS : 0));
          // Never more up at once than the level allows.
          const up = pops.filter(other => other.upAt <= pop.upAt && other.downAt > pop.upAt);
          expect(up.length).toBeLessThanOrEqual(molesUp(level));
        }
      }
    }
  });

  it('deals a set share of non-moles, never first, and only the kinds the level allows', () => {
    expect(decoyKinds(0)).toEqual(['bunny']);
    expect(decoyKinds(2)).toEqual(['bunny', 'gnome']);
    expect(decoyKinds(HARD_FROM_LEVEL)).toEqual(['bunny', 'gnome', 'bomb']);
    for (const level of LEVELS) {
      const kinds = new Set<string>(['mole', ...decoyKinds(level)]);
      for (const seed of SEEDS) {
        const { pops } = molesPlan(seed, level);
        expect(pops[0]).toMatchObject({ kind: 'mole', peek: false });
        const real = pops.filter(pop => !pop.peek);
        expect(real.length - molesIn(pops)).toBe(Math.round(real.length * decoyShare(level)));
        for (const pop of pops) expect(kinds.has(pop.kind)).toBe(true);
      }
    }
    expect(allPops(HARD_FROM_LEVEL).some(pop => pop.kind === 'bomb')).toBe(true);
  });

  it('fakes out from level 3, often with a non-mole popping up straight after', () => {
    expect(fakeShare(2)).toBe(0);
    expect(fakeShare(3)).toBeGreaterThan(0);
    expect(allPops(2).some(pop => pop.peek)).toBe(false);
    for (const level of [3, HARD_FROM_LEVEL, HARD_FROM_LEVEL + 5]) {
      const pops = allPops(level);
      const peeks = pops.filter(pop => pop.peek);
      expect(peeks.length).toBeGreaterThan(0);
      // Only moles fake out, and never in a mask.
      for (const peek of peeks) expect(peek).toMatchObject({ kind: 'mole', mask: false });
    }
    const followers = SEEDS.flatMap(seed => {
      const { pops } = molesPlan(seed, HARD_FROM_LEVEL + 2);
      return pops.flatMap(peek => {
        if (!peek.peek) return [];
        const next = pops.find(pop => pop.hole === peek.hole && pop.upAt > peek.upAt);
        return next && next.upAt - peek.downAt < SINK_MS + 200 ? [next] : [];
      });
    });
    const decoys = followers.filter(pop => pop.kind !== 'mole').length;
    expect(decoys / followers.length).toBeGreaterThan(0.4);
    expect(followers.some(pop => pop.kind === 'mole')).toBe(true);
  });

  it('puts mole masks on bunnies and gnomes, only when hard', () => {
    expect(maskShare(HARD_FROM_LEVEL - 1)).toBe(0);
    expect(maskShare(HARD_FROM_LEVEL)).toBeGreaterThan(0);
    expect(allPops(HARD_FROM_LEVEL - 1).some(pop => pop.mask)).toBe(false);
    const masked = allPops(HARD_FROM_LEVEL + 2).filter(pop => pop.mask);
    expect(masked.length).toBeGreaterThan(0);
    for (const pop of masked) expect(['bunny', 'gnome']).toContain(pop.kind);
  });

  it('never asks for more than 80% of the moles in any round', () => {
    for (let level = 0; level <= 30; level += 1) {
      const bar = threshold('moles', level);
      for (const seed of SEEDS) {
        expect(bar).toBeLessThanOrEqual(0.8 * molesIn(molesPlan(seed, level).pops));
      }
    }
  });

  it('scores a point a mole, and takes them off for anything else', () => {
    expect(whackValue('mole')).toBe(1);
    expect(whackValue('bunny')).toBe(-1);
    expect(whackValue('gnome')).toBe(-1);
    expect(whackValue('bomb')).toBe(-2);
    expect(DECOY_COST.bomb).toBeGreaterThan(DECOY_COST.bunny);
  });
});
