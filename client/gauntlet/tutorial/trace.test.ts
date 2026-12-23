import { expect, it, vi } from 'vitest';
import type { Point } from '../../../src/game/gauntlet/minigames';
import { traceScore } from '../../../src/game/gauntlet/trace';
import type { TracePlan } from '../../../src/game/gauntlet/trace';
import type { GameContext } from '../games/context';
import { fingerAt } from './gestures';
import type { Touch } from './gestures';
import { traceTutorial } from './trace';

const { runTrace } = vi.hoisted(() => ({ runTrace: vi.fn() }));
vi.mock('../games/trace', () => ({ runTrace }));
// Leaves the path as points, to check what gets drawn.
vi.mock('./anchors', () => ({
  boxInDrawing: vi.fn(),
  onElement: vi.fn(),
  pathInDrawing: (_selector: string, points: readonly Point[]) => points,
}));

it.each([60, 15])("draws a perfect trace in Trace It's tutorial at %i frames a second", fps => {
  const { run, steps } = traceTutorial();
  run({} as GameContext);
  const { shape, closed } = runTrace.mock.lastCall![1] as TracePlan;
  expect(steps.draw.hand).toHaveLength(1);
  const stroke = steps.draw.hand[0] as unknown as Touch;
  const drawing: Point[] = [];
  for (let ms = stroke.down; ms < stroke.up; ms += 1000 / fps) drawing.push(fingerAt(stroke, ms));
  drawing.push(fingerAt(stroke, stroke.up));
  // Under 3% off is perfect. Any more and the minigame says what the bar was.
  expect(traceScore(shape, closed, drawing)).toBeLessThan(3);
});
