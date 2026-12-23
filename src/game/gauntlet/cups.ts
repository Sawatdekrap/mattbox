/**
 * Cup Shuffle: the shell game. A ball goes under one cup, the cups shuffle, and players tap the cup
 * hiding it. It's pass or fail: the shuffle carries the difficulty. Like minigames.ts, this must
 * stay free of Node and DOM APIs: the server and the big screen may import it too.
 */
import { durationMs, HARD_FROM_LEVEL, isHard, seededRandom } from './minigames';

export interface CupsSwap {
  /** The two slots whose cups trade places, counting from 0 on the left. */
  a: number;
  b: number;
  /** When the swap starts, from the start of the round. */
  atMs: number;
  /** How long the swap takes. */
  ms: number;
}

export interface CupsPlan {
  /** How many cups there are. A cup's number is the slot it starts in. */
  cups: number;
  /** The cup the ball starts under. */
  ballCup: number;
  /** How long the ball is shown before the first swap. */
  showMs: number;
  /**
   * The swaps, in order, none overlapping. The cup from slot a passes in front and the one from
   * slot b behind, so which way round the pair is written changes how the swap looks.
   */
  swaps: CupsSwap[];
  /** When taps start to count, just after the last swap lands. */
  pickFromMs: number;
}

/** Where a cup is at some moment: its slot, fractional mid-swap, and how far it has swung. */
export interface CupSpot {
  /** Its place in the row, in slots: 0 is the left slot, 1.5 is halfway between slots 1 and 2. */
  x: number;
  /** How far it has swung towards the player (up to 1) or away (down to -1). 0 when in its slot. */
  depth: number;
  /** Which way it's heading and how fast, from -1 (left) to 1 (right), for a lean. */
  lean: number;
}

/** Players get at least this long after the last swap to pick. */
const PICK_TIME_MS = 3000;
/** The cups settle for a moment after the last swap before taps count. */
const SETTLE_MS = 200;
const FASTEST_MS = 170;
const MOST_SWAPS = 14;

const between = (random: () => number, lo: number, hi: number) =>
  lo + Math.floor(random() * (hi - lo + 1));

/** Three cups, then four once hard, then five three levels after that. */
export function cupCount(level: number): number {
  if (level >= HARD_FROM_LEVEL + 3) return 5;
  return isHard(level) ? 4 : 3;
}

const samePair = (swap: CupsSwap | undefined, a: number, b: number) =>
  swap !== undefined &&
  Math.min(a, b) === Math.min(swap.a, swap.b) &&
  Math.max(a, b) === Math.max(swap.a, swap.b);

/**
 * Two different slots, not the pair just swapped, since a pair swapped twice running is a fake-out
 * and those are planned on purpose. Most swaps move the ball's cup, so it can't just be watched
 * standing still.
 */
function pickPair(
  random: () => number,
  cups: number,
  ballSlot: number,
  last: CupsSwap | undefined
): [number, number] {
  let first = 0;
  let second = 1;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    first = random() < 0.6 ? ballSlot : Math.floor(random() * cups);
    second = (first + 1 + Math.floor(random() * (cups - 1))) % cups;
    if (!samePair(last, first, second)) break;
  }
  // Either cup can be the one that passes in front.
  return random() < 0.5 ? [first, second] : [second, first];
}

/**
 * A shell game: which cup hides the ball, and the swaps that follow. Level 0 has 3 cups and 5 slow
 * swaps of about half a second. Every level adds a swap, up to 14, and speeds them up, down to 170ms.
 * From level 2 some swaps are fake-outs: the same pair again, straight away. From HARD_FROM_LEVEL
 * there are 4 cups, then 5. The swaps always land with at least 3 seconds of the round left to pick.
 */
