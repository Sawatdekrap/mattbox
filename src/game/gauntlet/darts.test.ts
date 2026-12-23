import { describe, expect, it } from 'vitest';
import {
  angleBetween,
  canThrow,
  clashAt,
  DART_GAP,
  dartsPlan,
  FLIGHT_MS,
  IMPACT_ANGLE,
  land,
  landingAngle,
  MOST_FILLED,
  NEXT_WHEEL_MS,
  normalize,
  PIN_ARCS,
  rotationAt,
  speedAt,
  startDarts,
  STUN_MS,
  wheelOf,
} from './darts';
import type { DartsPlan, DartsState, DartsWheel } from './darts';
import { formatScore, HARD_FROM_LEVEL, threshold } from './minigames';

const SEEDS = Array.from({ length: 80 }, (_, index) => index * 7919 + 5);
const LEVELS = [0, 1, 2, 3, 4, HARD_FROM_LEVEL, HARD_FROM_LEVEL + 2, HARD_FROM_LEVEL + 5, 40];
const PLAY_MS = 10_000;

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const wheelsAt = (level: number) =>
  SEEDS.flatMap(seed => dartsPlan(seed, level).wheels.slice(0, 8));

/** A wheel spinning steadily at `speed`, from `start`, with these pins: for hand-made cases. */
const steadyWheel = (speed: number, pins: DartsWheel['pins'] = [], start = 0): DartsWheel => ({
  needed: 3,
  pins,
  spin: [{ atMs: 0, ms: 1000, from: speed, to: speed, angle: start }],
  look: 0,
});

/** Times when the wheel changes direction. */
const reversals = (wheel: DartsWheel) =>
  wheel.spin.filter(segment => Math.sign(segment.from) * Math.sign(segment.to) < 0).length;

/**
 * A careful thrower who knows where the wheel will be: waits `pauseMs` after each dart, then throws
 * the first moment the dart would land clear even if it landed `slackMs` early or late.
 */
function carefulRound(plan: DartsPlan, pauseMs: number, slackMs = 40): DartsState {
  let state = startDarts();
  let ready = 0;
  for (let ms = 0; ms + FLIGHT_MS <= PLAY_MS; ms += 10) {
    if (ms < ready || !canThrow(state, ms)) continue;
    const wheel = wheelOf(plan, state);
    const lands = ms + FLIGHT_MS - state.wheelAtMs;
    const clear = [-slackMs, 0, slackMs].every(
      off => clashAt(wheel, state.stuck, landingAngle(wheel, lands + off)) === null
    );
    if (!clear) continue;
    state = land(plan, state, ms + FLIGHT_MS).state;
    ready = ms + FLIGHT_MS + pauseMs;
  }
  return state;
}

/** The narrowest stretch of rim between two pins' edges, or 360 with fewer than two pins. */
function closestPins(wheel: DartsWheel): number {
  let closest = 360;
  for (const [index, pin] of wheel.pins.entries()) {
    for (const other of wheel.pins.slice(index + 1)) {
      closest = Math.min(closest, angleBetween(pin.angle, other.angle) - (pin.arc + other.arc) / 2);
    }
  }
  return closest;
}

/** Packs darts in one at a time, each at the first clear spot round from 0: how many fit, up to `most`. */
function packIn(wheel: DartsWheel, most: number): number {
  const packed: number[] = [];
  for (let angle = 0; angle < 360 && packed.length < most; angle += 0.5) {
    if (clashAt(wheel, packed, angle) === null) packed.push(angle);
  }
  return packed.length;
}

