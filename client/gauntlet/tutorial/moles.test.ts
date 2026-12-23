import { expect, it, vi } from 'vitest';
import type { MolesPlan } from '../../../src/game/gauntlet/moles';
import type { GameContext } from '../games/context';
import { molesTutorial } from './moles';
import { clockAt } from './script';

const runMoles = vi.hoisted(() => vi.fn());
vi.mock('../games/moles', () => ({
  HOLES: Array.from({ length: 6 }, () => ({ x: 0, y: 0 })),
  runMoles,
}));

it("whacks moles in Whack-a-Mole's tutorial, except the one it is too slow for", () => {
  const script = molesTutorial();
  script.run({} as GameContext);
  const { pops } = runMoles.mock.lastCall![1] as MolesPlan;
  const molesUpAt = (id: string) =>
    script.steps[id].hand.map(({ down }) => {
      const ms = clockAt(script.steps[id].clock, down);
      return pops.some(pop => pop.kind === 'mole' && ms >= pop.upAt && ms < pop.downAt);
    });
  expect(molesUpAt('tap')).toEqual([true, true]);
  expect(molesUpAt('quick')).toEqual([false]);
  expect(molesUpAt('avoid')).toEqual([true]);
});