export function cupsPlan(seed: number, level: number): CupsPlan {
  const random = seededRandom(seed);
  const cups = cupCount(level);
  const ballCup = Math.floor(random() * cups);
  const showMs = Math.max(1000, 1500 - 60 * level);
  const count = Math.min(MOST_SWAPS, 5 + level);
  const baseMs = Math.max(FASTEST_MS, 500 * 0.87 ** level);
  const gapMs = Math.max(20, 160 - 20 * level);
  const fakeChance = level < 2 ? 0 : Math.min(0.3, 0.08 * (level - 1));
  const latestEnd = durationMs('cups', level, seed) - PICK_TIME_MS - SETTLE_MS;

  const swaps: CupsSwap[] = [];
  let ballSlot = ballCup;
  let at = showMs;
  let faked = false;
  while (swaps.length < count) {
    const last = swaps.at(-1);
    // Never two fake-outs in a row: three swaps of one pair would just look stuck.
    const fake: boolean = last !== undefined && !faked && random() < fakeChance;
    const [a, b] = fake && last ? [last.a, last.b] : pickPair(random, cups, ballSlot, last);
    // A little jitter in speed, so the rhythm can't be counted along to.
    const ms = Math.round(Math.max(FASTEST_MS, baseMs * (0.9 + random() * 0.2)));
    if (at + ms > latestEnd) break;
    swaps.push({ a, b, atMs: Math.round(at), ms });
    faked = fake;
    if (ballSlot === a) ballSlot = b;
    else if (ballSlot === b) ballSlot = a;
    // A fake-out follows hard on the swap before it.
    at += ms + (fake ? 0 : between(random, Math.round(gapMs * 0.6), gapMs));
  }
  const lastSwap = swaps.at(-1);
  const end = lastSwap ? lastSwap.atMs + lastSwap.ms : showMs;
  return { cups, ballCup, showMs, swaps, pickFromMs: end + SETTLE_MS };
}

/** Which slot each cup is in once every swap that has finished by `ms` is done. Indexed by cup. */
export function cupSlotsAt(plan: CupsPlan, ms = Infinity): number[] {
  const slotOf = Array.from({ length: plan.cups }, (_, cup) => cup);
  for (const swap of plan.swaps) {
    if (swap.atMs + swap.ms > ms) break;
    const cupA = slotOf.indexOf(swap.a);
    const cupB = slotOf.indexOf(swap.b);
    slotOf[cupA] = swap.b;
    slotOf[cupB] = swap.a;
  }
  return slotOf;
}

/** The slot the ball ends up in, counting from 0 on the left: the right answer. */
export function ballSlotAfter(plan: CupsPlan): number {
  return cupSlotsAt(plan)[plan.ballCup];
}

/** The swap under way at `ms`, and how far through it is, from 0 to 1. */
export function swapAt(plan: CupsPlan, ms: number): { index: number; progress: number } | null {
  for (const [index, swap] of plan.swaps.entries()) {
    if (ms >= swap.atMs && ms < swap.atMs + swap.ms) {
      return { index, progress: (ms - swap.atMs) / swap.ms };
    }
  }
  return null;
}

/** Slow off the mark, quick through the middle and slow into the landing. */
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * Where every cup is at `ms`, indexed by cup. Mid-swap, the two cups swing round the point between
 * their slots, one in front and one behind, like the ends of a turning stick seen side on.
 */
export function cupSpotsAt(plan: CupsPlan, ms: number): CupSpot[] {
  const slots = cupSlotsAt(plan, ms);
  const spots = slots.map((x): CupSpot => ({ x, depth: 0, lean: 0 }));
  const live = swapAt(plan, ms);
  if (!live) return spots;
  const { a, b } = plan.swaps[live.index];
  const turn = Math.PI * easeInOut(live.progress);
  const middle = (a + b) / 2;
  const swing = Math.sin(turn);
  for (const [slot, side] of [
    [a, 1],
    [b, -1],
  ] as const) {
    const cup = slots.indexOf(slot);
    spots[cup] = {
      x: middle + (slot - middle) * Math.cos(turn),
      depth: side * swing,
      lean: Math.sign(middle - slot) * swing,
    };
  }
  return spots;
}

/** Cup Shuffle's score: 1 for the ball's cup, 0 for any other cup or none. */
export function cupsScore(plan: CupsPlan, picked: number | null): number {
  return picked === ballSlotAfter(plan) ? 1 : 0;
}
