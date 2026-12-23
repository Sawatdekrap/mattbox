import { expect, it, vi } from 'vitest';
import { fitsIn, packingScore } from '../../../src/game/gauntlet/packing';
import type { PackingPlan } from '../../../src/game/gauntlet/packing';
import type { GameContext } from '../games/context';
import { packingTutorial } from './packing';

const { runPacking, FINGER_PX } = vi.hoisted(() => ({ runPacking: vi.fn(), FINGER_PX: 30 }));
vi.mock('../games/packing', () => ({ runPacking, FINGER_PX }));

const CELL = 60;

it("fills the crate in Pack It's tutorial, without passing the bar", () => {
  const { run, steps } = packingTutorial();
  run({} as GameContext);
  const [ctx, plan] = runPacking.mock.lastCall! as [GameContext, PackingPlan];
  const [crate] = plan.crates;
  const cells = crate.w * crate.h;

  // A crate at the top left of the screen, for the script to find.
  const rect = { left: 0, top: 0, right: crate.w * CELL, bottom: crate.h * CELL };
  const node = { getClientRects: () => [rect], getBoundingClientRect: () => rect };
  const stage = {
    querySelectorAll: (selector: string) => (selector === '.pk-crate' ? [node] : []),
  } as unknown as HTMLElement;

  // The last box is tapped once, so by the time it's dragged each is the way round it fits.
  expect(crate.pieces.map(piece => piece.rotated)).toEqual([false, false, true]);
  expect(steps.turn.hand).toHaveLength(1);

  const filled = Array.from({ length: cells }, () => false);
  const drags = [...steps.drag.hand, ...steps.fill.hand];
  expect(drags).toHaveLength(crate.pieces.length);
  for (const [index, { path }] of drags.entries()) {
    const { w, h } = crate.pieces[index];
    const end = path.at(-1)!(stage)!;
    // As the game does it: the box is held by its middle, and rides above the finger.
    const x = (end.x + end.width / 2) / CELL - w / 2;
    const y = (end.y + end.height / 2 - FINGER_PX) / CELL - h / 2;
    expect([x, y]).toEqual([Math.round(x), Math.round(y)]);
    expect(fitsIn(crate, filled, { x, y, w, h })).toBe(true);
    for (let row = y; row < y + h; row += 1)
      for (let column = x; column < x + w; column += 1) filled[row * crate.w + column] = true;
  }
  expect(filled).not.toContain(false);
  expect(packingScore(1, 0, cells)).toBeLessThan(ctx.threshold);
});
