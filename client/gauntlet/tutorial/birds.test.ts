import { expect, it, vi } from 'vitest';
import {
  clampCamera,
  framing,
  inSightAt,
  START_CAMERA,
  START_FOCUS,
  startBirds,
  takePhoto,
  VIEW_H,
  VIEW_W,
} from '../../../src/game/gauntlet/birds';
import type { BirdsPlan, PhotoOutcome } from '../../../src/game/gauntlet/birds';
import type { GameContext } from '../games/context';
import { birdsTutorial } from './birds';
import { clockAt } from './script';

const runBirds = vi.hoisted(() => vi.fn());
vi.mock('../games/birds', () => ({ runBirds }));

const RING_WIDTH = 240;

/** A viewfinder at one pixel to a scene unit, and a focus ring, for the script to find. */
const sizes: Record<string, [number, number]> = {
  '.bw-scene': [VIEW_W, VIEW_H],
  '.bw-ring': [RING_WIDTH, 60],
};
const stage = {
  querySelectorAll: (selector: string) => {
    const [right, bottom] = sizes[selector];
    const rect = { left: 0, top: 0, right, bottom };
    return [{ getClientRects: () => [rect], getBoundingClientRect: () => rect }];
  },
} as unknown as HTMLElement;

it("finds, focuses on and snaps both birds in Birdwatching's tutorial, without passing the bar", () => {
  const { run, steps } = birdsTutorial();
  run({} as GameContext);
  const [ctx, plan] = runBirds.mock.lastCall! as [GameContext, BirdsPlan];
  // Neither bird is there to see until it's looked for: the second hasn't come yet.
  const [first, second] = plan.perches;
  expect(framing(first, START_CAMERA)).toBe('out');
  expect(inSightAt(second, steps.look.clock.at(-1)![1])).toBe(false);

  let camera = START_CAMERA;
  let focus = START_FOCUS;
  let state = startBirds();
  const outcomes: PhotoOutcome[] = [];
  for (const [id, { clock, hand }] of Object.entries(steps)) {
    for (const { kind, path, down } of hand) {
      if (kind === 'tap') {
        const photo = takePhoto(plan, state, { focus, camera, ms: clockAt(clock, down) });
        state = photo.state;
        outcomes.push(photo.outcome);
        continue;
      }
      // As the game does it: the view follows the finger, and so does the ring's surface.
      const [start, end] = path.map(anchor => anchor(stage)!);
      if (id === 'focus') focus -= (end.x - start.x) / RING_WIDTH;
      else camera = clampCamera({ x: camera.x - end.x + start.x, y: camera.y - end.y + start.y });
    }
  }
  expect(outcomes).toEqual(['caught', 'caught']);
  expect(state.snapped).toEqual([0, 1]);
  expect(state.snapped.length).toBeLessThan(ctx.threshold);
});
