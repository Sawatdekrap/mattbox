import { describe, expect, it } from 'vitest';
import {
  BOARD_SIZE,
  capture,
  CHESS_BOARDS,
  chessPlan,
  chessScore,
  countEndings,
  isCleared,
  isDeadEnd,
  legalCaptures,
  solve,
  startState,
  targetCount,
  reachOf,
} from './chess';
import type { ChessBoard, ChessState } from './chess';
import { formatScore, HARD_FROM_LEVEL, MINIGAMES, threshold } from './minigames';

const SEEDS = Array.from({ length: 25 }, (_, index) => index * 7919 + 1);
const LEVELS = [0, 1, 2, 3, 4, HARD_FROM_LEVEL, HARD_FROM_LEVEL + 2, HARD_FROM_LEVEL + 6, 20];

/** A board from a picture: H is the hero, lower case letters are black pieces, dots are empty. */
function board(hero: ChessBoard['hero'], rows: string[]): ChessBoard {
  const size = rows.length;
  const kinds = { p: 'pawn', r: 'rook', b: 'bishop', n: 'knight', q: 'queen', k: 'king' } as const;
  let start = 0;
  const targets: ChessBoard['targets'] = [];
  for (const [y, row] of rows.entries()) {
    for (const [x, cell] of [...row].entries()) {
      if (cell === 'H') start = y * size + x;
      else if (cell !== '.')
        targets.push({ kind: kinds[cell as keyof typeof kinds], at: y * size + x });
    }
  }
  return { size, hero, start, targets };
}

/** Plays a solution through, square by square, and returns where it ends. */
function playThrough(b: ChessBoard, squares: number[]): ChessState {
  let state = startState(b);
  for (const square of squares) {
    const next = capture(b, state, square);
    expect(next).not.toBeNull();
    state = next!;
  }
  return state;
}

describe('chess sweep rules', () => {
  it('slides rooks, bishops and queens until something is in the way', () => {
    const rook = board('rook', ['H.pp', '....', 'p...', '.p..']);
    // The near pawn on the top row blocks the far one; the pawn down the column is fair game.
    expect(legalCaptures(4, startState(rook)).sort((a, b) => a - b)).toEqual([2, 8]);
    const bishop = board('bishop', ['H...', '.p..', '..p.', '...p']);
    expect(legalCaptures(4, startState(bishop))).toEqual([5]);
    const queen = board('queen', ['p.p.', '.H..', 'p.p.', '...p']);
    expect(legalCaptures(4, startState(queen)).sort((a, b) => a - b)).toEqual([0, 2, 8, 10]);
  });

  it('jumps knights over anything, and steps kings one square', () => {
    const knight = board('knight', ['H.pp', 'ppp.', '.p..', '....']);
    expect(legalCaptures(4, startState(knight)).sort((a, b) => a - b)).toEqual([6, 9]);
    const king = board('king', ['.p..', 'pH..', '...p', '....']);
    expect(legalCaptures(4, startState(king)).sort((a, b) => a - b)).toEqual([1, 4]);
  });

  it('only allows captures: empty squares and pieces out of reach are refused', () => {
    const b = board('rook', ['H..p', '....', '..p.', '....']);
    const state = startState(b);
    expect(capture(b, state, 1)).toBeNull();
    expect(capture(b, state, 10)).toBeNull();
    const next = capture(b, state, 3)!;
    expect(next).toEqual({ kind: 'rook', at: 3, left: [{ kind: 'pawn', at: 10 }] });
    expect(isDeadEnd(b, next)).toBe(true);
  });

  it('keeps the hero the same piece whatever it takes', () => {
    const b = board('rook', ['H..n', '....', '...p', '....']);
    const after = capture(b, startState(b), 3)!;
    expect(after.kind).toBe('rook');
    expect(legalCaptures(4, after)).toEqual([11]);
  });

  it('finds a way through a board when there is one, and none when there is not', () => {
    // The king has to take the pawn below it first: start to the right and it gets stuck.
    const solvable = board('king', ['Hp..', 'p.p.', '....', '....']);
    const way = solve(solvable)!;
    expect(way).toEqual([4, 1, 6]);
    expect(isCleared(playThrough(solvable, way))).toBe(true);
    expect(countEndings(solvable)).toEqual({ cleared: 1, stuck: 2 });
    expect(solve(board('bishop', ['H...', '.p..', '....', 'p...']))).toBeNull();
  });

  it('scores boards cleared plus the share of this one, rounded down to a tenth', () => {
    expect(chessScore(0, 0, 3)).toBe(0);
    expect(chessScore(0, 1, 3)).toBeCloseTo(0.3, 9);
    expect(chessScore(2, 2, 3)).toBeCloseTo(2.6, 9);
    expect(chessScore(1, 6, 7)).toBeCloseTo(1.8, 9);
    expect(chessScore(3, 0, 5)).toBe(3);
    expect(chessScore(99, 0, 5)).toBe(MINIGAMES.chess.best);
    expect(formatScore('chess', chessScore(2, 2, 3))).toBe('2.6 boards');
  });
});

