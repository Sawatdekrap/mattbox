/** Balloon Pump's tutorial: pump side to side, then faster, then hit one side twice and stall. */
import type { BalloonPlan } from '../../../src/game/gauntlet/balloon';
import { runBalloon } from '../games/balloon';
import { half, inStage } from './anchors';
import { tap, tapSides } from './gestures';
import type { Spot, TutorialScript } from './script';

/** The longest stall there is, so there's time to see it. */
const PLAN: BalloonPlan = { stallMs: 1200, leakPerSecond: 0, color: '#ffd23f' };

/** Everything lit is below this share of the way down: the words go above. */
const TOP = 0.25;
const halves = (['left', 'right'] as const).map(
  (side): Spot => ({ on: half(side, TOP), from: 0, tone: 'do', shape: 'box' })
);
/** The balloon and both pumps in one, so nothing cuts across the balloon as it grows. */
const everything: Spot = {
  on: inStage(0.02, TOP, 0.96, 0.98 - TOP),
  from: 0,
  tone: 'do',
  shape: 'box',
};

/** Low on the pumps, clear of the balloon, and in from the edge so "Same side!" fits by the finger. */
const left = inStage(0.3, 0.86);
const right = inStage(0.7, 0.86);

export function balloonTutorial(): TutorialScript {
  // The balloon sways and swells on the game's clock, so it always runs at its real speed.
  return {
    run: ctx => runBalloon(ctx, PLAN),
    steps: {
      turns: {
        clock: [
          [0, 0],
          [3400, 3400],
        ],
        spots: halves,
        hand: tapSides(left, right, 1200, 4, 500),
      },
      fast: {
        clock: [
          [0, 3400],
          [3200, 6600],
        ],
        spots: [everything],
        hand: tapSides(left, right, 1000, 8, 230),
      },
      stall: {
        clock: [
          [0, 6600],
          [4700, 11300],
        ],
        spots: [everything],
        // The left side twice on purpose. Once the stall is over, it goes back to taking turns.
        hand: [
          tap(left, 1400, { side: 'left' }),
          tap(left, 1900, { side: 'left' }),
          ...tapSides(left, right, 3300, 3, 350),
        ],
      },
    },
  };
}
