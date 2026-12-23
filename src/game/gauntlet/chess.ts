/**
 * Chess Sweep: a solo capture puzzle. One white piece, the hero, faces black pieces that never move,
 * and every move must take one. Clear the board and the next slides in; run out of captures with
 * pieces still standing and the board resets. The boards stay small all the way through: it's the
 * bar (see threshold() in minigames.ts) that rises, asking for more boards cleared.
 * Like minigames.ts, this must stay free of Node and DOM APIs: the server and big screen may import it.
 */
import { MINIGAMES, seededRandom } from './minigames';

export type PieceKind = 'king' | 'queen' | 'rook' | 'bishop' | 'knight';
/** Black pieces can also be pawns: they only ever stand there to be taken. */
export type TargetKind = PieceKind | 'pawn';

export interface ChessPiece {
  kind: TargetKind;
  /** Its square: row × size + column, with row 0 at the top. */
  at: number;
}

export interface ChessBoard {
  /** Squares along each side. */
  size: number;
  /** The white piece the board starts with, and where. */
  hero: PieceKind;
  start: number;
  /** The black pieces, in square order, so the list gives nothing away about the solution. */
  targets: ChessPiece[];
}

export interface ChessPlan {
  boards: ChessBoard[];
}

/** Where the hero is and what it is, mid-board. */
export interface ChessState {
  kind: PieceKind;
  at: number;
  /** The black pieces still standing. */
  left: ChessPiece[];
}

/** Enough boards that nobody runs out in ten seconds. */
export const CHESS_BOARDS = 30;

const ROOK_STEPS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
const BISHOP_STEPS = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;
const KNIGHT_JUMPS = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
] as const;
const ALL_STEPS = [...ROOK_STEPS, ...BISHOP_STEPS];

const STEPS: Record<PieceKind, readonly (readonly [number, number])[]> = {
  king: ALL_STEPS,
  queen: ALL_STEPS,
  rook: ROOK_STEPS,
  bishop: BISHOP_STEPS,
  knight: KNIGHT_JUMPS,
};
/** Pieces that keep going in a line until something is in the way. The others move once. */
const SLIDES: Record<PieceKind, boolean> = {
  king: false,
  queen: true,
  rook: true,
  bishop: true,
  knight: false,
};

/**
 * One move of a piece from a square: where it lands and the squares it passes over on the way.
 * Sliders stop at the first square `blocked` says is taken, and can land there but not pass it.
 */
function movesFrom(
  size: number,
  kind: PieceKind,
  at: number,
  blocked: (square: number) => boolean
): { to: number; over: number[] }[] {
  const moves: { to: number; over: number[] }[] = [];
  const row = Math.floor(at / size);
  const column = at % size;
  for (const [dx, dy] of STEPS[kind]) {
    const over: number[] = [];
    let x = column + dx;
    let y = row + dy;
    while (x >= 0 && y >= 0 && x < size && y < size) {
      const square = y * size + x;
      moves.push({ to: square, over: [...over] });
      if (!SLIDES[kind] || blocked(square)) break;
      over.push(square);
      x += dx;
      y += dy;
    }
  }
  return moves;
}

/**
 * Every square a piece could move to from `at` on an empty board: its move set, to show players
 * how it moves.
 */
export function reachOf(size: number, kind: PieceKind, at: number): number[] {
  return movesFrom(size, kind, at, () => false).map(move => move.to);
}

/** The black pieces the hero can take right now, as squares. */
export function legalCaptures(size: number, state: ChessState): number[] {
  const taken = new Set(state.left.map(piece => piece.at));
  return movesFrom(size, state.kind, state.at, square => taken.has(square))
    .map(move => move.to)
    .filter(square => taken.has(square));
}

export function startState(board: ChessBoard): ChessState {
  return { kind: board.hero, at: board.start, left: board.targets };
}

/** The hero takes the piece on `square`, or null if it can't. It stays the piece it was. */
export function capture(board: ChessBoard, state: ChessState, square: number): ChessState | null {
  if (!legalCaptures(board.size, state).includes(square)) return null;
  return { kind: state.kind, at: square, left: state.left.filter(piece => piece.at !== square) };
}

export const isCleared = (state: ChessState): boolean => state.left.length === 0;

/** Pieces still stand but none can be taken: the board has to start again. */
export const isDeadEnd = (board: ChessBoard, state: ChessState): boolean =>
  state.left.length > 0 && legalCaptures(board.size, state).length === 0;

/** A way to clear the board, as the squares taken in order, or null if there's none. */
export function solve(board: ChessBoard, state: ChessState = startState(board)): number[] | null {
  if (isCleared(state)) return [];
  for (const square of legalCaptures(board.size, state)) {
    const rest = solve(board, capture(board, state, square)!);
    if (rest) return [square, ...rest];
  }
  return null;
}

