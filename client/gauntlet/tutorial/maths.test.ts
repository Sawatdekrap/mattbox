import { expect, it, vi } from 'vitest';
import { MATHS_LOCK_MS } from '../../../src/game/gauntlet/maths';
import type { MathsPlan } from '../../../src/game/gauntlet/maths';
import { threshold } from '../../../src/game/gauntlet/minigames';
import type { GameContext } from '../games/context';
import { mathsTutorial } from './maths';

const runMaths = vi.hoisted(() => vi.fn());
vi.mock('../games/maths', () => ({ runMaths }));
// Leaves the hand's places as selectors, to check which keys it taps.
vi.mock('./anchors', () => ({
  around: vi.fn(),
  onElement: (selector: string) => selector,
}));

/** What's on each key, in the keypad's order. */
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0'];

it("gets the sums right, wrong, then right in Quick Maths' tutorial", () => {
  const { run, steps } = mathsTutorial();
  run({} as GameContext);
  const { problems } = runMaths.mock.lastCall![1] as MathsPlan;
  const taps = Object.values(steps).flatMap(({ hand }) => hand);
  const typed = taps
    .map(({ path }) => String(path[0]))
    .map(on => (on === '.key-enter' ? ' ' : KEYS[Number(/\d+/.exec(on)![0]) - 1]))
    .join('');
  const [first, second] = problems.map(problem => String(problem.answer));
  const [one, wrong, two] = typed.trim().split(' ');
  expect([one, two]).toEqual([first, second]);
  expect(wrong).not.toBe(second);
  // Reaching the bar would pop up "Safe!", which tutorials never mention.
  expect(threshold('maths', 0)).toBeGreaterThan(2);
  // The keypad ignores taps while it's locked.
  const { hand } = steps.wrong;
  expect(hand[2].down - hand[1].up).toBeGreaterThan(MATHS_LOCK_MS);
});
