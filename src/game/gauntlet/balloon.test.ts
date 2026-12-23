import { describe, expect, it } from 'vitest';
import { BALLOON_COLORS, balloonPlan, balloonScore, leakTo, press, startPumping } from './balloon';
import type { BalloonPlan, PumpOutcome, PumpSide, PumpState } from './balloon';
import { cleanScore, formatScore, HARD_FROM_LEVEL, passes, threshold } from './minigames';

const SEEDS = Array.from({ length: 200 }, (_, index) => index * 7919 + 3);

/** Plays presses, each a side and a time in ms from the start, then leaks up to `endMs`. */
function play(
  plan: BalloonPlan,
  presses: readonly [PumpSide, number][],
  endMs = 0
): { state: PumpState; outcomes: PumpOutcome[] } {
  let state = startPumping();
  const outcomes: PumpOutcome[] = [];
  for (const [side, atMs] of presses) {
    const result = press(plan, state, side, atMs);
    state = result.state;
    outcomes.push(result.outcome);
  }
  return { state: leakTo(plan, state, endMs), outcomes };
}

/** `count` presses that alternate sides, starting on the left, `everyMs` apart. */
const alternating = (count: number, everyMs = 100, fromMs = 0): [PumpSide, number][] =>
  Array.from({ length: count }, (_, index) => [index % 2 ? 'R' : 'L', fromMs + index * everyMs]);

const easy = balloonPlan(1, 0);

describe('balloon pump', () => {
  it('builds the same plan from the same seed, and different colours from others', () => {
    expect(balloonPlan(42, 6)).toEqual(balloonPlan(42, 6));
    const colors = new Set(SEEDS.map(seed => balloonPlan(seed, 0).color));
    expect(colors.size).toBe(BALLOON_COLORS.length);
    expect(SEEDS.some(seed => balloonPlan(seed, 3).color !== balloonPlan(42, 3).color)).toBe(true);
  });

  it('stalls for about half a second with no leak until hard', () => {
    expect(balloonPlan(7, 0)).toMatchObject({ stallMs: 500, leakPerSecond: 0 });
    for (let level = 0; level < HARD_FROM_LEVEL; level += 1) {
      const plan = balloonPlan(7, level);
      expect(plan.leakPerSecond).toBe(0);
      expect(plan.stallMs).toBeGreaterThanOrEqual(500);
      expect(plan.stallMs).toBeLessThan(700);
    }
  });

  it('stalls longer and leaks faster as the level rises, from the hard variant on', () => {
    expect(balloonPlan(7, HARD_FROM_LEVEL)).toMatchObject({ stallMs: 900, leakPerSecond: 1 });
    for (let level = 0; level < 40; level += 1) {
      const now = balloonPlan(7, level);
      const next = balloonPlan(7, level + 1);
      expect(next.stallMs).toBeGreaterThanOrEqual(now.stallMs);
      expect(next.leakPerSecond).toBeGreaterThanOrEqual(now.leakPerSecond);
    }
    const top = balloonPlan(7, 40);
    expect(top.leakPerSecond).toBe(3);
    expect(top.stallMs).toBeLessThanOrEqual(1200);
    expect(balloonPlan(7, HARD_FROM_LEVEL + 4).leakPerSecond).toBe(2);
  });

  it('counts every press when the sides alternate', () => {
    const { state, outcomes } = play(easy, alternating(30));
    expect(outcomes.every(outcome => outcome === 'pump')).toBe(true);
    expect(state.pumps).toBe(30);
    expect(balloonScore(state)).toBe(30);
    expect(state.stalls).toBe(0);
  });

  it('stalls on the same side twice, ignores presses until it clears, then takes either side', () => {
    const plan = balloonPlan(1, 0);
    const { state, outcomes } = play(plan, [
      ['L', 0],
      ['R', 100],
      ['R', 200],
      ['L', 300],
      ['R', 699],
      ['R', 700],
      ['L', 800],
    ]);
    expect(outcomes).toEqual(['pump', 'pump', 'stall', 'stalled', 'stalled', 'pump', 'pump']);
    expect(state.stalls).toBe(1);
    expect(balloonScore(state)).toBe(4);
    // A stall right at the start: the first press can be either side, but not the same one twice.
    expect(
      play(plan, [
        ['R', 0],
        ['R', 50],
      ]).outcomes
    ).toEqual(['pump', 'stall']);
  });

  it('leaks air when hard, but never below empty', () => {
    const plan = balloonPlan(1, HARD_FROM_LEVEL);
    // 20 pumps in 2 seconds, less 7 seconds of leaking at 1 pump a second.
    const { state } = play(plan, alternating(20), 7000);
    expect(state.pumps).toBe(20);
    expect(balloonScore(state)).toBe(13);
    // Long after it has gone flat, it's at 0, and the next pumps count in full.
    const flat = leakTo(plan, state, 60_000);
    expect(balloonScore(flat)).toBe(0);
    let refill = flat;
    for (const [side, atMs] of alternating(5, 100, 60_000)) {
      refill = press(plan, refill, side, atMs).state;
    }
    expect(balloonScore(leakTo(plan, refill, 60_400))).toBe(5);
    // An easy balloon doesn't leak at all.
    expect(balloonScore(play(easy, alternating(10), 10_000).state)).toBe(10);
  });

  it('keeps leaking through a stall', () => {
    const plan = balloonPlan(1, HARD_FROM_LEVEL + 4);
    const { state, outcomes } = play(plan, [...alternating(10), ['R', 1000], ['L', 1500]], 2000);
    expect(outcomes.at(-2)).toBe('stall');
    expect(outcomes.at(-1)).toBe('stalled');
    // 10 pumps, less 2 a second for the whole 2 seconds, the stall included.
    expect(state.air).toBeCloseTo(10 - 2 * 2);
    expect(balloonScore(state)).toBe(6);
  });

  it('scores against the bar and formats as pumps', () => {
    const bar = threshold('balloon', 0);
    expect(passes('balloon', balloonScore(play(easy, alternating(bar)).state), bar)).toBe(true);
    expect(passes('balloon', balloonScore(play(easy, alternating(bar - 1)).state), bar)).toBe(
      false
    );
    expect(formatScore('balloon', 1)).toBe('1 pump');
    expect(formatScore('balloon', 42)).toBe('42 pumps');
    expect(cleanScore('balloon', 5000)).toBe(999);
  });
});
