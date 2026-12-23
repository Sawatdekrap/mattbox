/** Candy Jar's tutorial: fill it fast, wait while the lid is shut, then stop dead at 100. */
import { CANDY_TARGET } from '../../../src/game/gauntlet/minigames';
import type { CandyPlan } from '../../../src/game/gauntlet/minigames';
import { runCandy } from '../games/candy';
import { around, boxInDrawing, inDrawing, onElement } from './anchors';
import { tapFast } from './gestures';
import type { Spot, TutorialScript } from './script';

/** On the game's clock, which starts 700 ms into the first step and then keeps time with it. */
const PLAN: CandyPlan = { lids: [{ warnAt: 3000, shutAt: 3800, openAt: 5900 }] };

/** How many candies each step drops in. The jar starts with the rest, so the last one makes 100. */
const FILL_TAPS = 9;
const LID_TAPS = 3;
const STOP_TAPS = 6;
const START_WITH = CANDY_TARGET - FILL_TAPS - LID_TAPS - STOP_TAPS;

/** Just under the jar's neck, clear of the lid. */
const jar = inDrawing('.cj-jar', 100, 92);
const count = onElement('.cj-count', 4);
/** The count, and the jar down to where the candies land. The words go over the rest of it. */
const countAndJar = (from: number): Spot => ({
  on: around(count, boxInDrawing('.cj-jar', 6, 0, 188, 158)),
  from,
  tone: 'do',
  shape: 'box',
});

export function candyTutorial(): TutorialScript {
  return {
    run: ctx => runCandy(ctx, PLAN, START_WITH),
    steps: {
      fill: {
        clock: [
          [0, 0],
          [700, 0],
          [3500, 2800],
        ],
        spots: [countAndJar(0)],
        hand: tapFast(jar, 1400, FILL_TAPS, 190, { from: 700 }),
      },
      lid: {
        clock: [
          [0, 2800],
          [4500, 7300],
        ],
        spots: [
          { on: count, from: 0, until: 3100, tone: 'do', shape: 'box' },
          // It rattles from 200, and is shut from 1000 to 3100.
          {
            on: boxInDrawing('.cj-jar', 22, 4, 156, 80),
            from: 150,
            until: 3100,
            tone: 'dont',
            shape: 'box',
          },
          countAndJar(3000),
        ],
        hand: tapFast(jar, 3600, LID_TAPS, 190, { from: 2700 }),
      },
      stop: {
        clock: [
          [0, 7300],
          [3900, 11200],
        ],
        spots: [countAndJar(0)],
        hand: tapFast(jar, 1200, STOP_TAPS, 230, { from: 500 }),
      },
    },
  };
}
