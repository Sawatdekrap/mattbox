import { describe, expect, it } from 'vitest';
import { durationMs, formatScore, HARD_FROM_LEVEL, threshold } from './minigames';
import {
  caughtAt,
  FAKE_TURN,
  GOAL_M,
  graceFor,
  headTurnAt,
  holdMetres,
  lightAt,
  paceAt,
  PERFECT_M,
  perfectHolds,
  redlightPlan,
  redlightScore,
  runOutcome,
} from './redlight';
import type { Hold, LightKind, RedlightPlan } from './redlight';

const SEEDS = Array.from({ length: 150 }, (_, index) => index * 7919 + 1);
const LEVELS = [0, 1, 2, 3, 4, HARD_FROM_LEVEL, HARD_FROM_LEVEL + 3, HARD_FROM_LEVEL + 10, 40];
const END = durationMs('redlight', 0, 1);

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const plansAt = (level: number) => SEEDS.map(seed => redlightPlan(seed, level));
const count = (plan: RedlightPlan, kind: LightKind) =>
  plan.phases.filter(phase => phase.kind === kind).length;

/** A hand-built plan: 2s green, 1s warn, 1s red, then green to the end, at 10 m/s. */
const SIMPLE: RedlightPlan = {
  phases: [
    { kind: 'green', atMs: 0, ms: 2000 },
    { kind: 'warn', atMs: 2000, ms: 1000 },
    { kind: 'red', atMs: 3000, ms: 1000 },
    { kind: 'green', atMs: 4000, ms: 6000 },
  ],
  graceMs: 400,
  speed: 10,
  rampMs: 200,
};

/**
 * A careful player: starts running `react` ms after each green, and lets go `react` ms after the
 * head starts to turn, fake-out or not.
 */
function carefulHolds(plan: RedlightPlan, react: number): Hold[] {
  const holds: Hold[] = [];
  let from: number | null = react;
  for (const [index, phase] of plan.phases.entries()) {
    if ((phase.kind === 'warn' || phase.kind === 'fake') && from !== null) {
      holds.push({ from, to: phase.atMs + react });
      from = null;
    }
    if (phase.kind === 'green' && index > 0) from = phase.atMs + react;
  }
  if (from !== null) holds.push({ from, to: END });
  return holds.filter(hold => hold.to > hold.from);
}

