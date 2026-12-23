/** Cup Shuffle's tutorial: one slow shuffle, with the ball's cup lit all the way, then tapped. */
import type { CupsPlan, CupsSwap } from '../../../src/game/gauntlet/cups';
import { runCups } from '../games/cups';
import { boxInDrawing, onElement } from './anchors';
import { tap } from './gestures';
import { keepClear } from './script';
import type { Spot, TutorialScript } from './script';

const SHOW_MS = 2200;
const SWAP_MS = 600;
const SWAP_EVERY_MS = 700;

/** Slot a's cup passes in front, so the ball's cup is never lost behind another. */
const swap = (a: number, b: number, index: number): CupsSwap => ({
  a,
  b,
  atMs: SHOW_MS + index * SWAP_EVERY_MS,
  ms: SWAP_MS,
});

/** The ball goes from the middle to the right, sits one out, crosses to the left and comes back. */
const PLAN: CupsPlan = {
  cups: 3,
  ballCup: 1,
  showMs: SHOW_MS,
  swaps: [swap(1, 2, 0), swap(0, 1, 1), swap(2, 0, 2), swap(0, 1, 3)],
  pickFromMs: 5100,
};

/** The ball's cup wherever it goes, and the ball too, which shows when the cup lifts. */
const ballCup = onElement('.cs-cup:has(.cs-ballg) :is(.cs-body, .cs-rim), .cs-ballg', 6);
/** A box, as a round light would cut off the corners of the rim. */
const itsCup: Spot = { on: ballCup, from: 0, tone: 'do', shape: 'box' };

/** All of the table, so the card stays below it throughout, clear of a lifted cup. */
const table = boxInDrawing('.cs-table', 0, -6, 100, 100);

export function cupsTutorial(): TutorialScript {
  return {
    run: ctx => runCups(ctx, PLAN),
    steps: {
      // The cup lifts at 0 on the game's clock, and is back down before the clock stops.
      watch: {
        clock: [
          [0, -700],
          [2890, 2190],
          [3100, 2190],
        ],
        spots: [{ ...itsCup, from: 300 }, keepClear(table, 3100)],
        hand: [],
      },
      // The shuffle waits until the words have been read.
      follow: {
        clock: [
          [0, 2190],
          [900, 2190],
          [3800, 5090],
          [4000, 5090],
        ],
        spots: [itsCup, keepClear(table, 4000)],
        hand: [],
      },
      tap: {
        clock: [
          [0, 5090],
          [3500, 8590],
        ],
        spots: [itsCup, keepClear(table, 3500)],
        hand: [tap(ballCup, 1700, { from: 900, until: 2300 })],
      },
    },
  };
}
