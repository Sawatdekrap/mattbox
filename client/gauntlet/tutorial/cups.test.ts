import { expect, it, vi } from 'vitest';
import { cupSlotsAt } from '../../../src/game/gauntlet/cups';
import type { CupsPlan } from '../../../src/game/gauntlet/cups';
import type { GameContext } from '../games/context';
import { cupsTutorial } from './cups';
import { clockAt } from './script';

const runCups = vi.hoisted(() => vi.fn());
vi.mock('../games/cups', () => ({ runCups }));

it("shuffles while following, and taps once taps count, in Cup Shuffle's tutorial", () => {
  const { run, steps } = cupsTutorial();
  run({} as GameContext);
  const plan = runCups.mock.lastCall![1] as CupsPlan;
  const { swaps, pickFromMs, showMs } = plan;
  const startOf = (id: string) => steps[id].clock[0][1];
  // The whole shuffle is in the second step, and no two swaps overlap.
  expect(startOf('follow')).toBeLessThan(showMs);
  for (const [index, { atMs, ms }] of swaps.entries()) {
    expect(atMs + ms).toBeLessThanOrEqual(swaps[index + 1]?.atMs ?? startOf('tap'));
  }
  // The ball's cup passes in front whenever it moves.
  for (const { a, b, atMs } of swaps) {
    const ballSlot = cupSlotsAt(plan, atMs)[plan.ballCup];
    expect(b).not.toBe(ballSlot);
    expect(a).not.toBe(b);
  }
  expect(startOf('tap')).toBeLessThan(pickFromMs);
  expect(clockAt(steps.tap.clock, steps.tap.hand[0].down)).toBeGreaterThan(pickFromMs);
});
