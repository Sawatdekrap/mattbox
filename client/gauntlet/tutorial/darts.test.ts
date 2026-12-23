import { expect, it, vi } from 'vitest';
import { canThrow, FLIGHT_MS, land, startDarts } from '../../../src/game/gauntlet/darts';
import type { DartsPlan } from '../../../src/game/gauntlet/darts';
import { threshold } from '../../../src/game/gauntlet/minigames';
import type { GameContext } from '../games/context';
import { dartsTutorial } from './darts';
import { clockAt } from './script';

const runDarts = vi.hoisted(() => vi.fn());
vi.mock('../games/darts', () => ({ runDarts }));

it.each([0, 50, 100])(
  "sticks two darts, clashes twice, then fills the wheel in Dart Wheel's tutorial, %i ms late",
  lateMs => {
    const { run, steps } = dartsTutorial();
    run({} as GameContext);
    const plan = runDarts.mock.lastCall![1] as DartsPlan;
    let state = startDarts();
    const outcomes = (id: string) =>
      steps[id].hand.map(({ down }) => {
        const ms = clockAt(steps[id].clock, down + lateMs);
        expect(canThrow(state, ms)).toBe(true);
        const result = land(plan, state, ms + FLIGHT_MS);
        state = result.state;
        return result.outcome;
      });
    expect(outcomes('throw')).toEqual(['stuck', 'stuck']);
    expect(outcomes('clash')).toEqual(['pin', 'dart']);
    expect(outcomes('fill')).toEqual(['stuck', 'filled', 'stuck']);
    expect(state.score).toBe(5);
    expect(state.score).toBeLessThan(threshold('darts', 0));
  }
);
