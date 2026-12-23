import { describe, expect, it } from 'vitest';
import {
  formatScore,
  HARD_FROM_LEVEL,
  passes,
  QUICKDRAW_FLINCH_MS,
  QUICKDRAW_LATEST_MS,
  QUICKDRAW_NO_SHOT,
  threshold,
} from './minigames';
import {
  drawPlan,
  opponentFiresAfterMs,
  QUICKDRAW_EARLIEST_MS,
  quickdrawScore,
  TWITCH_CLEAR_MS,
  TWITCH_KINDS,
} from './quickdraw';

const SEEDS = Array.from({ length: 400 }, (_, index) => index * 7919 + 3);

describe('quick draw', () => {
  it('builds the same plan from the same seed, and a different one from another', () => {
    expect(drawPlan(42, 6)).toEqual(drawPlan(42, 6));
    expect(drawPlan(42, 6)).not.toEqual(drawPlan(43, 6));
    const draws = new Set(SEEDS.map(seed => drawPlan(seed, 0).drawAtMs));
    expect(draws.size).toBeGreaterThan(100);
  });

  it('draws 2.5 to 4.5 seconds in at low levels, with no twitches at level 0', () => {
    for (const seed of SEEDS) {
      const plan = drawPlan(seed, 0);
      expect(plan.drawAtMs).toBeGreaterThanOrEqual(2500);
      expect(plan.drawAtMs).toBeLessThanOrEqual(4500);
      expect(plan.twitches).toEqual([]);
    }
  });

  it('widens the wait as the level rises, from very short to very long', () => {
    for (const level of [0, 3, 6, 10, 30]) {
      for (const seed of SEEDS) {
        const { drawAtMs } = drawPlan(seed, level);
        expect(drawAtMs).toBeGreaterThanOrEqual(QUICKDRAW_EARLIEST_MS);
        expect(drawAtMs).toBeLessThanOrEqual(QUICKDRAW_LATEST_MS);
      }
    }
    const waits = SEEDS.map(seed => drawPlan(seed, 10).drawAtMs);
    expect(Math.min(...waits)).toBeLessThan(1500);
    expect(Math.max(...waits)).toBeGreaterThan(6500);
    expect(waits.filter(ms => ms < 1700).length).toBeGreaterThan(SEEDS.length / 20);
    expect(waits.filter(ms => ms > 6000).length).toBeGreaterThan(SEEDS.length / 20);
  });

  it('adds one twitch from level 2, and 2 to 4 when hard', () => {
    for (const seed of SEEDS) {
      expect(drawPlan(seed, 1).twitches).toHaveLength(0);
      expect(drawPlan(seed, 3).twitches).toHaveLength(1);
      // A very short wait only has room for one, but anything from 2.5 seconds fits at least two.
      const hard = drawPlan(seed, HARD_FROM_LEVEL + 6);
      expect(hard.twitches.length).toBeLessThanOrEqual(4);
      expect(hard.twitches.length).toBeGreaterThanOrEqual(hard.drawAtMs >= 2500 ? 2 : 1);
    }
    const counts = SEEDS.map(seed => drawPlan(seed, HARD_FROM_LEVEL + 6).twitches.length);
    expect(Math.max(...counts)).toBe(4);
    const early = SEEDS.map(seed => drawPlan(seed, HARD_FROM_LEVEL).twitches.length);
    expect(Math.max(...early)).toBe(2);
  });

  it('keeps twitches apart, clear of the draw, and each a different kind', () => {
    for (const level of [2, HARD_FROM_LEVEL, HARD_FROM_LEVEL + 10]) {
      for (const seed of SEEDS) {
        const { drawAtMs, twitches } = drawPlan(seed, level);
        expect(new Set(twitches.map(twitch => twitch.kind)).size).toBe(twitches.length);
        for (const twitch of twitches) {
          expect(TWITCH_KINDS).toContain(twitch.kind);
          expect(twitch.atMs).toBeGreaterThan(0);
          expect(twitch.atMs).toBeLessThanOrEqual(drawAtMs - TWITCH_CLEAR_MS);
        }
        for (let index = 1; index < twitches.length; index += 1) {
          expect(twitches[index].atMs - twitches[index - 1].atMs).toBeGreaterThanOrEqual(449);
        }
      }
    }
  });

  it('scores the reaction plus half a second a flinch, capped at no shot', () => {
    expect(quickdrawScore(234, 0)).toBeCloseTo(0.23);
    expect(quickdrawScore(236, 0)).toBeCloseTo(0.24);
    expect(quickdrawScore(300, 2)).toBeCloseTo(1.3);
    expect(quickdrawScore(null, 0)).toBe(QUICKDRAW_NO_SHOT);
    expect(quickdrawScore(null, 3)).toBe(QUICKDRAW_NO_SHOT);
    expect(quickdrawScore(2900, 1)).toBe(QUICKDRAW_NO_SHOT);
    expect(quickdrawScore(-5, 0)).toBe(0);
    expect(formatScore('quickdraw', quickdrawScore(234, 0))).toBe('0.23s');
    expect(formatScore('quickdraw', quickdrawScore(null, 0))).toBe('No shot');
  });

  it("has the opponent fire just as the player's score slips past the bar", () => {
    for (const level of [0, 4, 12]) {
      const bar = threshold('quickdraw', level);
      const after = opponentFiresAfterMs(bar, 0);
      expect(passes('quickdraw', quickdrawScore(after - 1, 0), bar)).toBe(true);
      expect(passes('quickdraw', quickdrawScore(after + 1, 0), bar)).toBe(false);
      // A flinch brings the opponent's shot half a second sooner.
      const flinched = opponentFiresAfterMs(bar, 1);
      expect(flinched).toBe(Math.max(0, after - QUICKDRAW_FLINCH_MS));
      expect(passes('quickdraw', quickdrawScore(flinched + 1, 1), bar)).toBe(false);
    }
    expect(opponentFiresAfterMs(0.3, 2)).toBe(0);
    expect(opponentFiresAfterMs(0.6, 1)).toBe(105);
  });
});
