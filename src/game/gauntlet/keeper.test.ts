import { describe, expect, it } from 'vitest';
import {
  ballAt,
  CENTRE,
  FIRST_ARRIVAL_MS,
  FIRST_KICK_MS,
  flightMs,
  gapMs,
  headingAt,
  isSaveStreak,
  keeperPlan,
  keeperShots,
  LAST_ARRIVAL_MS,
  MARKER_BELOW_LEVEL,
  moveKeeper,
  resolveTo,
  slotX,
  startKeeper,
  STRIKER_X,
  SWERVE_REACT_MS,
  swerveShare,
} from './keeper';
import type { KeeperPlan, KeeperShot, Slot } from './keeper';
import {
  formatScore,
  formatThreshold,
  HARD_FROM_LEVEL,
  seededRandom,
  threshold,
} from './minigames';

const SEEDS = Array.from({ length: 80 }, (_, index) => index * 7919 + 5);
const LEVELS = [0, 1, 2, 3, 4, HARD_FROM_LEVEL, HARD_FROM_LEVEL + 2, HARD_FROM_LEVEL + 5, 40];
const PLAY_MS = 10_000;

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const shotsAt = (level: number) => SEEDS.flatMap(seed => keeperPlan(seed, level).shots);
const flightOf = (shot: KeeperShot) => shot.arriveAt - shot.kickAt;

/** A plain shot for hand-made cases: straight from the centre striker into `slot`. */
const shotInto = (slot: Slot, arriveAt: number, extra: Partial<KeeperShot> = {}): KeeperShot => ({
  kickAt: arriveAt - 1000,
  arriveAt,
  striker: 1,
  aim: slot,
  slot,
  bendAt: 0,
  height: 0.3,
  loft: 0.2,
  spin: 0.5,
  ...extra,
});

/** The most balls in the air at once. */
function mostInFlight(plan: KeeperPlan): number {
  let most = 0;
  for (const shot of plan.shots) {
    const flying = plan.shots.filter(
      other => other.kickAt <= shot.kickAt && other.arriveAt > shot.kickAt
    );
    most = Math.max(most, flying.length);
  }
  return most;
}

interface Human {
  /** How long it takes to read where a ball is going and start moving, on average. */
  reactMs: number;
  /** How much that varies, either way. */
  spreadMs: number;
  /** The quickest one tap follows another. */
  tapMs: number;
  /** The chance of reading a ball the wrong way at first, then putting it right. */
  misread: number;
}

/** Reads every ball and swerve after a reaction time, sometimes the wrong way at first. */
const SHARP: Human = { reactMs: 380, spreadMs: 80, tapMs: 150, misread: 0.06 };
/** Slow to react, slow to tap, and often reads a ball the wrong way. */
const SLOPPY: Human = { reactMs: 520, spreadMs: 120, tapMs: 200, misread: 0.18 };

/**
 * A human keeper: always guards the next ball to arrive, moving to where they think it's going
 * once they've seen it, a reaction time after the kick (and again after a swerve bends).
 */
function playRound(plan: KeeperPlan, human: Human, seed: number): number {
  const random = seededRandom(seed);
  const react = () =>
    Math.max(180, human.reactMs + (random() + random() + random() - 1.5) * 2 * human.spreadMs);
  const reads = plan.shots.map(shot => {
    const seen = shot.kickAt + react();
    const fixed = seen + react();
    const bent = shot.kickAt + shot.bendAt * flightOf(shot) + react();
    const wrong = random() < human.misread;
    const side: Slot = random() < 0.5 ? 0 : 2;
    const other: Slot = shot.aim === CENTRE ? side : CENTRE;
    return (ms: number): Slot | null => {
      if (ms < seen) return null;
      if (shot.bendAt > 0 && ms >= bent) return shot.slot;
      return wrong && ms < fixed ? other : shot.aim;
    };
  });
  let state = startKeeper();
  let tapped = -Infinity;
  for (let ms = 0; ms <= PLAY_MS; ms += 10) {
    state = resolveTo(plan, state, ms).state;
    if (state.next >= plan.shots.length || ms - tapped < human.tapMs) continue;
    const target = reads[state.next](ms);
    if (target === null || target === state.slot) continue;
    state = moveKeeper(plan, state, target < state.slot ? -1 : 1, ms).state;
    tapped = ms;
  }
  return resolveTo(plan, state, PLAY_MS).state.saves;
}

