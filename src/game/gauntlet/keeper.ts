/**
 * Goalkeeper: strikers at the far end of the pitch kick balls at the goal, and the keeper guards it
 * from one of three slots: left, centre and right. A tap on the left or right of the screen moves
 * the keeper one slot that way. A ball is saved if the keeper is in its slot the moment it reaches
 * the goal line, and goes in otherwise. Like minigames.ts, this must stay free of Node and DOM APIs:
 * the server and the big screen may import it too.
 *
 * Times are in ms from the start of the round. Across the pitch, a slot's middle is at slot - 1 in
 * goal units, so the slots sit at -1, 0 and 1. Along it, a ball's depth runs from 1 at the strikers'
 * feet to 0 on the goal line.
 */
import { HARD_FROM_LEVEL, isHard, seededRandom } from './minigames';

/** Left, centre and right, from the keeper's point of view looking out at the strikers. */
export type Slot = 0 | 1 | 2;
export const CENTRE: Slot = 1;
/** Where the three strikers stand across the far end, in goal units. */
export const STRIKER_X = [-2.6, 0, 2.6] as const;
/** No ball reaches the line sooner than this, so there's time to see the first one coming. */
export const FIRST_ARRIVAL_MS = 1200;
/** Nor later than this, so the last one lands before the whistle. */
export const LAST_ARRIVAL_MS = 9750;
/** No ball is kicked before this, so the first wind-up shows after the whistle. */
export const FIRST_KICK_MS = 300;
/** A swerve always leaves at least this long between the bend and the goal line, to react. */
export const SWERVE_REACT_MS = 480;
/** Below this level a faint marker on the goal line shows where each ball will end up. */
export const MARKER_BELOW_LEVEL = 3;

export interface KeeperShot {
  /** When it leaves the striker's boot, and when it reaches the goal line. */
  kickAt: number;
  arriveAt: number;
  /** Which striker kicks it, by their place in STRIKER_X. */
  striker: number;
  /** The slot it heads for first. The same as `slot` unless it swerves. */
  aim: Slot;
  /** The slot it ends in: where the keeper has to be when it arrives. */
  slot: Slot;
  /** How far through its flight a swerve bends, from 0 to 1. 0 when it flies straight. */
  bendAt: number;
  /** Cosmetic: how high it crosses the line, as a share of the goal's height. */
  height: number;
  /** Cosmetic: how high its arc rises in the middle of its flight, likewise. */
  loft: number;
  /** Cosmetic: how fast and which way it spins, from -1 to 1. */
  spin: number;
}

export interface KeeperPlan {
  shots: KeeperShot[];
  /** True when the goal line marks where each ball will end up. */
  markers: boolean;
}

/** Shots in a round: 6 at first, one more a level, up to 18. The bar (see threshold) follows this. */
export function keeperShots(level: number): number {
  return Math.min(18, 6 + level);
}

/** How long a ball takes from the boot to the goal line: 1.7s at first, down to 0.65s by level 13. */
export function flightMs(level: number): number {
  return Math.max(650, Math.round(1700 - 85 * level));
}

/**
 * The least time between two balls arriving, by how many slots the keeper has to cross between
 * them. It shrinks with the level, but never below what two quick taps need.
 */
export function gapMs(level: number, cross: number): number {
  if (cross <= 0) return Math.max(240, 450 - 20 * level);
  if (cross === 1) return Math.max(330, 900 - 50 * level);
  return Math.max(480, 1250 - 60 * level);
}

/** The share of shots that swerve: none until the harder variant, then a fifth, rising to 45%. */
export function swerveShare(level: number): number {
  return isHard(level) ? Math.min(0.45, 0.2 + 0.05 * (level - HARD_FROM_LEVEL)) : 0;
}

const between = (random: () => number, lo: number, hi: number) => lo + random() * (hi - lo);
const round2 = (value: number) => Math.round(value * 100) / 100;
const asSlot = (value: number): Slot => Math.min(2, Math.max(0, Math.round(value))) as Slot;

/**
 * Where each ball ends up. A ball often goes to a new slot, and from the side more often to the
 * centre than right across. The same slot again gets rarer as the level rises.
 */
