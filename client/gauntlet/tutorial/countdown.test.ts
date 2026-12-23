import { expect, it, vi } from 'vitest';
import { countdownReading } from '../../../src/game/gauntlet/minigames';
import type { CountdownPlan } from '../../../src/game/gauntlet/minigames';
import type { GameContext } from '../games/context';
import { countdownTutorial } from './countdown';
import { clockAt } from './script';

const runCountdown = vi.hoisted(() => vi.fn());
vi.mock('../games/countdown', () => ({ runCountdown }));

it("taps right on zero in Zero In's tutorial, even if a frame comes late", () => {
  const { run, steps } = countdownTutorial();
  run({} as GameContext);
  const plan = runCountdown.mock.lastCall![1] as CountdownPlan;
  const { clock, hand } = steps.tap;
  expect(hand).toHaveLength(1);
  for (const lateMs of [0, 100]) {
    const ms = clockAt(clock, hand[0].down + lateMs);
    expect(ms).toBe(plan.zeroMs);
    expect(countdownReading(plan, ms)).toBe(0);
  }
});

it('shows the jump before the timer vanishes', () => {
  const { run, steps } = countdownTutorial();
  run({} as GameContext);
  const plan = runCountdown.mock.lastCall![1] as CountdownPlan;
  const [{ atMs }] = plan.jumps;
  expect(atMs).toBeGreaterThan(steps.jump.clock[0][1]);
  expect(steps.jump.clock.at(-1)![1]).toBeGreaterThan(atMs);
  expect(steps.jump.clock.at(-1)![1]).toBeLessThan(plan.fadeAfterMs);
});
