/**
 * Dart Wheel: a wheel spins up top, and every tap throws a dart straight up into its bottom. A dart
 * that lands too close to another dart, or on a pin, clangs off and stuns the thrower. Fill a wheel
 * with all the darts it needs and it bursts, and the next one arrives. Like minigames.ts, this must
 * stay free of Node and DOM APIs: the server and the big screen may import it too.
 *
 * Angles are in degrees, clockwise from the top. A wheel's own angles turn with it: a dart stuck at
 * angle a on the wheel is on screen at a plus however far the wheel has turned.
 */
import { HARD_FROM_LEVEL, isHard, seededRandom } from './minigames';

/** How long a dart takes from the hand to the wheel. Players have to lead a moving wheel by this. */
export const FLIGHT_MS = 100;
/** How long a clash stuns the thrower: no throwing until it passes. */
export const STUN_MS = 800;
/** After a wheel bursts, the next one starts spinning this long later. No throwing until then. */
export const NEXT_WHEEL_MS = 450;
/** Darts must land at least this far apart, around the wheel, or they clash. */
export const DART_GAP = 11;
/** Where on screen darts hit the wheel: its bottom. */
export const IMPACT_ANGLE = 180;
/** A new wheel spins up from still over this long, while it drops into place. */
export const SPIN_UP_MS = 300;
/** Pins' sizes: the arc of the rim each one blocks. Bigger pins come in at higher levels. */
export const PIN_ARCS = [10, 16, 24] as const;
/**
 * However many darts a wheel needs and pins it has, they never take up more of the rim than this,
 * so there's always room to spare even when darts land unevenly.
 */
export const MOST_FILLED = 240;
/** More wheels than anyone could fill in a round, even throwing as fast as darts can fly. */
const WHEELS = 30;
/** Each wheel's spin is planned this far ahead, past the longest a round lasts. */
const SPIN_PLAN_MS = 12_000;

export interface SpinSegment {
  /** When it starts, from when the wheel arrived. */
  atMs: number;
  ms: number;
  /** Its speed at the start and at the end, in degrees a second, clockwise. It changes evenly. */
  from: number;
  to: number;
  /** How far the wheel has turned by the time it starts. */
  angle: number;
}

export interface DartsPin {
  /** Where it sits on the wheel. */
  angle: number;
  /** How much of the rim it blocks, centred on its angle. */
  arc: number;
}

export interface DartsWheel {
  /** Darts it takes to fill it. */
  needed: number;
  /** Pins in the rim, spaced so none touch. */
  pins: DartsPin[];
  /**
   * How it spins, segment after segment with no gaps, each picking up at the speed and angle the
   * one before left off. Past the last, it carries on at that speed.
   */
  spin: SpinSegment[];
  /** Which of the wheel paint jobs to use. */
  look: number;
}

export interface DartsPlan {
  wheels: DartsWheel[];
}

const between = (random: () => number, lo: number, hi: number) => lo + random() * (hi - lo);
const pick = <T>(random: () => number, items: readonly T[]): T =>
  items[Math.floor(random() * items.length)];

