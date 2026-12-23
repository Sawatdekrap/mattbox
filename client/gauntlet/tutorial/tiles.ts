/** Tile Dash's tutorial: two tiles slowly, four fast, a row with two, then the gaps to avoid. */
import { TILE_LANES } from '../../../src/game/gauntlet/minigames';
import type { TilesPlan } from '../../../src/game/gauntlet/minigames';
import { LANE, ROW, ROWS_SHOWN, runTiles } from '../games/tiles';
import { boxInDrawing, inDrawing } from './anchors';
import { tap } from './gestures';
import type { Keyframe, Spot, TutorialScript } from './script';

/** The lane the last step taps. The row after it is the same, so its gaps stay gaps once it drops. */
const LAST_LANE = 1;

/** Bottom row first. The hands tap the first eight, and the rest are there to fall into view. */
const PLAN: TilesPlan = {
  rows: [[1], [2], [0], [2], [3], [1], [0, 2], [LAST_LANE], [LAST_LANE], [3], [0], [2], [1], [3]],
  freezeMs: 600,
};

const BOTTOM = (ROWS_SHOWN - 1) * ROW;
const tile = (lane: number) => inDrawing('.tl-board', (lane + 0.5) * LANE, BOTTOM + ROW / 2);
/** This many rows, from the bottom up. */
const bottomRows = (count: number): Spot => ({
  on: boxInDrawing('.tl-board', 0, BOTTOM - (count - 1) * ROW, TILE_LANES * LANE, count * ROW),
  from: 0,
  tone: 'do',
  shape: 'box',
});
/** One lane's place in the bottom row. It stays put as rows drop, so it never slides under the card. */
const spotOn = (lane: number, tone: Spot['tone'], from: number, until?: number): Spot => ({
  on: boxInDrawing('.tl-board', lane * LANE + 2, BOTTOM + 2, LANE - 4, ROW - 4),
  from,
  until,
  tone,
  shape: 'box',
});
const gaps = Array.from({ length: TILE_LANES }, (_, lane) => lane).filter(
  lane => lane !== LAST_LANE
);

/** Only a freeze needs the clock, and no one gets frozen, so it can stay still. */
const still = (ms: number): Keyframe[] => [
  [0, 0],
  [ms, 0],
];

export function tilesTutorial(): TutorialScript {
  return {
    run: ctx => runTiles(ctx, PLAN),
    steps: {
      tap: {
        clock: still(3600),
        spots: [spotOn(1, 'do', 0, 1750), spotOn(2, 'do', 1800, 2750), spotOn(0, 'do', 2800)],
        hand: [tap(tile(1), 1700, { from: 900 }), tap(tile(2), 2700, { until: 3400 })],
      },
      fast: {
        clock: still(2900),
        spots: [bottomRows(2)],
        hand: [0, 2, 3, 1].map((lane, index) =>
          tap(tile(lane), 1200 + index * 280, index === 0 ? { from: 500 } : {})
        ),
      },
      both: {
        clock: still(3000),
        spots: [bottomRows(1)],
        hand: [tap(tile(0), 1400, { from: 700 }), tap(tile(2), 2000)],
      },
      avoid: {
        clock: still(3200),
        spots: [...gaps.map(lane => spotOn(lane, 'dont', 150)), spotOn(LAST_LANE, 'do', 1300)],
        hand: [tap(tile(LAST_LANE), 2100, { from: 1300, until: 2900 })],
      },
    },
  };
}
