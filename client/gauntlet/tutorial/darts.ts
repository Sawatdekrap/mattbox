/** Dart Wheel's tutorial: stick two darts, clang off a pin and a dart, then fill the wheel. */
import { FLIGHT_MS, IMPACT_ANGLE, normalize, SPIN_UP_MS } from '../../../src/game/gauntlet/darts';
import type { DartsPin, DartsPlan, DartsWheel } from '../../../src/game/gauntlet/darts';
import { runDarts } from '../games/darts';
import { around, inDrawing, inStage } from './anchors';
import { tap } from './gestures';
import type { Spot, TutorialScript } from './script';

/** Slow enough that a frame or two either way doesn't change what a dart hits. */
const SPEED = 80;

const wheel = (needed: number, look: number, pins: DartsPin[]): DartsWheel => ({
  needed,
  pins,
  spin: [
    { atMs: 0, ms: SPIN_UP_MS, from: 0, to: SPEED, angle: 0 },
    { atMs: SPIN_UP_MS, ms: 60_000, from: SPEED, to: SPEED, angle: (SPEED * SPIN_UP_MS) / 2000 },
  ],
  look,
});

/** Where on the first wheel a dart thrown at this time on the game's clock lands. */
const thrownAt = (ms: number) =>
  normalize(IMPACT_ANGLE - (SPEED * (ms + FLIGHT_MS - SPIN_UP_MS / 2)) / 1000);

/** The first pin is the one to hit. It's aimed a little late, as a touch lands on the next frame. */
const PLAN: DartsPlan = {
  wheels: [
    wheel(4, 0, [
      { angle: thrownAt(5240), arc: 24 },
      { angle: thrownAt(8000), arc: 16 },
    ]),
    wheel(4, 1, [{ angle: 300, arc: 16 }]),
  ],
};

/** The wheel, in its own units, which don't turn with it, down to the hand. The words go above. */
const board: Spot = {
  on: around(inDrawing('.dw-scene > g', 0, 0, 36), inStage(0.03, 0.9, 0.94, 0.08)),
  from: 0,
  tone: 'do',
  shape: 'box',
};
/** The pin and the dart to be hit. These find them in the wheel's own units, so they turn with it. */
const pin = inDrawing('.dw-wheel g:nth-last-child(2) > .dw-pin', 0, -34, 8);
const stuckDart = inDrawing('.dw-wheel g:nth-child(2) > .dw-dart', 0, 10, 11);
/** Beside the dart in hand, clear of its way up. */
const thumb = inStage(0.68, 0.84);

export function dartsTutorial(): TutorialScript {
  // The clock always runs at its real speed: a wheel that stopped and started would mislead.
  return {
    run: ctx => runDarts(ctx, PLAN),
    steps: {
      throw: {
        clock: [
          [0, 0],
          [3600, 3600],
        ],
        spots: [board],
        hand: [tap(thumb, 1700), tap(thumb, 2600)],
      },
      // Hits a pin, then the second dart as it comes round again, both on purpose.
      clash: {
        clock: [
          [0, 3600],
          [4700, 8300],
        ],
        spots: [
          board,
          { on: pin, from: 400, until: 1650, tone: 'dont' },
          { on: stuckDart, from: 2850, until: 3550, tone: 'dont' },
        ],
        hand: [tap(thumb, 1600), tap(thumb, 3500)],
      },
      // Two more fill it, and one goes in the next. That's five in all, short of the first bar.
      fill: {
        clock: [
          [0, 8300],
          [4300, 12600],
        ],
        spots: [board],
        hand: [tap(thumb, 1100), tap(thumb, 1900), tap(thumb, 3400)],
      },
    },
  };
}