/** An angle brought into 0 to 360. */
export function normalize(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

/** The shorter way round between two angles, from 0 to 180. */
export function angleBetween(a: number, b: number): number {
  const apart = Math.abs(normalize(a) - normalize(b));
  return Math.min(apart, 360 - apart);
}

/** Darts a wheel needs: 4 at first, more every other level, up to 10. Some need one more. */
function neededFor(random: () => number, level: number): number {
  const extra = level >= 2 && random() < 0.35 ? 1 : 0;
  return Math.min(10, 4 + Math.floor(level / 2) + extra);
}

/** No pins at level 0, then one more every other level, up to 4. From 2 up, a wheel may have one fewer. */
function pinCountFor(random: () => number, level: number): number {
  if (level === 0) return 0;
  const most = Math.min(4, 1 + Math.floor((level - 1) / 2));
  return most >= 2 && random() < 0.3 ? most - 1 : most;
}

/** Small pins only at first, then medium, then big ones once hard, and no small ones later still. */
function pinArcsFor(level: number): readonly number[] {
  if (level < 3) return [PIN_ARCS[0]];
  if (!isHard(level)) return [PIN_ARCS[0], PIN_ARCS[1]];
  return level < HARD_FROM_LEVEL + 3 ? PIN_ARCS : [PIN_ARCS[1], PIN_ARCS[2]];
}

/** Pins at random spots round the rim, at least a dart's gap apart, so darts can fit between. */
function placePins(random: () => number, count: number, arcs: readonly number[]): DartsPin[] {
  const pins: DartsPin[] = [];
  for (let attempt = 0; pins.length < count && attempt < 200; attempt += 1) {
    const pin = { angle: Math.round(random() * 360) % 360, arc: pick(random, arcs) };
    const clear = pins.every(
      other => angleBetween(other.angle, pin.angle) >= (other.arc + pin.arc) / 2 + DART_GAP
    );
    if (clear) pins.push(pin);
  }
  return pins;
}

/** Lays segments end to end, working out the angle each one starts at. */
function chain(start: number, parts: Omit<SpinSegment, 'atMs' | 'angle'>[]): SpinSegment[] {
  const segments: SpinSegment[] = [];
  let atMs = 0;
  let angle = start;
  for (const part of parts) {
    segments.push({ ...part, atMs, angle });
    angle += ((part.from + part.to) / 2) * (part.ms / 1000);
    atMs += part.ms;
  }
  return segments;
}

/** How a level's wheels spin. Each part ramps smoothly with the level, rather than all at once. */
export interface SpinStyle {
  /** The fastest it turns, in degrees a second. */
  top: number;
  /** How far each change of speed can take it, as a share of the top speed. 0 is a steady spin. */
  swing: number;
  /** The chance each change of speed turns it back the other way. */
  reverse: number;
  /** How long it holds a speed between changes, shortest and longest. */
  holdMs: readonly [number, number];
  /**
   * How long a change takes for a full top speed's worth of difference. Bigger changes take longer,
   * so a turn back slows it to a stop and winds it up again rather than snapping round.
   */
  rampMs: number;
}

/**
 * Level 0 spins steadily, a little brisker than a stroll. From level 1 its speed starts to drift,
 * from level 3 it sometimes slows to a stop and turns back, and every level after that it changes
 * more often, by more, more quickly, and turns back more.
 */
export function spinStyle(level: number): SpinStyle {
  return {
    top: Math.min(310, 105 + 17 * level),
    swing: level < 1 ? 0 : Math.min(0.7, 0.15 + 0.06 * (level - 1)),
    reverse: level < 3 ? 0 : Math.min(0.55, 0.12 + 0.07 * (level - 3)),
    holdMs: [Math.max(500, 1600 - 100 * level), Math.max(900, 2600 - 140 * level)],
    rampMs: Math.max(220, 1100 - 85 * level),
  };
}

/**
 * A wheel's spin: it holds a speed for a while, then eases to another, sometimes the other way
 * round, as the level's style says. A steady style never changes.
 */
function wheelSpin(random: () => number, level: number): Omit<SpinSegment, 'atMs' | 'angle'>[] {
  const style = spinStyle(level);
  const way = random() < 0.5 ? -1 : 1;
  const sized = () => Math.round(between(random, 1 - style.swing, 1) * style.top * 0.97);
  let speed = way * Math.round(style.top * between(random, 0.92, 1));
  if (style.swing > 0) speed = way * sized();
  const parts = [{ ms: SPIN_UP_MS, from: 0, to: speed }];
  if (style.swing === 0) {
    parts.push({ ms: SPIN_PLAN_MS - SPIN_UP_MS, from: speed, to: speed });
    return parts;
  }
  let total = SPIN_UP_MS;
  while (total < SPIN_PLAN_MS) {
    const hold = Math.round(between(random, ...style.holdMs));
    parts.push({ ms: hold, from: speed, to: speed });
    // A change big enough to notice: a tenth of the top speed at least.
    let next = speed;
    for (let attempt = 0; attempt < 20 && Math.abs(next - speed) < style.top * 0.1; attempt += 1) {
      const flip = random() < style.reverse ? -1 : 1;
      next = Math.sign(speed) * flip * sized();
    }
    const ramp = Math.round(style.rampMs * (0.4 + Math.abs(next - speed) / style.top));
    parts.push({ ms: ramp, from: speed, to: next });
    speed = next;
    total += hold + ramp;
  }
  return parts;
}

/**
 * The round's wheels. Level 0 wheels need 4 darts each, spin steadily and have no pins. Each level
 * asks for more darts per wheel, adds pins and spins faster and more erratically (see spinStyle).
 * From HARD_FROM_LEVEL pins come bigger.
 */
export function dartsPlan(seed: number, level: number): DartsPlan {
  const random = seededRandom(seed);
  const arcs = pinArcsFor(level);
  const wheels = Array.from({ length: WHEELS }, (_, index): DartsWheel => {
    const needed = neededFor(random, level);
    const pins = placePins(random, pinCountFor(random, level), arcs);
    const start = Math.round(random() * 360);
    const spin = chain(start, wheelSpin(random, level));
    return { needed, pins, spin, look: index };
  });
  return { wheels };
}

/** How far the wheel has turned `ms` after it arrived, in degrees. Still before it arrives. */
export function rotationAt(wheel: DartsWheel, ms: number): number {
  const first = wheel.spin[0];
  if (ms <= first.atMs) return first.angle;
  let index = 0;
  while (index + 1 < wheel.spin.length && wheel.spin[index + 1].atMs <= ms) index += 1;
  const segment = wheel.spin[index];
  const seconds = segment.ms / 1000;
  const t = (ms - segment.atMs) / 1000;
  if (t >= seconds) {
    return segment.angle + ((segment.from + segment.to) / 2) * seconds + segment.to * (t - seconds);
  }
  return segment.angle + segment.from * t + ((segment.to - segment.from) * t * t) / (2 * seconds);
}

/** How fast the wheel is turning `ms` after it arrived, in degrees a second, clockwise. */
export function speedAt(wheel: DartsWheel, ms: number): number {
  if (ms <= 0) return 0;
  let segment = wheel.spin[0];
  for (const one of wheel.spin) if (one.atMs <= ms) segment = one;
  const k = Math.min(1, (ms - segment.atMs) / segment.ms);
  return segment.from + (segment.to - segment.from) * k;
}

/** Where on the wheel a dart landing `ms` after it arrived goes in. */
export function landingAngle(wheel: DartsWheel, ms: number): number {
  return normalize(IMPACT_ANGLE - rotationAt(wheel, ms));
}

export type Clash = 'dart' | 'pin';

/** What a dart landing at `angle` on the wheel hits, if anything, with these darts already in. */
export function clashAt(wheel: DartsWheel, stuck: readonly number[], angle: number): Clash | null {
  if (wheel.pins.some(pin => angleBetween(pin.angle, angle) < pin.arc / 2)) return 'pin';
  if (stuck.some(other => angleBetween(other, angle) < DART_GAP)) return 'dart';
  return null;
}

// ---------------------------------------------------------------- playing it out

export interface DartsState {
  /** The wheel up now, by its place in the plan. */
  wheel: number;
  /** When it arrived, from the start of the round: its spin starts then. */
  wheelAtMs: number;
  /** Where the darts stuck in it are, on the wheel. */
  stuck: number[];
  /** Darts stuck in every wheel so far: the score. */
  score: number;
  /** Wheels filled. */
  filled: number;
  clashes: number;
  /** No throwing until then, after a clash. */
  stunUntil: number;
}

export type DartsOutcome = 'stuck' | 'filled' | Clash;

export function startDarts(): DartsState {
  return { wheel: 0, wheelAtMs: 0, stuck: [], score: 0, filled: 0, clashes: 0, stunUntil: 0 };
}

/** The wheel up now. */
export function wheelOf(plan: DartsPlan, state: DartsState): DartsWheel {
  return plan.wheels[state.wheel % plan.wheels.length];
}

/** True when a dart can be thrown at `ms` from the start: not stunned, and the wheel is in. */
export function canThrow(state: DartsState, ms: number): boolean {
  return ms >= state.stunUntil && ms >= state.wheelAtMs;
}

/**
 * A dart lands at `ms` from the start of the round. It sticks, and may fill the wheel, which brings
 * on the next; or it clashes, bounces off and stuns the thrower.
 */
export function land(
  plan: DartsPlan,
  state: DartsState,
  ms: number
): { state: DartsState; outcome: DartsOutcome; angle: number } {
  const wheel = wheelOf(plan, state);
  const angle = landingAngle(wheel, ms - state.wheelAtMs);
  const clash = clashAt(wheel, state.stuck, angle);
  if (clash) {
    return {
      state: { ...state, clashes: state.clashes + 1, stunUntil: ms + STUN_MS },
      outcome: clash,
      angle,
    };
  }
  const stuck = [...state.stuck, angle];
  const score = state.score + 1;
  if (stuck.length < wheel.needed)
    return { state: { ...state, stuck, score }, outcome: 'stuck', angle };
  return {
    state: {
      ...state,
      wheel: state.wheel + 1,
      wheelAtMs: ms + NEXT_WHEEL_MS,
      stuck: [],
      score,
      filled: state.filled + 1,
    },
    outcome: 'filled',
    angle,
  };
}
