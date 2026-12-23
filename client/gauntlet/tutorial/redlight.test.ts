import { expect, it, vi } from 'vitest';
import { durationMs, threshold } from '../../../src/game/gauntlet/minigames';
import { lightAt, runOutcome } from '../../../src/game/gauntlet/redlight';
import type { Hold, RedlightPlan } from '../../../src/game/gauntlet/redlight';
import type { GameContext } from '../games/context';
import { redlightTutorial } from './redlight';
import { clockAt } from './script';

const runRedlight = vi.hoisted(() => vi.fn());
vi.mock('../games/redlight', () => ({ runRedlight }));

it("is only caught by the last run in Red Light's tutorial, short of the bar", () => {
  const { run, steps } = redlightTutorial();
  run({} as GameContext);
  const plan = runRedlight.mock.lastCall![1] as RedlightPlan;
  const holds = Object.values(steps).flatMap(({ clock, hand }) =>
    hand.map(({ down, up }): Hold => ({ from: clockAt(clock, down), to: clockAt(clock, up) }))
  );
  expect(holds.map(({ from }) => lightAt(plan, from).phase.kind)).toEqual([
    'green',
    'green',
    'green',
  ]);
  // Let go before red, or the game says "Phew!".
  expect(holds.map(({ to }) => lightAt(plan, to).phase.kind)).toEqual(['green', 'warn', 'red']);

  const end = steps.caught.clock.at(-1)![1];
  expect(runOutcome(plan, holds.slice(0, 2), end).caughtMs).toBeNull();
  const outcome = runOutcome(plan, holds, end);
  expect(outcome.caughtMs).not.toBeNull();
  expect(outcome.metres).toBeLessThan(threshold('redlight', 0));
  // This minigame works out its own length, so the clock must stop short of it.
  expect(end).toBeLessThan(durationMs('redlight', 0, 0));
});
