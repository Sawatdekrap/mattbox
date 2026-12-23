import { expect, it, vi } from 'vitest';
import { threshold } from '../../../src/game/gauntlet/minigames';
import { opponentFiresAfterMs, quickdrawScore } from '../../../src/game/gauntlet/quickdraw';
import type { DrawPlan } from '../../../src/game/gauntlet/quickdraw';
import type { GameContext } from '../games/context';
import { quickdrawTutorial } from './quickdraw';
import { clockAt } from './script';

const runQuickdraw = vi.hoisted(() => vi.fn());
vi.mock('../games/quickdraw', () => ({ runQuickdraw }));

it("fires early, then right after the draw, in Quick Draw's tutorial", () => {
  const { run, steps } = quickdrawTutorial();
  run({} as GameContext);
  const { drawAtMs } = runQuickdraw.mock.lastCall![1] as DrawPlan;
  const shotAt = (id: string, lateMs = 0) =>
    clockAt(steps[id].clock, steps[id].hand[0].down + lateMs);
  expect(steps.wait.hand).toHaveLength(0);
  expect(shotAt('early', 100)).toBeLessThan(drawAtMs);
  // Even if a frame comes late, it beats the opponent's shot, half a second for the early one and all.
  for (const lateMs of [0, 100]) {
    const reactionMs = shotAt('fire', lateMs) - drawAtMs;
    expect(reactionMs).toBeGreaterThan(0);
    expect(reactionMs).toBeLessThan(opponentFiresAfterMs(threshold('quickdraw', 0), 1));
    expect(quickdrawScore(reactionMs, 1)).toBeCloseTo(0.62);
  }
});