describe('goalkeeper', () => {
  it('builds the same plan from the same seed, and a different one from another', () => {
    expect(keeperPlan(42, 3)).toEqual(keeperPlan(42, 3));
    expect(keeperPlan(42, HARD_FROM_LEVEL + 2)).toEqual(keeperPlan(42, HARD_FROM_LEVEL + 2));
    expect(keeperPlan(42, 3)).not.toEqual(keeperPlan(43, 3));
  });

  it('takes more shots, faster, as the level rises, up to 18 shots of 0.65s', () => {
    expect(keeperShots(0)).toBe(6);
    expect(keeperShots(12)).toBe(18);
    expect(keeperShots(40)).toBe(18);
    expect(flightMs(0)).toBe(1700);
    expect(flightMs(40)).toBe(650);
    for (let level = 0; level < 16; level += 1) {
      expect(keeperShots(level + 1)).toBeGreaterThanOrEqual(keeperShots(level));
      expect(flightMs(level + 1)).toBeLessThanOrEqual(flightMs(level));
      for (const cross of [0, 1, 2]) {
        expect(gapMs(level + 1, cross)).toBeLessThanOrEqual(gapMs(level, cross));
      }
    }
    for (const level of LEVELS) {
      for (const seed of SEEDS.slice(0, 10)) {
        expect(keeperPlan(seed, level).shots).toHaveLength(keeperShots(level));
      }
    }
    const flight = (level: number) => average(shotsAt(level).map(shot => flightOf(shot)));
    const busiest = (level: number) =>
      average(SEEDS.map(seed => mostInFlight(keeperPlan(seed, level))));
    for (let level = 0; level < 12; level += 1) {
      expect(flight(level + 1)).toBeLessThan(flight(level));
    }
    expect(flight(0)).toBeGreaterThan(1600);
    // Swerves fly a little slower, so the hard levels' straight shots carry the speed.
    const straight = shotsAt(30).filter(shot => shot.bendAt === 0);
    expect(average(straight.map(shot => flightOf(shot)))).toBeLessThan(700);
    // Two balls in the air at once at most at first; three or more later on.
    expect(busiest(0)).toBeLessThanOrEqual(2);
    expect(busiest(HARD_FROM_LEVEL + 5)).toBeGreaterThan(2.8);
  });

  it('only gets tougher between levels: no gap, flight or swerve share eases off', () => {
    expect(gapMs(0, 0)).toBe(450);
    expect(gapMs(0, 1)).toBe(900);
    expect(gapMs(0, 2)).toBe(1250);
    expect(gapMs(40, 0)).toBe(240);
    expect(gapMs(40, 1)).toBe(330);
    expect(gapMs(40, 2)).toBe(480);
    for (let level = 0; level < 30; level += 1) {
      expect(swerveShare(level + 1)).toBeGreaterThanOrEqual(swerveShare(level));
    }
  });

  it('keeps every round fair: in time, in order, and spaced for the slots crossed', () => {
    for (const level of [...LEVELS, 9, 11, 12, 13]) {
      for (const seed of SEEDS) {
        const { shots } = keeperPlan(seed, level);
        for (const [index, shot] of shots.entries()) {
          expect(shot.arriveAt).toBeGreaterThanOrEqual(FIRST_ARRIVAL_MS);
          expect(shot.arriveAt).toBeLessThanOrEqual(LAST_ARRIVAL_MS);
          expect(shot.kickAt).toBeGreaterThanOrEqual(FIRST_KICK_MS);
          expect(flightOf(shot)).toBeGreaterThanOrEqual(Math.min(flightMs(level) * 0.9, 1000));
          expect(STRIKER_X[shot.striker]).toBeDefined();
          expect(shot.height).toBeGreaterThanOrEqual(0);
          expect(shot.height).toBeLessThanOrEqual(0.7);
          if (index === 0) continue;
          const last = shots[index - 1];
          const cross = Math.abs(shot.slot - last.slot);
          // Rounding the times can shave a millisecond.
          // A swerve always gets the longest gap, as if right across.
          const least =
            shot.bendAt > 0 ? Math.max(gapMs(level, cross), gapMs(level, 2)) : gapMs(level, cross);
          expect(shot.arriveAt - last.arriveAt).toBeGreaterThanOrEqual(least - 1);
        }
        // Never so tight that a keeper can't get there, even at the fastest.
        expect(
          Math.min(...shots.slice(1).map((shot, index) => shot.arriveAt - shots[index].arriveAt))
        ).toBeGreaterThanOrEqual(239);
      }
    }
  });

  it('spreads its shots across all three slots, crossing right over less than to the centre', () => {
    for (const level of [0, HARD_FROM_LEVEL + 3]) {
      const shots = SEEDS.map(seed => keeperPlan(seed, level).shots);
      const slots = shots.flat().map(shot => shot.slot);
      for (const slot of [0, 1, 2]) {
        expect(slots.filter(one => one === slot).length / slots.length).toBeGreaterThan(0.2);
      }
      const moves = shots.flatMap(round =>
        round.slice(1).map((shot, index) => Math.abs(shot.slot - round[index].slot))
      );
      const across = moves.filter(cross => cross === 2).length;
      const over = moves.filter(cross => cross === 1).length;
      expect(across).toBeGreaterThan(0);
      expect(across).toBeLessThan(over);
    }
  });

  it('swerves only once hard, more often each level, late and into the next slot along', () => {
    const swerving = (level: number) =>
      average(shotsAt(level).map(shot => (shot.bendAt > 0 ? 1 : 0)));
    for (let level = 0; level < HARD_FROM_LEVEL; level += 1) {
      expect(swerveShare(level)).toBe(0);
      expect(swerving(level)).toBe(0);
    }
    expect(swerving(HARD_FROM_LEVEL)).toBeGreaterThan(0.1);
    expect(swerving(HARD_FROM_LEVEL + 5)).toBeGreaterThan(swerving(HARD_FROM_LEVEL) + 0.1);
    expect(swerveShare(40)).toBeCloseTo(0.45);
    for (const level of [HARD_FROM_LEVEL, HARD_FROM_LEVEL + 3, 40]) {
      for (const seed of SEEDS) {
        const { shots } = keeperPlan(seed, level);
        // The first two always fly straight.
        expect(shots[0].bendAt + shots[1].bendAt).toBe(0);
        for (const shot of shots.filter(one => one.bendAt === 0)) expect(shot.aim).toBe(shot.slot);
        for (const shot of shots.filter(one => one.bendAt > 0)) {
          expect(Math.abs(shot.aim - shot.slot)).toBe(1);
          expect(shot.bendAt).toBeGreaterThanOrEqual(0.55);
          expect(shot.bendAt).toBeLessThanOrEqual(0.65);
          // Always time to see it bend and get across.
          expect((1 - shot.bendAt) * flightOf(shot)).toBeGreaterThanOrEqual(SWERVE_REACT_MS - 1);
        }
      }
    }
  });

  it('marks where balls land only at the easiest levels', () => {
    for (let level = 0; level < MARKER_BELOW_LEVEL; level += 1) {
      expect(keeperPlan(1, level).markers).toBe(true);
    }
    expect(keeperPlan(1, MARKER_BELOW_LEVEL).markers).toBe(false);
    expect(keeperPlan(1, 40).markers).toBe(false);
  });

  it('flies a ball from the boot to its slot, arcing over and spinning', () => {
    const shot = shotInto(2, 2000, { striker: 0, height: 0.4, loft: 0.3 });
    expect(ballAt(shot, 0)).toMatchObject({ k: 0, x: STRIKER_X[0], depth: 1, lift: 0, turn: 0 });
    const half = ballAt(shot, 1500);
    expect(half.k).toBe(0.5);
    expect(half.x).toBeCloseTo((STRIKER_X[0] + 1) / 2);
    expect(half.depth).toBe(0.5);
    expect(half.lift).toBeCloseTo(0.2 + 0.3);
    expect(half.turn).toBeCloseTo(225);
    const end = ballAt(shot, 2000);
    expect(end).toMatchObject({ k: 1, depth: 0 });
    expect(end.x).toBeCloseTo(slotX(2));
    expect(end.lift).toBeCloseTo(0.4);
    // It stays on the line after.
    expect(ballAt(shot, 5000)).toEqual(end);
    expect(slotX(0)).toBe(-1);
    expect(slotX(CENTRE)).toBe(0);
  });

  it('bends a swerve off its line partway, sharply at first, into its slot', () => {
    const shot = shotInto(0, 2000, { aim: 1, bendAt: 0.6 });
    // On the way to the centre until the bend.
    expect(ballAt(shot, 1300).x).toBeCloseTo(0);
    expect(ballAt(shot, 1600).x).toBeCloseTo(0);
    expect(headingAt(shot, 1599)).toBe(1);
    expect(headingAt(shot, 1600)).toBe(0);
    // Most of the way over by halfway through the bend, and in its slot at the line.
    expect(ballAt(shot, 1800).x).toBeCloseTo(-0.75);
    expect(ballAt(shot, 2000).x).toBeCloseTo(-1);
    // Straight shots head for their slot all the way.
    expect(headingAt(shotInto(2, 2000), 1000)).toBe(2);
  });

  it('saves a shot when the keeper is in its slot as it arrives, and lets it in otherwise', () => {
    const plan: KeeperPlan = {
      shots: [shotInto(1, 2000), shotInto(0, 3000), shotInto(2, 4000), shotInto(2, 4300)],
      markers: false,
    };
    let state = startKeeper();
    expect(state).toEqual({ slot: CENTRE, next: 0, saves: 0, goals: 0, run: 0 });
    let result = resolveTo(plan, state, 1999);
    expect(result.outcomes).toEqual([]);
    result = resolveTo(plan, result.state, 2000);
    expect(result.outcomes).toEqual([{ index: 0, saved: true }]);
    state = result.state;
    expect(state).toMatchObject({ next: 1, saves: 1, goals: 0, run: 1 });
    // Move left in time for the second.
    let move = moveKeeper(plan, state, -1, 2500);
    expect(move).toMatchObject({ moved: true, outcomes: [] });
    // Against the left post: no further.
    move = moveKeeper(plan, move.state, -1, 2600);
    expect(move.moved).toBe(false);
    expect(move.state.slot).toBe(0);
    // A tap after the second arrived settles it first, where the keeper stood: saved.
    move = moveKeeper(plan, move.state, 1, 3050);
    expect(move.outcomes).toEqual([{ index: 1, saved: true }]);
    expect(move.state).toMatchObject({ slot: 1, saves: 2, run: 2 });
    // Still in the centre when the third and fourth arrive: both go in, and the run resets.
    result = resolveTo(plan, move.state, 9000);
    expect(result.outcomes).toEqual([
      { index: 2, saved: false },
      { index: 3, saved: false },
    ]);
    expect(result.state).toMatchObject({ next: 4, saves: 2, goals: 2, run: 0 });
    // Nothing left to settle.
    expect(resolveTo(plan, result.state, 10_000).outcomes).toEqual([]);
    move = moveKeeper(plan, result.state, 1, 9500);
    expect(move.state).toMatchObject({ slot: 2, saves: 2, goals: 2 });
  });

  it('cheers every fifth save in a row', () => {
    expect([0, 1, 4, 5, 6, 10, 15].filter(run => isSaveStreak(run))).toEqual([5, 10, 15]);
  });

  it('never needs more saves than there are shots, with misses to spare', () => {
    for (let level = 0; level < 40; level += 1) {
      const bar = threshold('keeper', level);
      expect(bar).toBeLessThanOrEqual(keeperShots(level) - 2);
    }
    // More room for misses once the shots pile up.
    expect(keeperShots(40) - threshold('keeper', 40)).toBeGreaterThan(
      keeperShots(0) - threshold('keeper', 0)
    );
    expect(threshold('keeper', 0)).toBe(4);
    expect(threshold('keeper', 40)).toBe(14);
    expect(formatScore('keeper', 1)).toBe('1 save');
    expect(formatThreshold('keeper', 9)).toBe('9+ saves');
  });

  it('sets a bar a sharp keeper clears at every level', () => {
    for (let level = 0; level <= 15; level += 1) {
      const scores = SEEDS.map((seed, index) =>
        playRound(keeperPlan(seed, level), SHARP, index + 1)
      );
      const bar = threshold('keeper', level);
      // Clears it nearly every time, and saves well over the bar on average.
      expect(scores.filter(score => score >= bar).length / scores.length).toBeGreaterThan(0.95);
      expect(average(scores)).toBeGreaterThan(bar + 1.5);
    }
  });

  it('catches out a sloppy keeper once the shots speed up and swerve', () => {
    const passRate = (level: number) => {
      const scores = SEEDS.map((seed, index) =>
        playRound(keeperPlan(seed, level), SLOPPY, index + 1)
      );
      return scores.filter(score => score >= threshold('keeper', level)).length / scores.length;
    };
    // Fine on the easy levels…
    expect(passRate(0)).toBe(1);
    expect(passRate(2)).toBe(1);
    // …but falls short more and more once it turns hard.
    expect(passRate(HARD_FROM_LEVEL + 4)).toBeLessThan(0.7);
    expect(passRate(HARD_FROM_LEVEL + 6)).toBeLessThan(0.35);
    expect(passRate(15)).toBeLessThan(0.15);
  });
});
