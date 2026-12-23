import { expect, it, vi } from 'vitest';
import {
  capture,
  isCleared,
  isDeadEnd,
  legalCaptures,
  solve,
  startState,
} from '../../../src/game/gauntlet/chess';
import type { ChessPlan } from '../../../src/game/gauntlet/chess';
import type { GameContext } from '../games/context';
import { chessTutorial } from './chess';

const { runChess } = vi.hoisted(() => ({ runChess: vi.fn() }));
vi.mock('../games/chess', () => ({ CELL: 1, RIM: 0, runChess }));
// Leaves each place as its square, to check what the hands tap.
vi.mock('./anchors', () => ({
  onElement: vi.fn(),
  inDrawing: (_selector: string, x: number, y: number) => Math.floor(y) * 4 + Math.floor(x),
}));

it("gets stuck, then clears the board, in Chess Sweep's tutorial", () => {
  const { run, steps } = chessTutorial();
  run({} as GameContext);
  const { boards } = runChess.mock.lastCall![1] as ChessPlan;
  const [board] = boards;
  const play = (...ids: string[]) =>
    ids
      .flatMap(id => steps[id].hand.map(({ path }) => path[0] as unknown as number))
      .reduce((state, square) => capture(board, state, square)!, startState(board));

  // There is still something to take after the first, so the second is what goes wrong.
  expect(legalCaptures(board.size, play('take')).length).toBeGreaterThan(1);
  expect(isDeadEnd(board, play('take', 'stuck'))).toBe(true);
  expect(isCleared(play('clear'))).toBe(true);
  for (const each of boards) expect(solve(each)).not.toBeNull();
});
