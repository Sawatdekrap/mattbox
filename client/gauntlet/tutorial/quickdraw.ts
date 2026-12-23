/** Quick Draw's tutorial: one duel, with a shot fired too early and then a quick one on the draw. */
import type { DrawPlan } from '../../../src/game/gauntlet/quickdraw';
import { runQuickdraw } from '../games/quickdraw';
import { around, boxInDrawing, inDrawing, inStage } from './anchors';
import { tap } from './gestures';
import type { Spot, TutorialScript } from './script';

const PLAN: DrawPlan = { drawAtMs: 8200, twitches: [] };

/** The word to wait for, and the opponent down to the holster. The words go below. */
const cueAndFoe: Spot = {
  on: around(inStage(0.03, 0.01, 0.94, 0.1), boxInDrawing('.qd-scene', 40, 100, 120, 132)),
  from: 0,
  tone: 'do',
  shape: 'box',
};
/** The opponent's boots, where the stray shot lands, and your gun, which jams. The words go above. */
const gun: Spot = {
  on: inStage(0.03, 0.51, 0.94, 0.47),
  from: 0,
  tone: 'do',
  shape: 'box',
};

export function quickdrawTutorial(): TutorialScript {
  return {
    run: ctx => runQuickdraw(ctx, PLAN),
    steps: {
      wait: {
        clock: [
          [0, 0],
          [3000, 3000],
        ],
        spots: [cueAndFoe],
        hand: [],
      },
      // Fires too soon on purpose. The clock then holds, to show the jammed gun for longer.
      early: {
        clock: [
          [0, 3000],
          [2100, 5100],
          [3000, 5100],
          [4200, 6300],
        ],
        spots: [gun],
        hand: [tap(inDrawing('.qd-scene', 58, 226), 1900, { from: 1100, until: 2700 })],
      },
      // The early shot's half second counts here too, so only a very quick shot still wins. The clock
      // slows after the draw and stops just before the finger lands, so a slow frame can't make it late.
      fire: {
        clock: [
          [0, 6300],
          [1900, 8200],
          [2250, 8320],
          [4300, 8320],
        ],
        spots: [cueAndFoe],
        hand: [tap(inDrawing('.qd-scene', 100, 182), 2400, { from: 1200, until: 2900 })],
      },
    },
  };
}
