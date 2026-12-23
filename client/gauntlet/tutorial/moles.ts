/** Whack-a-Mole's tutorial: whack two moles, miss one, then leave the decoys alone. */
import type { MolesPlan, Pop, PopKind } from '../../../src/game/gauntlet/moles';
import { HOLES, runMoles } from '../games/moles';
import { inDrawing } from './anchors';
import { tap } from './gestures';
import type { Spot, TutorialScript } from './script';

const pop = (hole: number, kind: PopKind, upAt: number, downAt: number): Pop => ({
  hole,
  kind,
  upAt,
  downAt,
  peek: false,
  mask: false,
});

/** Holes run left to right, top to bottom. The top two stay empty: the words go over them. */
const spotOn = (hole: number) => inDrawing('.wm-board', HOLES[hole].x, HOLES[hole].y - 14, 25);
const headOf = (hole: number) => inDrawing('.wm-board', HOLES[hole].x, HOLES[hole].y - 12);

/** Pop times are on the game's clock, which each step's `clock` runs, slows and holds. */
export function molesTutorial(): TutorialScript {
  const bad = [
    pop(2, 'bunny', 6000, 8200),
    pop(3, 'bomb', 6000, 8200),
    pop(4, 'gnome', 6000, 8200),
  ];
  const plan: MolesPlan = {
    pops: [
      pop(2, 'mole', 100, 1400),
      pop(5, 'mole', 1000, 2100),
      pop(3, 'mole', 2800, 3700),
      ...bad,
      pop(5, 'mole', 7000, 8500),
    ],
  };
  return {
    run: ctx => runMoles(ctx, plan),
    steps: {
      tap: {
        clock: [
          [0, 0],
          [400, 0],
          [700, 300],
          [2000, 300],
          [4400, 2700],
        ],
        spots: [
          { on: spotOn(2), from: 300, until: 2500, tone: 'do' },
          { on: spotOn(5), from: 2650, tone: 'do' },
        ],
        hand: [
          tap(headOf(2), 2000, { from: 1000, until: 2600 }),
          tap(headOf(5), 3300, { until: 4000 }),
        ],
      },
      quick: {
        clock: [
          [0, 2700],
          [3200, 5900],
        ],
        spots: [{ on: spotOn(3), from: 0, tone: 'do' }],
        // Too slow on purpose: it's gone by the time the hand lands.
        hand: [tap(headOf(3), 1500, { from: 700, until: 2500 })],
      },
      avoid: {
        clock: [
          [0, 5900],
          [400, 6300],
          [2300, 6300],
          [4600, 8600],
        ],
        spots: [
          ...bad.map(
            ({ hole }): Spot => ({
              on: spotOn(hole),
              from: 150,
              until: 4100,
              tone: 'dont',
            })
          ),
          { on: spotOn(5), from: 3000, tone: 'do' },
        ],
        hand: [tap(headOf(5), 3650, { from: 3000, until: 4250 })],
      },
    },
  };
}
