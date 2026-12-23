/**
 * Balloon Pump: two pumps, left and right, feed one balloon. Pumping them in turn blows it up, one
 * pump at a time; the same side twice in a row stalls both pumps for a moment. From HARD_FROM_LEVEL
 * the balloon leaks and a stall lasts longer. This file is shared by the server, the big screen and
 * phones, so it must stay free of Node and DOM APIs.
 */
import { HARD_FROM_LEVEL, isHard, seededRandom } from './minigames';

export type PumpSide = 'L' | 'R';

export interface BalloonPlan {
  /** How long a stall greys out both pumps. */
  stallMs: number;
  /** Pumps' worth of air the balloon loses a second. 0 until the hard variant. */
  leakPerSecond: number;
  /** The balloon's colour, the same on every phone. */
  color: string;
}

export const BALLOON_COLORS = ['#ff3d7f', '#ffd23f', '#2ee6a6', '#4dd8ff', '#c9a7ff', '#ff8a3d'];
/** Every this many good pumps is a milestone worth cheering. */
export const INFLATE_EVERY = 25;
/** The longest a stall gets, however high the level. */
const LONGEST_STALL_MS = 1200;
/** The fastest the balloon leaks, however high the level. */
const FASTEST_LEAK = 3;

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * How long a stall lasts, how fast the balloon leaks, and its colour. A stall starts at half a
 * second and creeps up a little each level, then jumps to 0.9 seconds for the hard variant and
 * keeps rising. The leak starts at one pump a second when hard and rises to three.
 */
export function balloonPlan(seed: number, level: number): BalloonPlan {
  const random = seededRandom(seed);
  const color = BALLOON_COLORS[Math.floor(random() * BALLOON_COLORS.length)];
  if (!isHard(level)) return { stallMs: 500 + 20 * Math.max(0, level), leakPerSecond: 0, color };
  const past = level - HARD_FROM_LEVEL;
  return {
    stallMs: Math.min(LONGEST_STALL_MS, 900 + 50 * past),
    leakPerSecond: round2(Math.min(FASTEST_LEAK, 1 + 0.25 * past)),
    color,
  };
}

// ---------------------------------------------------------------- the pumps

export interface PumpState {
  /** Pumps' worth of air in the balloon: good pumps less what has leaked out, never below 0. */
  air: number;
  /** Good pumps so far, leaks or not. */
  pumps: number;
  /** Times the same side was pumped twice in a row. */
  stalls: number;
  /** The side pumped last, or null at the start and after a stall, when either side will do. */
  last: PumpSide | null;
  /** Both pumps are stalled until this time, in ms from the start. */
  stallUntil: number;
  /** When the air was last brought up to date, in ms from the start. */
  atMs: number;
}

/**
 * What a press did: a good pump, a stall from pressing the same side twice, or nothing at all
 * because the pumps were already stalled.
 */
export type PumpOutcome = 'pump' | 'stall' | 'stalled';

export const startPumping = (): PumpState => ({
  air: 0,
  pumps: 0,
  stalls: 0,
  last: null,
  stallUntil: 0,
  atMs: 0,
});

/**
 * The state at `atMs`, with whatever leaked out since it was last brought up to date. A flat
 * balloon has nothing left to leak, so it never owes air it hasn't got.
 */
export function leakTo(plan: BalloonPlan, state: PumpState, atMs: number): PumpState {
  if (atMs <= state.atMs) return state;
  const lost = (plan.leakPerSecond * (atMs - state.atMs)) / 1000;
  return { ...state, air: Math.max(0, state.air - lost), atMs };
}

/**
 * Presses one pump at `atMs` from the start. Pressing while stalled does nothing. Pressing the side
 * pressed last stalls both pumps for the plan's stallMs, after which either side is fine.
 */
export function press(
  plan: BalloonPlan,
  state: PumpState,
  side: PumpSide,
  atMs: number
): { state: PumpState; outcome: PumpOutcome } {
  const now = leakTo(plan, state, atMs);
  if (atMs < now.stallUntil) return { state: now, outcome: 'stalled' };
  if (side === now.last) {
    return {
      state: { ...now, last: null, stalls: now.stalls + 1, stallUntil: atMs + plan.stallMs },
      outcome: 'stall',
    };
  }
  return {
    state: { ...now, air: now.air + 1, pumps: now.pumps + 1, last: side },
    outcome: 'pump',
  };
}

/** The score: the air in the balloon, to the nearest whole pump. Higher is better. */
export function balloonScore(state: PumpState): number {
  return Math.max(0, Math.round(state.air));
}
