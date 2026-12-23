/** Zero In's tutorial: one go at it, with a jump and the timer vanishing, tapped right on zero. */
import type { CountdownPlan } from '../../../src/game/gauntlet/minigames';
import { runCountdown } from '../games/countdown';
import { inStage, onElement } from './anchors';
import { tap } from './gestures';
import { keepClear } from './script';
import type { Spot, TutorialScript } from './script';

/** The jump comes while the numbers can still be seen, so its effect can too. */
const PLAN: CountdownPlan = {
  from: 5,
  fadeAfterMs: 2000,
  jumps: [{ atMs: 1500, delta: 1 }],
  zeroMs: 6000,
};

const face: Spot = { on: onElement('.cd-face'), from: 0, tone: 'do' };

export function countdownTutorial(): TutorialScript {
  return {
    run: ctx => runCountdown(ctx, PLAN),
    steps: {
      watch: {
        clock: [
          [0, 0],
          [1700, 0],
          [3000, 1300],
        ],
        spots: [face],
        hand: [],
      },
      jump: {
        clock: [
          [0, 1300],
          [1100, 1300],
          [1600, 1800],
          [2900, 1800],
        ],
        spots: [face],
        hand: [],
      },
      // From here it runs at its real speed right up to the tap, so people can count along.
      vanish: {
        clock: [
          [0, 1800],
          [1100, 1800],
          [3000, 3700],
        ],
        spots: [face],
        hand: [],
      },
      tap: {
        // Stops on zero a moment before the finger lands, so a slow frame can't make it late.
        clock: [
          [0, 3700],
          [2300, 6000],
          [3800, 6000],
        ],
        // The face drops a little on the tap, as the hint below it goes, so the card allows for it.
        spots: [face, keepClear(onElement('.cd-face', 30), 3800)],
        // Low on the face, clear of the numbers.
        hand: [tap(inStage(0.62, 0.56), 2340, { from: 1400, until: 2900 })],
      },
    },
  };
}
