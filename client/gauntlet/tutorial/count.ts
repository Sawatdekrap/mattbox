/** Head Count's tutorial: six shapes flash up and vanish, then the hand types 6 and locks it in. */
import type { CountKind, CountPlan, CountShape } from '../../../src/game/gauntlet/count';
import { runCount } from '../games/count';
import { around, boxInDrawing, inStage, onElement } from './anchors';
import { tap } from './gestures';
import { keepClear } from './script';
import type { TutorialScript } from './script';

const shape = (
  x: number,
  y: number,
  size: number,
  kind: CountKind,
  color: string,
  angle = 0
): CountShape => ({ x, y, size, kind, color, angle });

/** Kinds and sizes are mixed, as in later rounds. All sit high on the board: the words go below. */
const PLAN: CountPlan = {
  shapes: [
    shape(0.17, 0.11, 0.18, 'star', '#ffd23f', 10),
    shape(0.52, 0.1, 0.12, 'circle', '#ff3d7f'),
    shape(0.84, 0.15, 0.16, 'square', '#4dd8ff', 20),
    shape(0.3, 0.31, 0.09, 'triangle', '#2ee6a6', 30),
    shape(0.58, 0.29, 0.18, 'circle', '#c9a7ff'),
    shape(0.82, 0.39, 0.09, 'star', '#ff8a3d', 40),
  ],
  flashMs: 2600,
};

/** The fuse or the tally above the board, and the part of the board with shapes on it. */
const shapes = around(onElement('.hc-top', -3), boxInDrawing('.hc-board', 1, 0, 98, 66));

export function countTutorial(): TutorialScript {
  return {
    run: ctx => runCount(ctx, PLAN),
    steps: {
      // The shapes flash up at 0 on the game's clock. The fuse runs by itself, so the clock must too.
      // It ends with the keypad in place, so the next step's card can tell where to go.
      count: {
        clock: [
          [0, -1300],
          [4650, 3350],
        ],
        spots: [
          // Closes as they poof away, before the keypad takes their place.
          { on: shapes, from: 1150, until: 4050, tone: 'do', shape: 'box' },
          // The fuse pushes the board down as it comes in.
          keepClear(boxInDrawing('.hc-board', 1, 0, 98, 73), 4650),
        ],
        hand: [],
      },
      type: {
        clock: [
          [0, 3350],
          [3600, 3350],
        ],
        spots: [
          {
            // The number has room to spare above it, which the card needs on a small phone.
            on: around(onElement('.hc-readout', -14), onElement('.keypad, .hc-hint', 6)),
            from: 0,
            tone: 'do',
            shape: 'box',
          },
        ],
        hand: [
          tap(onElement('.key:nth-child(6)'), 1500, { from: 700, until: 2400 }),
          tap(onElement('.key-enter'), 3100),
        ],
      },
      // The shapes are back, and wait to be counted out until the words have been read.
      close: {
        clock: [
          [0, 3350],
          [700, 3350],
          [3300, 5950],
        ],
        spots: [
          { on: shapes, from: 0, tone: 'do', shape: 'box' },
          // The result pushes the board down as it comes in.
          keepClear(inStage(0, 0, 1, 0.52), 3300),
        ],
        hand: [],
      },
    },
  };
}