describe('red light', () => {
  it('builds the same plan from the same seed, and a different one from another', () => {
    expect(redlightPlan(42, 3)).toEqual(redlightPlan(42, 3));
    expect(redlightPlan(42, HARD_FROM_LEVEL + 2)).toEqual(redlightPlan(42, HARD_FROM_LEVEL + 2));
    expect(redlightPlan(42, 3)).not.toEqual(redlightPlan(43, 3));
  });

  it('fills the round with phases back to back, starting with a long green', () => {
    for (const level of LEVELS) {
      for (const plan of plansAt(level)) {
        const [first] = plan.phases;
        expect(first.kind).toBe('green');
        expect(first.atMs).toBe(0);
        expect(first.ms).toBeGreaterThanOrEqual(1500);
        let at = 0;
        for (const phase of plan.phases) {
          expect(phase.atMs).toBe(at);
          expect(phase.ms).toBeGreaterThan(0);
          at += phase.ms;
        }
        // Red only ever comes after the head has turned round, and a turn only after green.
        const before = (kinds: LightKind[]) =>
          plan.phases.flatMap((phase, index) =>
            kinds.includes(phase.kind) ? [plan.phases[index - 1].kind] : []
          );
        expect(new Set(before(['red']))).toEqual(new Set(['warn']));
        expect(before(['warn', 'fake']).every(kind => kind === 'green')).toBe(true);
        expect(at).toBe(END);
        expect(count(plan, 'red')).toBeGreaterThanOrEqual(1);
        expect(plan.speed).toBeGreaterThanOrEqual(9);
        expect(plan.speed).toBeLessThanOrEqual(20);
      }
    }
  });

  it('shortens the warning and the grace, and adds reds, as the level rises', () => {
    const warnMs = (level: number) =>
      average(
        plansAt(level)
          .flatMap(plan =>
            plan.phases.filter(phase => phase.kind === 'warn' && phase.atMs + phase.ms < END)
          )
          .map(phase => phase.ms)
      );
    const reds = (level: number) => average(plansAt(level).map(plan => count(plan, 'red')));
    for (let level = 0; level < HARD_FROM_LEVEL; level += 1) {
      expect(warnMs(level + 1)).toBeLessThan(warnMs(level));
      expect(graceFor(level + 1)).toBeLessThan(graceFor(level));
    }
    expect(warnMs(0)).toBeGreaterThan(850);
    expect(reds(4)).toBeGreaterThan(reds(0));
    expect(graceFor(0)).toBe(400);
    expect(graceFor(HARD_FROM_LEVEL)).toBe(200);
    expect(graceFor(40)).toBe(200);
    for (const plan of plansAt(HARD_FROM_LEVEL)) expect(plan.graceMs).toBe(200);
  });

  it('fakes players out, turns without warning and swaps quickly only when hard', () => {
    const fakes = (level: number) => average(plansAt(level).map(plan => count(plan, 'fake')));
    for (let level = 0; level < HARD_FROM_LEVEL; level += 1) expect(fakes(level)).toBe(0);
    expect(fakes(HARD_FROM_LEVEL)).toBeGreaterThan(0.3);
    expect(fakes(HARD_FROM_LEVEL + 5)).toBeGreaterThan(fakes(HARD_FROM_LEVEL));
    const hard = plansAt(HARD_FROM_LEVEL).flatMap(plan => plan.phases);
    expect(hard.some(phase => phase.kind === 'warn' && phase.ms < 200)).toBe(true);
    expect(hard.some(phase => phase.kind === 'green' && phase.atMs > 0 && phase.ms < 800)).toBe(
      true
    );
    const easy = plansAt(HARD_FROM_LEVEL - 1).flatMap(plan => plan.phases);
    expect(easy.every(phase => phase.kind !== 'warn' || phase.ms >= 280)).toBe(true);
  });

  it('says which phase is under way, and how far round the head has turned', () => {
    expect(lightAt(SIMPLE, -50)).toMatchObject({ index: 0, progress: 0 });
    expect(lightAt(SIMPLE, 1000)).toMatchObject({ index: 0, progress: 0.5 });
    expect(lightAt(SIMPLE, 2500).phase.kind).toBe('warn');
    expect(lightAt(SIMPLE, 3000).phase.kind).toBe('red');
    expect(lightAt(SIMPLE, 99_999)).toMatchObject({ index: 3, progress: 1 });

    expect(headTurnAt(SIMPLE, 1000)).toBe(0);
    expect(headTurnAt(SIMPLE, 2500)).toBeCloseTo(0.5);
    expect(headTurnAt(SIMPLE, 2900)).toBeGreaterThan(0.9);
    expect(headTurnAt(SIMPLE, 3500)).toBe(1);
    expect(headTurnAt(SIMPLE, 4000)).toBe(1);
    expect(headTurnAt(SIMPLE, 4100)).toBeLessThan(1);
    expect(headTurnAt(SIMPLE, 4500)).toBe(0);

    const faked = plansAt(HARD_FROM_LEVEL + 5).find(plan => count(plan, 'fake') > 0)!;
    const fake = faked.phases.find(phase => phase.kind === 'fake')!;
    const turns = Array.from({ length: 21 }, (_, step) =>
      headTurnAt(faked, fake.atMs + (fake.ms * step) / 20)
    );
    expect(Math.max(...turns)).toBeCloseTo(FAKE_TURN, 1);
    expect(Math.max(...turns)).toBeLessThanOrEqual(FAKE_TURN);
    expect(turns.at(-1)).toBeLessThan(0.05);
  });

  it('speeds a runner up quickly, then runs flat out', () => {
    expect(holdMetres(SIMPLE, 0)).toBe(0);
    expect(holdMetres(SIMPLE, 100)).toBeCloseTo(0.25);
    expect(holdMetres(SIMPLE, 200)).toBeCloseTo(1);
    expect(holdMetres(SIMPLE, 1200)).toBeCloseTo(11);
    expect(paceAt(SIMPLE, 0)).toBe(0);
    expect(paceAt(SIMPLE, 100)).toBe(5);
    expect(paceAt(SIMPLE, 5000)).toBe(10);
  });

  it('catches a runner still moving once the grace after red runs out', () => {
    // Held right through the red: caught as the grace runs out.
    expect(caughtAt(SIMPLE, [{ from: 0, to: 5000 }])).toBe(3400);
    expect(caughtAt(SIMPLE, [{ from: 0, to: Infinity }])).toBe(3400);
    // Let go during the warning or the grace: safe. Let go right on the grace: still safe.
    expect(caughtAt(SIMPLE, [{ from: 0, to: 2900 }])).toBeNull();
    expect(caughtAt(SIMPLE, [{ from: 0, to: 3399 }])).toBeNull();
    expect(caughtAt(SIMPLE, [{ from: 0, to: 3400 }])).toBeNull();
    // A tap in the middle of the red is caught there and then; one in the grace is let off.
    expect(caughtAt(SIMPLE, [{ from: 3700, to: 3800 }])).toBe(3700);
    expect(caughtAt(SIMPLE, [{ from: 3100, to: 3300 }])).toBeNull();
    expect(caughtAt(SIMPLE, [{ from: 4000, to: 9000 }])).toBeNull();
    expect(
      caughtAt(SIMPLE, [
        { from: 0, to: 3000 },
        { from: 3600, to: 3650 },
      ])
    ).toBe(3600);
  });

  it('works out how far a run got, and stops counting when caught', () => {
    const run = runOutcome(SIMPLE, [{ from: 0, to: 3000 }], END);
    expect(run).toEqual({ metres: 29, caughtMs: null, finishMs: null });
    expect(redlightScore(run)).toBe(29);

    const greedy = runOutcome(SIMPLE, [{ from: 0, to: Infinity }], END);
    expect(greedy.caughtMs).toBe(3400);
    expect(greedy.metres).toBeCloseTo(33);
    expect(redlightScore(greedy)).toBe(0);

    // Only time held during the round counts, and only up to now.
    expect(runOutcome(SIMPLE, [{ from: -800, to: 1200 }], END).metres).toBeCloseTo(11);
    expect(runOutcome(SIMPLE, [{ from: 0, to: Infinity }], 1200).metres).toBeCloseTo(11);
    expect(runOutcome(SIMPLE, [], END)).toEqual({ metres: 0, caughtMs: null, finishMs: null });
  });

  it('crosses the finish line early with full marks', () => {
    const fast = { ...SIMPLE, speed: 20 };
    const run = runOutcome(
      fast,
      [
        { from: 0, to: 3000 },
        { from: 4000, to: Infinity },
      ],
      END
    );
    expect(run.metres).toBe(GOAL_M);
    expect(run.caughtMs).toBeNull();
    // 58m by the red, then 42m more takes 2.2s including the 0.1s lost speeding up.
    expect(run.finishMs).toBeCloseTo(6200);
    expect(redlightScore(run)).toBe(GOAL_M);
    // Crossing the line before the grace runs out beats being caught after it.
    const finishFirst = runOutcome(fast, [{ from: 0, to: Infinity }], END);
    expect(finishFirst.caughtMs).toBe(3400);
  });

  it('lets a perfect run reach about 92m, and the grace take a daring one further', () => {
    for (const level of LEVELS) {
      for (const plan of plansAt(level)) {
        const perfect = runOutcome(plan, perfectHolds(plan), END);
        expect(perfect.caughtMs).toBeNull();
        expect(redlightScore(perfect)).toBeGreaterThanOrEqual(85);
        expect(redlightScore(perfect)).toBeLessThanOrEqual(GOAL_M);
        const daring = perfectHolds(plan).map(hold => ({
          from: hold.from,
          to: hold.to < END ? hold.to + plan.graceMs - 1 : hold.to,
        }));
        const dared = runOutcome(plan, daring, END);
        expect(dared.caughtMs).toBeNull();
        expect(dared.metres).toBeGreaterThan(perfect.metres - 1e-9);
      }
    }
    expect(
      average(plansAt(0).map(plan => runOutcome(plan, perfectHolds(plan), END).metres))
    ).toBeCloseTo(PERFECT_M, 0);
  });

  it('gives a careful player time to clear the bar early on, and makes it tough later', () => {
    const careful = (level: number) =>
      plansAt(level).map(plan => runOutcome(plan, carefulHolds(plan, 300), END));
    for (const level of LEVELS) {
      // Reacting in 0.3s to every turn of the head is always quick enough not to be caught.
      for (const run of careful(level)) expect(run.caughtMs).toBeNull();
    }
    const passRate = (level: number) =>
      average(
        careful(level).map(run => (redlightScore(run) >= threshold('redlight', level) ? 1 : 0))
      );
    expect(passRate(0)).toBeGreaterThan(0.95);
    expect(passRate(3)).toBeGreaterThan(0.9);
    expect(passRate(HARD_FROM_LEVEL + 5)).toBeLessThan(passRate(0));
    // Holding on through everything is caught at the first red.
    for (const plan of plansAt(2)) {
      const run = runOutcome(plan, [{ from: 0, to: Infinity }], END);
      const red = plan.phases.find(phase => phase.kind === 'red')!;
      expect(run.caughtMs).toBe(red.atMs + plan.graceMs);
      expect(redlightScore(run)).toBe(0);
    }
  });

  it('shows metres, or Caught! for 0', () => {
    expect(formatScore('redlight', 0)).toBe('Caught!');
    expect(formatScore('redlight', 57)).toBe('57m');
  });
});
