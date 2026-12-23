/** Slice's tutorial: drag both dots down to cut a quarter off a square, then lock it in. */
import type { Point, SplitPlan } from '../../../src/game/gauntlet/minigames';
import { DOTS_START, runSplit } from '../games/split';
import { inDrawing, onElement, pathInDrawing } from './anchors';
import { drag, tap } from './gestures';
import type { Keyframe, Spot, TutorialScript } from './script';

const PLAN: SplitPlan = {
  shape: [
    [13, 13],
    [87, 13],
    [87, 87],
    [13, 87],
  ],
  target: 25,
};

/**
 * Where each dot is dragged to: level, a quarter of the way up the square. The piece is at the
 * bottom so that it, the button and the result can all be lit at once, with the words above.
 */
const DOTS_END: readonly [Point, Point] = [
  [8, 68.5],
  [92, 68.5],
];
const pathOf = (dot: 0 | 1) => pathInDrawing('.sp-board', [DOTS_START[dot], DOTS_END[dot]]);

/** The share, and all of the drawing that the dots and the square take up. */
const shareAndBoard: Spot[] = [
  { on: onElement('.sp-target', 4), from: 0, tone: 'do', shape: 'box' },
  { on: inDrawing('.sp-board', 50, 44.5, 48), from: 0, tone: 'do', shape: 'box' },
];

/** Nothing in Slice moves by itself, so its clock can stay still. */
const still = (ms: number): Keyframe[] => [
  [0, 0],
  [ms, 0],
];

export function splitTutorial(): TutorialScript {
  return {
    run: ctx => runSplit(ctx, PLAN),
    steps: {
      share: {
        clock: still(2800),
        spots: shareAndBoard,
        hand: [],
      },
      drag: {
        clock: still(5400),
        spots: shareAndBoard,
        hand: [
          drag(pathOf(0), 1300, 2600, { from: 500 }),
          drag(pathOf(1), 3300, 4600, { until: 5200 }),
        ],
      },
      lock: {
        clock: still(3800),
        spots: [
          { on: onElement('.sp-piece, .sp-handle', 6), from: 0, tone: 'do', shape: 'box' },
          // The button goes once it's tapped, and the result drops into its place.
          { on: onElement('.sp-lock', 6), from: 0, tone: 'do', shape: 'box' },
          { on: onElement('.sp-verdict', 6), from: 1650, tone: 'do', shape: 'box' },
        ],
        hand: [tap(onElement('.sp-lock'), 1500, { from: 700, until: 2100 })],
      },
    },
  };
}
