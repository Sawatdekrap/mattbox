/** Birdwatching's tutorial: look around to a bird, focus on it, snap it, then find another. */
import { birdsPlan, DEPTHS, START_FOCUS, VIEW_H, VIEW_W } from '../../../src/game/gauntlet/birds';
import type { BirdsPlan, Perch } from '../../../src/game/gauntlet/birds';
import { threshold } from '../../../src/game/gauntlet/minigames';
import { runBirds } from '../games/birds';
import { onElement } from './anchors';
import { drag, tap } from './gestures';
import type { Anchor, Spot, TutorialScript } from './script';

const LENGTHS = { look: 3200, focus: 3100, snap: 2900, another: 4100 };
const ANOTHER_AT = LENGTHS.look + LENGTHS.focus + LENGTHS.snap;

const perch = (bird: number, rest: Pick<Perch, 'species' | 'x' | 'y' | 'facing' | 'arriveMs'>) => ({
  bird,
  layer: 'mid' as const,
  depth: DEPTHS.mid,
  r: 9,
  leaveMs: 60_000,
  ...rest,
});

/**
 * A tree with a branch out of view on the left for the first bird, and one on the right for the
 * second, which only lands once the first is snapped. No leaves get in front of either.
 */
const PLAN: BirdsPlan = {
  ...birdsPlan(3154, 0),
  perches: [
    perch(0, { species: 'cardinal', x: 33.9, y: 105.3, facing: 1, arriveMs: 0 }),
    perch(1, { species: 'kingfisher', x: 128.1, y: 124.2, facing: -1, arriveMs: ANOTHER_AT }),
  ],
  birds: 2,
};

/** A place in an element, as shares of its width and height. */
const within = (selector: string, x: number, y: number, width = 0, height = 0): Anchor => {
  const whole = onElement(selector, 0);
  return stage => {
    const box = whole(stage);
    return (
      box && {
        x: box.x + box.width * x,
        y: box.y + box.height * y,
        width: box.width * width,
        height: box.height * height,
      }
    );
  };
};

/** A place in the viewfinder, in the scene's own units, so a drag pans as far on any phone. */
const inView = (x: number, y: number) => within('.bw-scene', x / VIEW_W, y / VIEW_H);

/** Where the finger takes hold of the ring. Its own width turns the focus all the way. */
const RING_FROM = 0.3;
const turnTo = (depth: number) => RING_FROM + START_FOCUS - depth;

/** The lower part of the viewfinder, where the birds end up. The words go above. */
const lowerView = within('.bw-scene', 0.02, 0.45, 0.96, 0.56);
const view: Spot = { on: lowerView, from: 0, tone: 'do', shape: 'box' };
const ring: Spot = { on: onElement('.bw-ring', 5), from: 0, tone: 'do', shape: 'box' };
const firstBird = onElement('.bw-mid .bw-bird:nth-child(2)', 4);
const shutter = onElement('.bw-shutter', 5);

export function birdsTutorial(): TutorialScript {
  // The clock always runs at its real speed. The drags stop before they let go, so nothing glides.
  let from = 0;
  const realTime = (ms: number) => {
    const start = from;
    from += ms;
    return [
      [0, start],
      [ms, from],
    ] as const;
  };
  return {
    // The first round's bar is two birds, so the second would pop up "Safe!". This is a later bar.
    run: ctx => runBirds({ ...ctx, threshold: threshold('birds', 2) }, PLAN),
    steps: {
      look: {
        clock: realTime(LENGTHS.look),
        spots: [view],
        hand: [drag([inView(26, 92), inView(73, 93)], 1300, 2400)],
      },
      focus: {
        clock: realTime(LENGTHS.focus),
        spots: [view, ring],
        hand: [
          drag(
            [within('.bw-ring', RING_FROM, 0.55), within('.bw-ring', turnTo(DEPTHS.mid), 0.55)],
            1200,
            2400
          ),
        ],
      },
      snap: {
        clock: realTime(LENGTHS.snap),
        spots: [view, { on: shutter, from: 0, tone: 'do' }],
        hand: [tap(shutter, 1300)],
      },
      another: {
        clock: realTime(LENGTHS.another),
        spots: [
          { on: firstBird, from: 0, until: 1000, tone: 'dont' },
          { ...view, from: 1000 },
          { on: shutter, from: 2300, tone: 'do' },
        ],
        hand: [drag([inView(80, 92), inView(23, 92)], 1400, 2400), tap(shutter, 3100)],
      },
    },
  };
}
