import { describe, expect, it } from 'vitest';
import {
  ballSlotAfter,
  cupCount,
  cupSlotsAt,
  cupSpotsAt,
  cupsPlan,
  cupsScore,
  swapAt,
} from './cups';
import type { CupsPlan } from './cups';
import { durationMs, formatScore, HARD_FROM_LEVEL } from './minigames';

const SEEDS = Array.from({ length: 120 }, (_, index) => index * 7919 + 1);
const LEVELS = [0, 1, 2, 4, HARD_FROM_LEVEL, HARD_FROM_LEVEL + 3, HARD_FROM_LEVEL + 10, 40];

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const plansAt = (level: number) => SEEDS.map(seed => cupsPlan(seed, level));

/** Follows the ball swap by swap, the slow way, to check the shared helper against. */
function followBall(plan: CupsPlan): number {
  let slot = plan.ballCup;
  for (const { a, b } of plan.swaps) {
    if (slot === a) slot = b;
    else if (slot === b) slot = a;
  }
  return slot;
}

/** Swaps of the same pair as the swap before. */
const fakeOuts = (plan: CupsPlan) =>
  plan.swaps.filter((swap, index) => {
    const last = plan.swaps.at(index - 1);
    const pair = (one: { a: number; b: number }) =>
      `${Math.min(one.a, one.b)},${Math.max(one.a, one.b)}`;
    return index > 0 && last !== undefined && pair(last) === pair(swap);
  }).length;

describe('cup shuffle', () => {
  it('builds the same plan from the same seed, and a different one from another', () => {
    expect(cupsPlan(42, 3)).toEqual(cupsPlan(42, 3));
    expect(cupsPlan(42, HARD_FROM_LEVEL + 2)).toEqual(cupsPlan(42, HARD_FROM_LEVEL + 2));
    expect(cupsPlan(42, 3)).not.toEqual(cupsPlan(43, 3));
    expect(new Set(plansAt(0).map(plan => plan.ballCup)).size).toBe(3);
  });

  it('shuffles 3 cups about 5 times, slowly, at level 0', () => {
    for (const plan of plansAt(0)) {
      expect(plan.cups).toBe(3);
      expect(plan.swaps).toHaveLength(5);
      expect(fakeOuts(plan)).toBe(0);
      for (const swap of plan.swaps) {
        expect(swap.ms).toBeGreaterThanOrEqual(450);
        expect(swap.ms).toBeLessThanOrEqual(550);
      }
    }
  });

  it('keeps swaps in order, apart, between two real slots, and done 3 seconds before the end', () => {
    for (const level of LEVELS) {
      for (const plan of plansAt(level)) {
        let free = plan.showMs;
        for (const swap of plan.swaps) {
          expect(swap.a).not.toBe(swap.b);
          for (const slot of [swap.a, swap.b]) {
            expect(slot).toBeGreaterThanOrEqual(0);
            expect(slot).toBeLessThan(plan.cups);
          }
          expect(swap.atMs).toBeGreaterThanOrEqual(free);
          expect(swap.ms).toBeGreaterThanOrEqual(170);
          free = swap.atMs + swap.ms;
        }
        expect(plan.pickFromMs).toBeGreaterThanOrEqual(free);
        expect(plan.pickFromMs).toBeLessThanOrEqual(durationMs('cups', level, 1) - 3000);
      }
    }
  });

  it('adds swaps, speeds them up and adds fake-outs as the level rises', () => {
    const swaps = (level: number) => average(plansAt(level).map(plan => plan.swaps.length));
    const speed = (level: number) =>
      average(plansAt(level).flatMap(plan => plan.swaps.map(swap => swap.ms)));
    const fakes = (level: number) => average(plansAt(level).map(plan => fakeOuts(plan)));
    for (let level = 0; level < 12; level += 1) {
      expect(swaps(level + 1)).toBeGreaterThanOrEqual(swaps(level));
      expect(speed(level + 1)).toBeLessThanOrEqual(speed(level));
    }
    expect(swaps(20)).toBe(14);
    expect(speed(20)).toBeLessThan(200);
    expect(fakes(1)).toBe(0);
    expect(fakes(4)).toBeGreaterThan(0);
    expect(fakes(10)).toBeGreaterThan(fakes(4));
  });

  it('plays 4 cups when hard, then 5', () => {
    expect(cupCount(HARD_FROM_LEVEL - 1)).toBe(3);
    expect(cupCount(HARD_FROM_LEVEL)).toBe(4);
    expect(cupCount(HARD_FROM_LEVEL + 3)).toBe(5);
    expect(cupCount(40)).toBe(5);
    const hard = plansAt(HARD_FROM_LEVEL);
    for (const plan of hard) expect(plan.cups).toBe(4);
    expect(new Set(hard.map(plan => plan.ballCup)).size).toBe(4);
    const usesFourth = hard.filter(plan => plan.swaps.some(swap => Math.max(swap.a, swap.b) === 3));
    expect(usesFourth.length).toBeGreaterThan(hard.length * 0.9);
    for (const plan of plansAt(HARD_FROM_LEVEL + 3)) expect(plan.cups).toBe(5);
  });

  it('works out where the ball ends up one way, the same as following it by hand', () => {
    const answers = new Set<number>();
    for (const level of LEVELS) {
      for (const plan of plansAt(level)) {
        expect(ballSlotAfter(plan)).toBe(followBall(plan));
        expect(new Set(cupSlotsAt(plan)).size).toBe(plan.cups);
        answers.add(ballSlotAfter(plan));
      }
    }
    expect(answers.size).toBe(5);
  });

  it('swings the cups smoothly between slots, one in front and one behind', () => {
    const plan = cupsPlan(7, 3);
    const [swap] = plan.swaps;
    const before = cupSpotsAt(plan, swap.atMs - 1);
    expect(before.map(spot => spot.x)).toEqual([0, 1, 2]);
    expect(swapAt(plan, swap.atMs - 1)).toBeNull();

    const middle = cupSpotsAt(plan, swap.atMs + swap.ms / 2);
    expect(swapAt(plan, swap.atMs + swap.ms / 2)).toEqual({ index: 0, progress: 0.5 });
    expect(middle[swap.a].x).toBeCloseTo((swap.a + swap.b) / 2);
    expect(middle[swap.a].depth).toBeCloseTo(1);
    expect(middle[swap.b].depth).toBeCloseTo(-1);
    expect(Math.sign(middle[swap.a].lean)).toBe(Math.sign(swap.b - swap.a));

    const after = cupSpotsAt(plan, swap.atMs + swap.ms);
    expect(after[swap.a]).toEqual({ x: swap.b, depth: 0, lean: 0 });
    expect(after[swap.b]).toEqual({ x: swap.a, depth: 0, lean: 0 });
    expect(cupSpotsAt(plan, plan.pickFromMs).map(spot => spot.x)).toEqual(cupSlotsAt(plan));
  });

  it('scores 1 for the ball, 0 for any other cup or none', () => {
    const plan = cupsPlan(99, 4);
    const answer = ballSlotAfter(plan);
    expect(cupsScore(plan, answer)).toBe(1);
    expect(cupsScore(plan, (answer + 1) % plan.cups)).toBe(0);
    expect(cupsScore(plan, null)).toBe(0);
    expect(formatScore('cups', cupsScore(plan, answer))).toBe('Found it');
    expect(formatScore('cups', 0)).toBe('Wrong cup');
  });
});
