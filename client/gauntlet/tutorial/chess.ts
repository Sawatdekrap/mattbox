/** Chess Sweep's tutorial: take a pawn, get stuck on the next, then clear the board in a better order. */
import { BOARD_SIZE } from '../../../src/game/gauntlet/chess';
import type { ChessPlan } from '../../../src/game/gauntlet/chess';
import { threshold } from '../../../src/game/gauntlet/minigames';
import { CELL, RIM, runChess } from '../games/chess';
import { inDrawing, onElement } from './anchors';
import { tap } from './gestures';
import type { Anchor, Keyframe, Spot, TutorialScript } from './script';

/** Squares count along each row from the top left. The bottom row stays empty: the words go over it. */
const ROWS_USED = 3;
/** The rook starts between two pawns, and only taking the left one first clears the board. */
const [CORNER, LEFT, RIGHT] = [3, 8, 11];
const PLAN: ChessPlan = {
  boards: [
    {
      size: BOARD_SIZE,
      hero: 'rook',
      start: 9,
      targets: [CORNER, LEFT, RIGHT].map(at => ({ kind: 'pawn', at })),
    },
    {
      size: BOARD_SIZE,
      hero: 'queen',
      start: 9,
      targets: [1, 3, 4].map(at => ({ kind: 'pawn', at })),
    },
  ],
};

const pieceOn = (square: number) =>
  inDrawing(
    '.chs-board',
    ((square % BOARD_SIZE) + 0.5) * CELL,
    (Math.floor(square / BOARD_SIZE) + 0.5) * CELL
  );

/**
 * What the player is, and the rows with pieces on. Measured from the board's space, which stays put
 * as boards slide in and out.
 */
const boardRoom: Anchor = stage => {
  const above = onElement('.chs-hud', 0)(stage);
  const area = onElement('.chs-area', 0)(stage);
  if (!above || !area) return null;
  const side = Math.min(area.width, area.height);
  const unit = side / (BOARD_SIZE * CELL + RIM * 2);
  const y = above.y + above.height;
  const top = area.y + (area.height - side) / 2;
  return {
    x: area.x + (area.width - side) / 2,
    y,
    width: side,
    height: top + (RIM + ROWS_USED * CELL) * unit - y,
  };
};
const board: Spot = { on: boardRoom, from: 0, tone: 'do', shape: 'box' };

/** Nothing here needs slowing down, so the game's clock runs at its usual speed. */
const running = (gameMs: number, ms: number): Keyframe[] => [
  [0, gameMs],
  [ms, gameMs + ms],
];

export function chessTutorial(): TutorialScript {
  return {
    // One cleared board passes the first round's bar, which would pop up "Safe!". The next bar is over one.
    run: ctx => runChess({ ...ctx, threshold: threshold('chess', 1) }, PLAN),
    steps: {
      take: {
        clock: running(0, 3500),
        spots: [board],
        hand: [tap(pieceOn(RIGHT), 2100, { from: 1200 })],
      },
      stuck: {
        clock: running(3500, 3700),
        spots: [board],
        // The wrong one on purpose: it leaves the left pawn out of reach.
        hand: [tap(pieceOn(CORNER), 1700, { from: 900 })],
      },
      clear: {
        clock: running(7200, 4900),
        spots: [board, { on: onElement('.chs-score', 4), from: 0, tone: 'do', shape: 'box' }],
        hand: [
          tap(pieceOn(LEFT), 1400, { from: 600 }),
          tap(pieceOn(RIGHT), 2100),
          tap(pieceOn(CORNER), 2800),
        ],
      },
    },
  };
}
