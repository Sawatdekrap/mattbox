import { expect, it, vi } from 'vitest';
import type { CountPlan } from '../../../src/game/gauntlet/count';
import type { GameContext } from '../games/context';
import { countTutorial } from './count';
import { clockAt } from './script';

const runCount = vi.hoisted(() => vi.fn());
vi.mock('../games/count', () => ({ runCount }));
// Leaves the hand's places as selectors, to check which keys it taps.
vi.mock('./anchors', () => ({
  around: vi.fn(),
  boxInDrawing: vi.fn(),
  inStage: vi.fn(),
  onElement: (selector: string) => selector,
}));

it("types exactly how many shapes there were in Head Count's tutorial", () => {
  const { run, steps } = countTutorial();
  run({} as GameContext);
  const plan = runCount.mock.lastCall![1] as CountPlan;
  const { clock, hand } = steps.type;
  // Keys run from 1 to 9 first, so the sixth is the 6.
  expect(hand.map(({ path }) => path[0])).toEqual([
    `.key:nth-child(${plan.shapes.length})`,
    '.key-enter',
  ]);
  // The keypad only comes in once the shapes have popped in, stayed up and gone.
  expect(clockAt(clock, hand[0].down)).toBeGreaterThan(150 + plan.flashMs + 260);
});