describe('dart wheel', () => {
  it('builds the same plan from the same seed, and a different one from another', () => {
    expect(dartsPlan(42, 3)).toEqual(dartsPlan(42, 3));
    expect(dartsPlan(42, HARD_FROM_LEVEL + 2)).toEqual(dartsPlan(42, HARD_FROM_LEVEL + 2));
    expect(dartsPlan(42, 3)).not.toEqual(dartsPlan(43, 3));
  });

  it('has more wheels than anyone could fill in a round', () => {
    for (const level of LEVELS) {
      const { wheels } = dartsPlan(1, level);
      // Throwing as fast as darts fly, with no clashes and no wait between wheels.
      const fastest = Math.ceil(PLAY_MS / FLIGHT_MS);
      expect(wheels.reduce((sum, wheel) => sum + wheel.needed, 0)).toBeGreaterThan(fastest);
    }
  });

  it('starts with 4 darts a wheel, no pins and a steady spin', () => {
    for (const wheel of wheelsAt(0)) {
      expect(wheel.needed).toBe(4);
      expect(wheel.pins).toEqual([]);
      expect(reversals(wheel)).toBe(0);
      const speeds = new Set(wheel.spin.slice(1).flatMap(segment => [segment.from, segment.to]));
      expect(speeds.size).toBe(1);
      expect(Math.abs([...speeds][0])).toBeGreaterThanOrEqual(95);
      expect(Math.abs([...speeds][0])).toBeLessThanOrEqual(105);
    }
    // Some wheels turn each way.
    expect(new Set(wheelsAt(0).map(wheel => Math.sign(speedAt(wheel, 1000)))).size).toBe(2);
  });

  // Sweeps every level, so slow CI agents need more than the default 5 s.
  it('asks for more darts, more and bigger pins and a faster spin as the level rises', () => {
    const needed = (level: number) => average(wheelsAt(level).map(wheel => wheel.needed));
    const pins = (level: number) => average(wheelsAt(level).map(wheel => wheel.pins.length));
    const arc = (level: number) =>
      average(wheelsAt(level).flatMap(wheel => wheel.pins.map(pin => pin.arc)));
    const fastest = (level: number) =>
      average(
        wheelsAt(level).map(wheel => Math.max(...wheel.spin.map(segment => Math.abs(segment.to))))
      );
    const fewest = (level: number) => Math.min(...wheelsAt(level).map(wheel => wheel.needed));
    for (let level = 0; level < 16; level += 1) {
      // Wheels vary by a dart or a pin, so the averages wobble a little between levels.
      expect(fewest(level + 1)).toBeGreaterThanOrEqual(fewest(level));
      expect(needed(level + 1)).toBeGreaterThan(needed(level) - 0.05);
      expect(pins(level + 1)).toBeGreaterThan(pins(level) - 0.1);
      expect(fastest(level + 1)).toBeGreaterThanOrEqual(fastest(level) * 0.97);
    }
    for (let level = 0; level < 12; level += 1) {
      expect(needed(level + 2)).toBeGreaterThan(needed(level));
    }
    // Level 0 has no pins to measure.
    for (let level = 1; level < 16; level += 1) {
      expect(arc(level + 1)).toBeGreaterThan(arc(level) - 1);
    }
    expect(needed(HARD_FROM_LEVEL)).toBeGreaterThan(needed(0) + 2);
    expect(needed(30)).toBe(10);
    expect(pins(30)).toBeGreaterThan(3.5);
    expect(Math.max(...wheelsAt(30).map(wheel => wheel.pins.length))).toBe(4);
    expect(arc(2)).toBe(PIN_ARCS[0]);
    expect(
      wheelsAt(HARD_FROM_LEVEL + 4).some(wheel => wheel.pins.some(pin => pin.arc === 24))
    ).toBe(true);
  }, 20_000);

  it('eases into a wilder spin a level at a time, with no sudden switch', () => {
    const speeds = (wheel: DartsWheel) => new Set(wheel.spin.slice(1).map(segment => segment.to));
    const changes = (level: number) => average(wheelsAt(level).map(wheel => speeds(wheel).size));
    const turns = (level: number) => average(wheelsAt(level).map(wheel => reversals(wheel)));
    /** How hard the wheel speeds up or slows down at its sharpest, in degrees a second, a second. */
    const sharpest = (level: number) =>
      average(
        wheelsAt(level).map(wheel =>
          Math.max(
            0,
            ...wheel.spin
              .slice(1)
              .filter(segment => segment.from !== segment.to)
              .map(segment => Math.abs(segment.to - segment.from) / (segment.ms / 1000))
          )
        )
      );
    // Steady at level 0; from level 1 the speed drifts, but only from level 3 does it turn back.
    expect(changes(0)).toBe(1);
    expect(changes(1)).toBeGreaterThan(3);
    for (const level of [0, 1, 2]) {
      for (const wheel of wheelsAt(level)) expect(reversals(wheel)).toBe(0);
    }
    expect(turns(3)).toBeGreaterThan(0);
    for (let level = 3; level < 14; level += 1) {
      expect(turns(level + 1)).toBeGreaterThan(turns(level) - 0.15);
    }
    // Until its speed and how quickly it changes stop rising, at about level 11.
    for (let level = 3; level < 11; level += 1) {
      expect(sharpest(level + 1)).toBeGreaterThan(sharpest(level));
    }
    expect(turns(HARD_FROM_LEVEL)).toBeGreaterThan(turns(3));
    expect(turns(HARD_FROM_LEVEL + 6)).toBeGreaterThan(turns(HARD_FROM_LEVEL) + 0.5);
    // Early turns back are slow enough to watch coming, and it only gets snappy much later.
    expect(sharpest(3)).toBeLessThan(200);
    expect(sharpest(HARD_FROM_LEVEL)).toBeLessThan(300);
    expect(sharpest(HARD_FROM_LEVEL + 7)).toBeGreaterThan(700);
  });

  // Sweeps every level, so slow CI agents need more than the default 5 s.
  it('chains the spin with no gaps or jumps in angle or speed', () => {
    for (const level of LEVELS) {
      for (const wheel of wheelsAt(level)) {
        expect(wheel.spin[0]).toMatchObject({ atMs: 0, from: 0 });
        expect(rotationAt(wheel, -500)).toBe(wheel.spin[0].angle);
        for (const [index, segment] of wheel.spin.entries()) {
          expect(segment.ms).toBeGreaterThan(0);
          if (index === 0) continue;
          const last = wheel.spin[index - 1];
          expect(segment.atMs).toBe(last.atMs + last.ms);
          expect(segment.from).toBe(last.to);
          // Just either side of the boundary, the wheel is in the same place.
          const before = rotationAt(wheel, segment.atMs - 0.01);
          const after = rotationAt(wheel, segment.atMs + 0.01);
          expect(Math.abs(after - before)).toBeLessThan(0.05);
          expect(rotationAt(wheel, segment.atMs)).toBeCloseTo(segment.angle, 1);
        }
        const end = wheel.spin.at(-1)!;
        expect(end.atMs + end.ms).toBeGreaterThan(PLAY_MS);
      }
    }
  }, 20_000);

  it('turns by speed times time, and keeps going past its last segment', () => {
    const wheel = steadyWheel(90, [], 30);
    expect(rotationAt(wheel, 0)).toBe(30);
    expect(rotationAt(wheel, 500)).toBeCloseTo(75);
    expect(rotationAt(wheel, 3000)).toBeCloseTo(300);
    expect(speedAt(wheel, 3000)).toBe(90);
    // Spinning up evenly from still to 100 a second over one second covers 50 degrees.
    const spinUp: DartsWheel = {
      ...wheel,
      spin: [{ atMs: 0, ms: 1000, from: 0, to: 100, angle: 0 }],
    };
    expect(rotationAt(spinUp, 1000)).toBeCloseTo(50);
    expect(rotationAt(spinUp, 2000)).toBeCloseTo(150);
    expect(speedAt(spinUp, 500)).toBeCloseTo(50);
  });

  it('lands darts at the bottom of the wheel, wherever it has turned to', () => {
    expect(landingAngle(steadyWheel(90), 0)).toBe(IMPACT_ANGLE);
    // Turned 90 clockwise: the bottom of the screen is 90 on the wheel.
    expect(landingAngle(steadyWheel(90), 1000)).toBeCloseTo(90);
    expect(landingAngle(steadyWheel(-90), 1000)).toBeCloseTo(270);
    expect(landingAngle(steadyWheel(90), 4000)).toBeCloseTo(180);
  });

  it('measures angles the short way round, across 360', () => {
    expect(normalize(-30)).toBe(330);
    expect(normalize(725)).toBe(5);
    expect(angleBetween(10, 350)).toBe(20);
    expect(angleBetween(350, 10)).toBe(20);
    expect(angleBetween(-5, 5)).toBe(10);
    expect(angleBetween(0, 180)).toBe(180);
    expect(angleBetween(720, 0)).toBe(0);
  });

  it('clashes with a dart closer than the gap, or a pin, including across 360', () => {
    const wheel = steadyWheel(90, [{ angle: 90, arc: 16 }]);
    expect(clashAt(wheel, [], 180)).toBeNull();
    expect(clashAt(wheel, [180], 180 + DART_GAP - 0.5)).toBe('dart');
    expect(clashAt(wheel, [180], 180 + DART_GAP)).toBeNull();
    expect(clashAt(wheel, [355], 4)).toBe('dart');
    expect(clashAt(wheel, [355], 6)).toBeNull();
    expect(clashAt(wheel, [3], 358)).toBe('dart');
    expect(clashAt(wheel, [], 97.9)).toBe('pin');
    expect(clashAt(wheel, [], 98)).toBeNull();
    expect(clashAt(wheel, [], 82.1)).toBe('pin');
    const wrapped = steadyWheel(90, [{ angle: 2, arc: 24 }]);
    expect(clashAt(wrapped, [], 352)).toBe('pin');
    expect(clashAt(wrapped, [], 349)).toBeNull();
    // A pin beats a dart when both are in the way.
    expect(clashAt(wrapped, [358], 356)).toBe('pin');
  });

  it('leaves room on every wheel for all its darts, with plenty to spare', () => {
    for (const level of LEVELS) {
      for (const wheel of wheelsAt(level)) {
        const pins = wheel.pins.reduce((sum, pin) => sum + pin.arc, 0);
        expect(wheel.needed * DART_GAP + pins).toBeLessThanOrEqual(MOST_FILLED);
        expect(closestPins(wheel)).toBeGreaterThanOrEqual(DART_GAP);
        expect(packIn(wheel, wheel.needed + 3)).toBe(wheel.needed + 3);
      }
    }
  });

  it('sticks darts, fills wheels, brings on the next and stuns on a clash', () => {
    const plan = dartsPlan(9, 0);
    const first = plan.wheels[0];
    let state = startDarts();
    expect(canThrow(state, 0)).toBe(true);
    // One dart, then a clash with it a full turn later, at the same spot on the wheel.
    const turn = (360 / Math.abs(speedAt(first, 2000))) * 1000;
    let result = land(plan, state, 1000);
    expect(result.outcome).toBe('stuck');
    expect(result.state.stuck).toEqual([landingAngle(first, 1000)]);
    result = land(plan, result.state, 1000 + turn);
    expect(result.outcome).toBe('dart');
    state = result.state;
    expect(state).toMatchObject({ score: 1, clashes: 1, stunUntil: 1000 + turn + STUN_MS });
    expect(canThrow(state, 1000 + turn + STUN_MS - 1)).toBe(false);
    expect(canThrow(state, 1000 + turn + STUN_MS)).toBe(true);
    // Quarter turns apart fill the wheel's 4 darts.
    let at = 1000 + turn + STUN_MS;
    for (let index = 0; index < 3; index += 1) {
      at += turn / 4;
      result = land(plan, result.state, at);
    }
    expect(result.outcome).toBe('filled');
    expect(result.state).toMatchObject({
      wheel: 1,
      wheelAtMs: at + NEXT_WHEEL_MS,
      stuck: [],
      score: 4,
      filled: 1,
      clashes: 1,
    });
    expect(canThrow(result.state, at + NEXT_WHEEL_MS - 1)).toBe(false);
    expect(wheelOf(plan, result.state)).toBe(plan.wheels[1]);
  });

  it('lands on pins as clashes', () => {
    const plan: DartsPlan = { wheels: [steadyWheel(90, [{ angle: 180, arc: 16 }])] };
    const result = land(plan, startDarts(), 0);
    expect(result.outcome).toBe('pin');
    expect(result.state).toMatchObject({ score: 0, clashes: 1, stunUntil: STUN_MS });
  });

  it('sets a bar a careful thrower clears with room for real thumbs', () => {
    for (let level = 0; level <= 14; level += 1) {
      const scores = SEEDS.slice(0, 30).map(
        seed => carefulRound(dartsPlan(seed, level), 350).score
      );
      // A calm thrower who never clashes beats the bar by a quarter or more, on average.
      expect(average(scores)).toBeGreaterThan(threshold('darts', level) * 1.25);
    }
    // Until it turns wild, even the unluckiest wheels leave a careful thrower over the bar.
    for (let level = 0; level < HARD_FROM_LEVEL; level += 1) {
      const scores = SEEDS.slice(0, 30).map(
        seed => carefulRound(dartsPlan(seed, level), 350).score
      );
      expect(Math.min(...scores)).toBeGreaterThan(threshold('darts', level));
    }
    expect(threshold('darts', 0)).toBe(6);
    expect(threshold('darts', 40)).toBe(11);
    expect(formatScore('darts', 1)).toBe('1 dart');
    expect(formatScore('darts', 12)).toBe('12 darts');
  });
});
