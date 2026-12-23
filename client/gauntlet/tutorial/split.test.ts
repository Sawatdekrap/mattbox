import { expect, it, vi } from 'vitest';
import { splitScore } from '../../../src/game/gauntlet/minigames';
import type { Point, SplitPlan } from '../../../src/game/gauntlet/minigames';
import type { GameContext } from '../games/context';
import { splitTutorial } from './split';

const { runSplit, DOTS_START } = vi.hoisted(() => ({
  runSplit: vi.fn(),
  DOTS_START: [
    [10, 4],
    [90, 4],
  ],
}));
vi.mock('../games/split', () => ({ runSplit, DOTS_START }));
// Leaves the paths as points, to check where the dots end up.
vi.mock('./anchors', () => ({
  inDrawing: vi.fn(),
  onElement: vi.fn(),
  pathInDrawing: (_selector: string, points: readonly Point[]) => points,
}));

it("drags each dot to cut off exactly the share shown in Slice's tutorial", () => {
  const { run, steps } = splitTutorial();
  run({} as GameContext);
  const plan = runSplit.mock.lastCall![1] as SplitPlan;
  const paths = steps.drag.hand.map(({ path }) => path as unknown as readonly Point[]);
  expect(paths.map(path => path[0])).toEqual(DOTS_START);
  const [a, b] = paths.map(path => path.at(-1)!);
  expect(splitScore(plan, a, b)).toBe(0);
});
