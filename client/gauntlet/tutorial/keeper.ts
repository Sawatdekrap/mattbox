/** Goalkeeper's tutorial: dive each way, then save a ball one place over, then one right across. */
import type { KeeperPlan, KeeperShot } from '../../../src/game/gauntlet/keeper';
import { runKeeper } from '../games/keeper';
import { inStage } from './anchors';
import { tap } from './gestures';
import type { Spot, TutorialScript } from './script';

/** Both fly straight, about as slowly as the first round's, and turn up well after the words do. */
const flight = { bendAt: 0, height: 0.45, loft: 0.3 };
const SHOTS: KeeperShot[] = [
  { ...flight, kickAt: 4400, arriveAt: 6100, striker: 1, aim: 2, slot: 2, spin: 0.6 },
  { ...flight, kickAt: 8200, arriveAt: 10_000, striker: 2, aim: 0, slot: 0, spin: -0.6 },
];
const PLAN: KeeperPlan = { shots: SHOTS, markers: true };

/**
 * Everything lit is below this share of the way down, and the words go above. On the smallest phone
 * that's just enough to show the strikers and the dots over them, one for each shot, uncut.
 */
const TOP = 0.195;
/** The strikers, the ball's whole flight and the goal, in one, so no edge cuts across the keeper. */
const pitch: Spot = {
  on: inStage(0.02, TOP, 0.96, 0.98 - TOP),
  from: 0,
  tone: 'do',
  shape: 'box',
};

/** Below the goal line, so the hand never hides the keeper or where the ball lands. */
const left = inStage(0.25, 0.9);
const right = inStage(0.75, 0.9);

export function keeperTutorial(): TutorialScript {
  // Dives don't run on the game's clock, so it always runs at its real speed.
  return {
    run: ctx => runKeeper(ctx, PLAN),
    steps: {
      dive: {
        clock: [
          [0, 0],
          [3400, 3400],
        ],
        spots: [pitch],
        hand: [tap(left, 1300), tap(right, 2400)],
      },
      save: {
        clock: [
          [0, 3400],
          [3800, 7200],
        ],
        spots: [pitch],
        hand: [tap(right, 1900)],
      },
      cross: {
        clock: [
          [0, 7200],
          [4000, 11_200],
        ],
        spots: [pitch],
        hand: [tap(left, 1700), tap(left, 2200)],
      },
    },
  };
}