describe('chess sweep plans', () => {
  it('builds the same boards from the same seed, and different ones from another', () => {
    expect(chessPlan(42, 3)).toEqual(chessPlan(42, 3));
    expect(chessPlan(42, HARD_FROM_LEVEL + 1)).toEqual(chessPlan(42, HARD_FROM_LEVEL + 1));
    expect(chessPlan(42, 3)).not.toEqual(chessPlan(43, 3));
    const boards = chessPlan(7, 0).boards.map(b => JSON.stringify(b));
    expect(new Set(boards).size).toBeGreaterThan(CHESS_BOARDS * 0.8);
  });

  // Sweeps every level, so slow CI agents need more than the default 5 s.
  it('makes every board solvable, with a choice to start and a way to get stuck', () => {
    for (const level of LEVELS) {
      for (const seed of SEEDS) {
        const plan = chessPlan(seed, level);
        expect(plan.boards).toHaveLength(CHESS_BOARDS);
        for (const b of plan.boards) {
          const squares = [b.start, ...b.targets.map(piece => piece.at)];
          expect(new Set(squares).size).toBe(squares.length);
          for (const square of squares) {
            expect(square).toBeGreaterThanOrEqual(0);
            expect(square).toBeLessThan(b.size * b.size);
          }
          const way = solve(b);
          expect(way).not.toBeNull();
          expect(isCleared(playThrough(b, way!))).toBe(true);
          expect(legalCaptures(b.size, startState(b)).length).toBeGreaterThanOrEqual(2);
          expect(countEndings(b).stuck).toBeGreaterThan(0);
        }
      }
    }
  }, 20_000);

  it('starts with 3 pawns and the plainest pieces', () => {
    for (const seed of SEEDS) {
      const plan = chessPlan(seed, 0);
      for (const b of plan.boards) {
        expect(b.size).toBe(4);
        expect(b.targets).toHaveLength(3);
        expect(b.targets.every(piece => piece.kind === 'pawn')).toBe(true);
        expect(['rook', 'queen', 'king']).toContain(b.hero);
      }
    }
    const heroes = new Set(SEEDS.flatMap(seed => chessPlan(seed, 2).boards.map(b => b.hero)));
    expect(heroes.size).toBe(5);
  });

  it('adds a couple of pawns over the first levels, then keeps boards the same, 4 × 4 with pawns', () => {
    for (let level = 0; level < 30; level += 1) {
      expect(targetCount(level + 1)).toBeGreaterThanOrEqual(targetCount(level));
    }
    expect(targetCount(0)).toBe(3);
    expect(targetCount(4)).toBe(5);
    expect(targetCount(30)).toBe(5);
    for (const level of [HARD_FROM_LEVEL, 20]) {
      for (const b of chessPlan(5, level).boards) {
        expect(b.size).toBe(BOARD_SIZE);
        expect(b.targets.every(piece => piece.kind === 'pawn')).toBe(true);
      }
    }
  });

  it("shows each piece's move set on an empty board", () => {
    // From the middle of a 5 × 5 board.
    expect(reachOf(5, 'rook', 12).toSorted((a, b) => a - b)).toEqual([
      2, 7, 10, 11, 13, 14, 17, 22,
    ]);
    expect(reachOf(5, 'bishop', 12).toSorted((a, b) => a - b)).toEqual([
      0, 4, 6, 8, 16, 18, 20, 24,
    ]);
    expect(reachOf(5, 'knight', 12).toSorted((a, b) => a - b)).toEqual([
      1, 3, 5, 9, 15, 19, 21, 23,
    ]);
    expect(reachOf(5, 'king', 12)).toHaveLength(8);
    expect(reachOf(5, 'queen', 12)).toHaveLength(16);
    // From a corner.
    expect(reachOf(4, 'knight', 0).toSorted((a, b) => a - b)).toEqual([6, 9]);
  });

  it('asks for a board at level 0, rising to 2.8 boards', () => {
    expect(threshold('chess', 0)).toBe(1);
    expect(threshold('chess', HARD_FROM_LEVEL)).toBeCloseTo(1.9, 9);
    expect(threshold('chess', 30)).toBeCloseTo(2.8, 9);
  });
});
