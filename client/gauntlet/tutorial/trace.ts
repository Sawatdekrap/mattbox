/** Trace It's tutorial: remember a heart, draw it back in one go, then see how close it was. */
import type { Point } from '../../../src/game/gauntlet/minigames';
import { fitted, rawShape } from '../../../src/game/gauntlet/trace';
import type { TracePlan } from '../../../src/game/gauntlet/trace';
import { runTrace } from '../games/trace';
import { boxInDrawing, onElement, pathInDrawing } from './anchors';
import { drag } from './gestures';
import type { Anchor, Spot, TutorialScript } from './script';

/** Above the middle of the square, so the words fit under it once the score shows over it. */
const SIZE = 52;
const [CX, CY] = [50, 36];

const { points, closed } = rawShape('heart', () => 0);
const PLAN: TracePlan = { kind: 'heart', shape: fitted(points, SIZE, CX, CY), closed };

/** Once round the heart, wobbling a little either side of it as a real finger would. */
const DRAWN: Point[] = [...PLAN.shape, PLAN.shape[0]].map(([x, y], index) => {
  const out = 1 + 0.05 * Math.sin((index / PLAN.shape.length) * Math.PI * 6);
  return [CX + (x - CX) * out, CY + (y - CY) * out];
});

/**
 * The score, and a little more below it, as the verdict that drops in hangs out of its space. Not
 * measured from the verdict, which starts out bigger than the screen.
 */
const result: Anchor = stage => {
  const box = onElement('.tr-top', -4)(stage);
  return box && { ...box, height: box.height + 20 };
};

const heart: Spot = {
  on: boxInDrawing('.tr-board', CX - 33, CY - 31, 66, 62),
  from: 0,
  tone: 'do',
  shape: 'box',
};

export function traceTutorial(): TutorialScript {
  return {
    run: ctx => runTrace(ctx, PLAN),
    steps: {
      look: {
        clock: [
          [0, 0],
          [3000, 3000],
        ],
        spots: [heart],
        hand: [],
      },
      draw: {
        // The score starts to count up as the finger lifts, so it waits there for the next step.
        clock: [
          [0, 3000],
          [4850, 7850],
          [5000, 7850],
        ],
        spots: [heart],
        hand: [drag(pathInDrawing('.tr-board', DRAWN), 1400, 4850, { from: 500 })],
      },
      match: {
        clock: [
          [0, 7850],
          [900, 7850],
          [3700, 10_650],
        ],
        spots: [heart, { on: result, from: 0, tone: 'do', shape: 'box' }],
        hand: [],
      },
    },
  };
}
