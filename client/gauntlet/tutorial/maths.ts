/** Quick Maths' tutorial: one sum right, then the next one wrong, which has to be put right. */
import type { MathsPlan } from '../../../src/game/gauntlet/maths';
import { threshold } from '../../../src/game/gauntlet/minigames';
import { runMaths } from '../games/maths';
import { around, onElement } from './anchors';
import { tap } from './gestures';
import type { Spot, TutorialScript } from './script';

/** One of each kind of sum, as in later rounds. The last only slides in as the tutorial ends. */
const PLAN: MathsPlan = {
  problems: [
    { a: 3, b: 4, op: '+', answer: 7 },
    { a: 2, b: 5, op: '×', answer: 10 },
    { a: 9, b: 3, op: '−', answer: 6 },
  ],
};

/** Keys run from 1 to 9, then backspace, 0 and the tick. */
const key = (digit: number) => onElement(`.key:nth-child(${digit || 11})`);
const tick = onElement('.key-enter');

/** The sum and the keypad, for the whole step. */
const board: Spot = {
  on: around(onElement('.qm-card', 0), onElement('.keypad', 6)),
  from: 0,
  tone: 'do',
  shape: 'box',
};

export function mathsTutorial(): TutorialScript {
  return {
    // The first bar is only two sums, so it borrows a later one, which it never reaches.
    run: ctx => runMaths({ ...ctx, threshold: threshold('maths', 2) }, PLAN),
    steps: {
      type: {
        clock: [
          [0, 0],
          [3200, 3200],
        ],
        spots: [board],
        hand: [tap(key(7), 2000, { from: 1100, until: 2800 })],
      },
      tick: {
        clock: [
          [0, 3200],
          [3300, 6500],
        ],
        spots: [board],
        hand: [tap(tick, 1500, { from: 700, until: 2300 })],
      },
      // Adds when it should times. The lock runs on a real timer, and is over well before the hand
      // types again. It ends on two points, as a third would reach the bar and say so.
      wrong: {
        clock: [
          [0, 6500],
          [5300, 11_800],
        ],
        spots: [board],
        hand: [
          tap(key(7), 1500, { from: 700 }),
          tap(tick, 2200),
          tap(key(1), 3400),
          tap(key(0), 3900),
          tap(tick, 4400, { until: 5000 }),
        ],
      },
    },
  };
}
