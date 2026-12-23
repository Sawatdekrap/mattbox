import { expect, it, vi } from 'vitest';
import { balloonScore, press, startPumping } from '../../../src/game/gauntlet/balloon';
import type { BalloonPlan, PumpOutcome } from '../../../src/game/gauntlet/balloon';
import { threshold } from '../../../src/game/gauntlet/minigames';
import type { GameContext } from '../games/context';
import { balloonTutorial } from './balloon';
import { clockAt } from './script';

const runBalloon = vi.hoisted(() => vi.fn());
vi.mock('../games/balloon', () => ({ runBalloon }));

it("stalls just once in Balloon Pump's tutorial, and never reaches the bar", () => {
  const { run, steps } = balloonTutorial();
  run({} as GameContext);
  const plan = runBalloon.mock.lastCall![1] as BalloonPlan;
  let state = startPumping();
  const outcomes = Object.values(steps).map(({ clock, hand }) =>
    hand.map(({ side, down }): PumpOutcome => {
      const pressed = press(plan, state, side === 'left' ? 'L' : 'R', clockAt(clock, down));
      state = pressed.state;
      return pressed.outcome;
    })
  );
  expect(outcomes).toEqual([
    Array.from({ length: 4 }, () => 'pump'),
    Array.from({ length: 8 }, () => 'pump'),
    ['pump', 'stall', 'pump', 'pump', 'pump'],
  ]);
  expect(balloonScore(state)).toBeLessThan(threshold('balloon', 0));
});