/** How many ways there are to play a board out, and how many of them end stuck. */
export function countEndings(
  board: ChessBoard,
  state: ChessState = startState(board)
): { cleared: number; stuck: number } {
  if (isCleared(state)) return { cleared: 1, stuck: 0 };
  const options = legalCaptures(board.size, state);
  if (options.length === 0) return { cleared: 0, stuck: 1 };
  const total = { cleared: 0, stuck: 0 };
  for (const square of options) {
    const next = countEndings(board, capture(board, state, square)!);
    total.cleared += next.cleared;
    total.stuck += next.stuck;
  }
  return total;
}

// ---------------------------------------------------------------- difficulty

/** Squares along each side of every board. */
export const BOARD_SIZE = 4;

/** Black pieces per board: 3 at level 0, one more every two levels, up to 5. */
export function targetCount(level: number): number {
  return Math.min(5, 3 + Math.floor(level / 2));
}

/**
 * Easy pieces to start with first: rooks, queens and kings move in plain lines; bishops join at
 * level 1 and knights, the hardest to see, at level 2.
 */
export function heroKinds(level: number): PieceKind[] {
  if (level <= 0) return ['rook', 'queen', 'king'];
  if (level === 1) return ['rook', 'queen', 'king', 'bishop'];
  return ['rook', 'queen', 'king', 'bishop', 'knight'];
}

// ---------------------------------------------------------------- boards

const pick = <T>(random: () => number, items: readonly T[]): T =>
  items[Math.floor(random() * items.length)];

/**
 * Builds a board by playing it forwards: the hero makes a move onto an empty square, a black piece
 * is put there, and so on. Each piece goes somewhere no earlier move passed over, since it stood
 * on the board all along and would have been in the way. That makes every board solvable.
 */
function tryBoard(
  random: () => number,
  size: number,
  hero: PieceKind,
  count: number
): ChessBoard | null {
  const start = Math.floor(random() * size * size);
  const used = new Set([start]);
  const crossed = new Set<number>();
  const targets: ChessPiece[] = [];
  let at = start;
  for (let index = 0; index < count; index += 1) {
    const options = movesFrom(size, hero, at, () => false).filter(
      move => !used.has(move.to) && !crossed.has(move.to)
    );
    if (options.length === 0) return null;
    const move = pick(random, options);
    for (const square of move.over) crossed.add(square);
    targets.push({ kind: 'pawn', at: move.to });
    used.add(move.to);
    at = move.to;
  }
  targets.sort((a, b) => a.at - b.at);
  return { size, hero, start, targets };
}

/**
 * A good board: solvable, and when it has 3 or more pieces, with a real choice on the first move
 * and at least one way to get stuck, so it's a puzzle rather than a dot-to-dot.
 */
function isGood(board: ChessBoard): boolean {
  if (board.targets.length < 3) return true;
  if (legalCaptures(board.size, startState(board)).length < 2) return false;
  const endings = countEndings(board);
  return endings.cleared > 0 && endings.stuck > 0;
}

function makeBoard(random: () => number, level: number): ChessBoard {
  const size = BOARD_SIZE;
  const kinds = heroKinds(level);
  const fallback: ChessBoard[] = [];
  for (let count = targetCount(level); count > 0; count -= 1) {
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const board = tryBoard(random, size, pick(random, kinds), count);
      if (!board) continue;
      if (isGood(board)) return board;
      fallback.push(board);
    }
    // Fall back to a solvable board without a trap before trying fewer pieces.
    if (fallback.length > 0) return fallback[0];
  }
  // A rook next to one pawn: never reached, but it keeps the type honest.
  return { size, hero: 'rook', start: 0, targets: [{ kind: 'pawn', at: 1 }] };
}

/**
 * The round: CHESS_BOARDS boards, all built from the seed so every phone plays the same ones. They
 * are 4 × 4, with pawns to take and captures lit up, at every level. A few more pawns and the
 * knight come in over the first levels; after that only the bar rises.
 */
export function chessPlan(seed: number, level: number): ChessPlan {
  const random = seededRandom(seed);
  const boards = Array.from({ length: CHESS_BOARDS }, () => makeBoard(random, level));
  return { boards };
}

/**
 * The score: boards cleared, plus the share of this one taken, rounded down to a tenth so a board
 * nearly done never shows as cleared.
 */
export function chessScore(cleared: number, taken: number, total: number): number {
  const share = total > 0 ? taken / total : 0;
  const score = Math.floor((cleared + share) * 10 + 1e-9) / 10;
  return Math.min(MINIGAMES.chess.best, score);
}
