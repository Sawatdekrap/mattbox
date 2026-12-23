import { expect, it, vi } from 'vitest';
import { moveKeeper, resolveTo, startKeeper } from '../../../src/game/gauntlet/keeper';
import type { KeeperPlan } from '../../../src/game/gauntlet/keeper';
import { threshold } from '../../../src/game/gauntlet/minigames';
import type { GameContext } from '../games/context';
import { keeperTutorial } from './keeper';
import { clockAt } from './script';

const runKeeper = vi.hoisted(() => vi.fn());
vi.mock('../games/keeper', () => ({ runKeeper }));

const AREA = { x: 0, y: 0, width: 100, height: 100 };
const stage = { getBoundingClientRect: () => AREA } as unknown as HTMLElement;

it.each([0, 100, 250])(
  "saves both balls in Goalkeeper's tutorial, short of the bar, %i ms late",
  lateMs => {
    const { run, steps } = keeperTutorial();
    run({} as GameContext);
    const plan = runKeeper.mock.lastCall![1] as KeeperPlan;
    let state = startKeeper();
    const slots = Object.values(steps).map(({ clock, hand }) => {
      for (const { path, down } of hand) {
        const way = path[0](stage)!.x < AREA.width / 2 ? -1 : 1;
        const result = moveKeeper(plan, state, way, clockAt(clock, down + lateMs));
        expect(result.moved).toBe(true);
        state = result.state;
      }
      state = resolveTo(plan, state, clock.at(-1)![1]).state;
      return state.slot;
    });
    expect(slots).toEqual([1, 2, 0]);
    expect(state).toMatchObject({ saves: 2, goals: 0 });
    expect(state.saves).toBeLessThan(threshold('keeper', 0));
  }
);
