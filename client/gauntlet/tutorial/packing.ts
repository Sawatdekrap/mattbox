/** Pack It's tutorial: drag in two boxes, turn the last one, then fill the crate with it. */
import { threshold } from '../../../src/game/gauntlet/minigames';
import type { PackingPlan } from '../../../src/game/gauntlet/packing';
import { FINGER_PX, runPacking } from '../games/packing';
import { around, onElement } from './anchors';
import { drag, tap } from './gestures';
import type { Anchor, Keyframe, Spot, TutorialScript } from './script';

/** Low and wide, so the words fit above or below it all on a small phone. */
const CRATE = { w: 5, h: 2 };
const PLAN: PackingPlan = {
  crates: [
    {
      ...CRATE,
      pieces: [
        { w: 2, h: 2, rotated: false },
        { w: 2, h: 2, rotated: false },
        { w: 1, h: 2, rotated: true },
      ],
    },
    {
      ...CRATE,
      pieces: [
        { w: 1, h: 2, rotated: false },
        { w: 2, h: 2, rotated: false },
        { w: 2, h: 2, rotated: false },
      ],
    },
  ],
};

/** A box's place in the tray, counting from 1. */
const slot = (number: number): Anchor => onElement(`.pk-slot:nth-child(${number})`, 0);

/** Where the finger lets go to drop a box on these cells: below them, as boxes ride above it. */
const dropOn = (x: number, y: number, w: number, h: number): Anchor => {
  const crate = onElement('.pk-crate', 0);
  return stage => {
    const box = crate(stage);
    if (!box) return null;
    const cell = box.width / CRATE.w;
    return {
      x: box.x + x * cell,
      y: box.y + y * cell + FINGER_PX,
      width: w * cell,
      height: h * cell,
    };
  };
};

/** The room for the crate, from the scoreboard to the tray, which stays put as crates come and go. */
const crateRoom: Anchor = stage => {
  const above = onElement('.pk-hud', 0)(stage);
  const tray = onElement('.pk-tray', 0)(stage);
  if (!above || !tray) return null;
  const y = above.y + above.height;
  return { x: tray.x, y, width: tray.width, height: tray.y - y };
};

const crateAndBoxes: Spot = {
  on: around(crateRoom, onElement('.pk-slot', 6)),
  from: 0,
  tone: 'do',
  shape: 'box',
};

/** Nothing in Pack It waits for its clock, so that can stay still. */
const still = (ms: number): Keyframe[] => [
  [0, 0],
  [ms, 0],
];

export function packingTutorial(): TutorialScript {
  return {
    // The first round's bar is one crate, so filling one would pop up "Safe!". This is the next bar.
    run: ctx => runPacking({ ...ctx, threshold: threshold('packing', 1) }, PLAN),
    steps: {
      drag: {
        clock: still(4900),
        spots: [crateAndBoxes],
        hand: [
          drag([slot(1), dropOn(0, 0, 2, 2)], 1600, 2700, { from: 1000 }),
          drag([slot(2), dropOn(2, 0, 2, 2)], 3300, 4300),
        ],
      },
      turn: {
        clock: still(2900),
        spots: [crateAndBoxes],
        hand: [tap(slot(3), 1500, { from: 700, until: 2400 })],
      },
      fill: {
        clock: still(4100),
        spots: [crateAndBoxes],
        hand: [drag([slot(3), dropOn(4, 0, 1, 2)], 1100, 2200, { from: 300 })],
      },
    },
  };
}
