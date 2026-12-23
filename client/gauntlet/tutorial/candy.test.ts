import { expect, it, vi } from 'vitest';
import { CANDY_SETTLE_MS, CANDY_TARGET, lidAt } from '../../../src/game/gauntlet/minigames';
import type { CandyPlan } from '../../../src/game/gauntlet/minigames';
import type { GameContext } from '../games/context';
import { candyTutorial } from './candy';
import { clockAt } from './script';

const { runCandy } = vi.hoisted(() => ({ runCandy: vi.fn() }));
vi.mock('../games/candy', () => ({ runCandy }));

it("fills the jar to exactly 100 in Candy Jar's tutorial, and never taps the shut lid", () => {
  const { run, steps } = candyTutorial();
  run({} as GameContext);
  const [, plan, startWith] = runCandy.mock.lastCall as [GameContext, CandyPlan, number];
  const taps = Object.values(steps).flatMap(({ clock, hand }) =>
    hand.map(({ down }) => clockAt(clock, down))
  );
  expect(startWith + taps.length).toBe(CANDY_TARGET);
  for (const ms of taps) expect(lidAt(plan, ms)).toBe('open');
  // The lid shuts during its own step, and there's time at the end for the jar to count as done.
  const { clock } = steps.lid;
  expect(plan.lids[0].warnAt).toBeGreaterThanOrEqual(clock[0][1]);
  expect(plan.lids[0].openAt).toBeLessThan(clock.at(-1)![1]);
  expect(steps.stop.clock.at(-1)![1]).toBeGreaterThan(taps.at(-1)! + CANDY_SETTLE_MS);
});