function slotsFor(random: () => number, level: number, count: number): Slot[] {
  const slots: Slot[] = [asSlot(random() * 3 - 0.5)];
  const same = Math.max(0.15, 0.35 - 0.02 * level);
  while (slots.length < count) {
    const last = slots.at(-1)!;
    const roll = random();
    if (roll < same) slots.push(last);
    else if (last === CENTRE) slots.push(roll < same + (1 - same) / 2 ? 0 : 2);
    else slots.push(roll < same + (1 - same) * 0.6 ? CENTRE : asSlot(2 - last));
  }
  return slots;
}

/** The least gap before each ball after the first: by the slots crossed, and longer for a swerve. */
function leastGaps(level: number, slots: Slot[], swerves: boolean[]): number[] {
  return slots.slice(1).map((slot, index) => {
    const gap = gapMs(level, Math.abs(slot - slots[index]));
    return swerves[index + 1] ? Math.max(gap, gapMs(level, 2)) : gap;
  });
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/**
 * The round's shots, in the order they reach the goal line. Level 0 has 6 slow shots, spread out.
 * Every level adds a shot and makes them fly faster and arrive closer together, so several can be
 * in the air at once. From HARD_FROM_LEVEL some swerve late into the next slot along.
 */
export function keeperPlan(seed: number, level: number): KeeperPlan {
  const random = seededRandom(seed);
  const count = keeperShots(level);
  const flight = flightMs(level);
  const slots = slotsFor(random, level, count);
  // The first two shots fly straight, so everyone gets going before anything bends.
  const swerves = slots.map((_, index) => index >= 2 && random() < swerveShare(level));
  const first = Math.max(FIRST_ARRIVAL_MS, FIRST_KICK_MS + Math.ceil(flight * 1.08));
  const room = LAST_ARRIVAL_MS - first;
  // Too tight to fit (rare): drop the last swerve, or else bring a shot right across back to the
  // centre, until it fits.
  let gaps = leastGaps(level, slots, swerves);
  while (sum(gaps) > room) {
    const swerve = swerves.lastIndexOf(true);
    if (swerve === -1) {
      const across = gaps.findIndex((_, index) => Math.abs(slots[index + 1] - slots[index]) === 2);
      if (across === -1) break;
      slots[across + 1] = CENTRE;
    } else {
      swerves[swerve] = false;
    }
    gaps = leastGaps(level, slots, swerves);
  }
  // The time to spare is shared out at random before the first shot, between shots and after the
  // last, so the rhythm varies without ever bunching shots closer than the least gap.
  const weights = Array.from({ length: count + 1 }, () => 0.5 + random());
  const spare = (room - sum(gaps)) / sum(weights);
  let at = first + weights[0] * spare;
  const shots = slots.map((slot, index): KeeperShot => {
    if (index > 0) at += gaps[index - 1] + weights[index] * spare;
    const arriveAt = Math.round(at);
    const bendAt = swerves[index] ? round2(between(random, 0.55, 0.65)) : 0;
    let ms = Math.round(flight * between(random, 0.92, 1.08));
    if (bendAt > 0) ms = Math.max(ms, Math.ceil(SWERVE_REACT_MS / (1 - bendAt)));
    const kickAt = Math.max(FIRST_KICK_MS, arriveAt - ms);
    const aim = bendAt > 0 ? swerveFrom(random, slot) : slot;
    return {
      kickAt,
      arriveAt,
      striker: Math.floor(random() * STRIKER_X.length),
      aim,
      slot,
      bendAt,
      height: round2(between(random, 0.05, 0.7)),
      loft: round2(between(random, 0.1, 0.45)),
      spin: round2(between(random, -1, 1)),
    };
  });
  return { shots, markers: level < MARKER_BELOW_LEVEL };
}

/** Where a ball swerving into `slot` looks headed first: the slot next to it. */
function swerveFrom(random: () => number, slot: Slot): Slot {
  if (slot !== CENTRE) return CENTRE;
  return random() < 0.5 ? 0 : 2;
}

/** A slot's middle across the goal, in goal units. */
export const slotX = (slot: Slot): number => slot - 1;

export interface BallPoint {
  /** How far through its flight, from 0 at the kick to 1 on the goal line. */
  k: number;
  /** Across the pitch, in goal units. */
  x: number;
  /** Along the pitch, from 1 at the striker to 0 on the goal line. */
  depth: number;
  /** How high off the grass, as a share of the goal's height. */
  lift: number;
  /** How far it has spun, in degrees. */
  turn: number;
}

/**
 * Where a ball is `ms` into the round, for drawing it. It flies straight from the striker's boot to
 * the slot it aims for; a swerve bends off that line partway, sharply at first, into its slot.
 * Before the kick it sits at the striker's feet, and after it arrives it stays on the line.
 */
export function ballAt(shot: KeeperShot, ms: number): BallPoint {
  const k = Math.min(1, Math.max(0, (ms - shot.kickAt) / (shot.arriveAt - shot.kickAt)));
  const from = STRIKER_X[shot.striker];
  let x = from + (slotX(shot.aim) - from) * k;
  if (shot.bendAt > 0 && k > shot.bendAt) {
    const u = (k - shot.bendAt) / (1 - shot.bendAt);
    x += (slotX(shot.slot) - slotX(shot.aim)) * (1 - (1 - u) ** 2);
  }
  return {
    k,
    x,
    depth: 1 - k,
    lift: shot.height * k + shot.loft * Math.sin(Math.PI * k),
    turn: shot.spin * k * 900,
  };
}

/** The slot a ball looks headed for at `ms`: where it aims until it bends, then where it ends. */
export function headingAt(shot: KeeperShot, ms: number): Slot {
  if (shot.bendAt === 0) return shot.slot;
  const bend = shot.kickAt + shot.bendAt * (shot.arriveAt - shot.kickAt);
  return ms >= bend ? shot.slot : shot.aim;
}

// ---------------------------------------------------------------- playing it out

export interface KeeperState {
  /** Where the keeper stands. */
  slot: Slot;
  /** The next shot to reach the line, by its place in the plan. */
  next: number;
  /** Shots saved: the score. */
  saves: number;
  /** Shots let in. */
  goals: number;
  /** Saves in a row since the last goal. */
  run: number;
}

export interface ShotOutcome {
  /** The shot, by its place in the plan. */
  index: number;
  saved: boolean;
}

export function startKeeper(): KeeperState {
  return { slot: CENTRE, next: 0, saves: 0, goals: 0, run: 0 };
}

/** Every shot that has reached the line by `ms`, saved or let in by where the keeper stands. */
export function resolveTo(
  plan: KeeperPlan,
  state: KeeperState,
  ms: number
): { state: KeeperState; outcomes: ShotOutcome[] } {
  const outcomes: ShotOutcome[] = [];
  let next = { ...state };
  while (next.next < plan.shots.length && plan.shots[next.next].arriveAt <= ms) {
    const saved = plan.shots[next.next].slot === next.slot;
    outcomes.push({ index: next.next, saved });
    next = saved
      ? { ...next, next: next.next + 1, saves: next.saves + 1, run: next.run + 1 }
      : { ...next, next: next.next + 1, goals: next.goals + 1, run: 0 };
  }
  return { state: next, outcomes };
}

/**
 * A tap at `ms`: -1 moves the keeper a slot left, 1 a slot right, but not past the posts. Shots
 * that arrived before the tap are settled first, where the keeper stood for them.
 */
export function moveKeeper(
  plan: KeeperPlan,
  state: KeeperState,
  way: -1 | 1,
  ms: number
): { state: KeeperState; outcomes: ShotOutcome[]; moved: boolean } {
  const settled = resolveTo(plan, state, ms);
  const slot = asSlot(settled.state.slot + way);
  return {
    state: { ...settled.state, slot },
    outcomes: settled.outcomes,
    moved: slot !== settled.state.slot,
  };
}

/** True when a run of saves this long is worth a cheer: every 5. */
export const isSaveStreak = (run: number): boolean => run > 0 && run % 5 === 0;
