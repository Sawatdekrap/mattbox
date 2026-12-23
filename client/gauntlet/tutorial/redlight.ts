/** Red Light's tutorial: run on green, let go as it turns red, then run on into red and be caught. */
import type { LightKind, LightPhase, RedlightPlan } from '../../../src/game/gauntlet/redlight';
import { runRedlight } from '../games/redlight';
import { inStage } from './anchors';
import { hold } from './gestures';
import type { Spot, TutorialScript } from './script';

/** All on the game's clock, which must stay under 10 seconds: this minigame ends its own round then. */
const LIGHTS: [kind: LightKind, ms: number][] = [
  ['green', 3600],
  ['warn', 700],
  ['red', 700],
  ['green', 900],
  ['warn', 700],
  ['red', 3400],
];

const phases: LightPhase[] = [];
for (const [kind, ms] of LIGHTS) {
  const last = phases.at(-1);
  phases.push({ kind, atMs: last ? last.atMs + last.ms : 0, ms });
}

/**
 * As slow as real rounds go, so all three runs together stay short of the bar and of the
 * cheer at 25m, which would talk over being caught.
 */
const PLAN: RedlightPlan = { phases, graceMs: 250, speed: 9, rampMs: 280 };

/** The light, the runner and how far they've got. The words go above, over the watcher. */
const runner: Spot = { on: inStage(0.01, 0.35, 0.98, 0.64), from: 0, tone: 'do', shape: 'box' };
/** The watcher, the light and most of the runner. The words go below, over the runner's legs. */
const watcher: Spot = { on: inStage(0.01, 0.01, 0.98, 0.75), from: 0, tone: 'do', shape: 'box' };
const thumb = inStage(0.75, 0.75);
const thumbHigher = inStage(0.75, 0.62);

export function redlightTutorial(): TutorialScript {
  return {
    run: ctx => runRedlight(ctx, PLAN),
    steps: {
      run: {
        clock: [
          [0, 0],
          [1200, 0],
          [3200, 2000],
        ],
        spots: [runner],
        hand: [hold(thumb, 1500, 2400, { from: 800 })],
      },
      stop: {
        clock: [
          [0, 2000],
          [2500, 4500],
          [4000, 4500],
        ],
        spots: [watcher],
        // Up a moment before red, so it never gets a "Phew!" for cutting it fine.
        hand: [hold(thumbHigher, 1300, 2240)],
      },
      caught: {
        clock: [
          [0, 4500],
          [4800, 9300],
        ],
        spots: [runner],
        // Still down on red, on purpose. It's caught at 2350, and the verdict lands at 3050.
        hand: [hold(thumb, 1100, 3000)],
      },
    },
  };
}
