import { expect, it, vi } from 'vitest';
import type { TilesPlan } from '../../../src/game/gauntlet/minigames';
import type { GameContext } from '../games/context';
import { tilesTutorial } from './tiles';

const { runTiles } = vi.hoisted(() => ({ runTiles: vi.fn() }));
vi.mock('../games/tiles', () => ({ LANE: 1, ROW: 1, ROWS_SHOWN: 5, runTiles }));
// Leaves each place as its lane, to check what the hands tap.
vi.mock('./anchors', () => ({
  boxInDrawing: vi.fn(),
  inDrawing: (_selector: string, x: number) => Math.floor(x),
}));

it("taps every dark tile in turn in Tile Dash's tutorial, and never a gap", () => {
  const { run, steps } = tilesTutorial();
  run({} as GameContext);
  const { rows } = runTiles.mock.lastCall![1] as TilesPlan;
  const taps = Object.values(steps).flatMap(({ hand }) =>
    hand.map(({ path }) => path[0] as unknown as number)
  );
  expect(taps).toEqual(rows.flat().slice(0, taps.length));
  // The step about rows with two has one, and taps both.
  const before = steps.tap.hand.length + steps.fast.hand.length;
  expect(rows[before]).toHaveLength(2);
  expect(steps.both.hand).toHaveLength(2);
});
