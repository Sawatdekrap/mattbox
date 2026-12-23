/**
 * Red Light: red light, green light. A giant watcher head stands at the far end of a field. While
 * its back is turned the light is green and players hold to run. It turns round for red, and anyone
 * still moving a moment after that is caught. Like minigames.ts, this must stay free of Node and DOM
 * APIs: the server and the big screen may import it too.
 */
import { durationMs, HARD_FROM_LEVEL, isHard, seededRandom } from './minigames';

/**
 * What the watcher is doing: back turned (green), turning round (warn, still safe to move), facing
 * the field (red), or starting to turn and thinking better of it (fake, hard only, also safe).
 */
export type LightKind = 'green' | 'warn' | 'red' | 'fake';

export interface LightPhase {
  kind: LightKind;
  /** When it starts, from the start of the round. */
  atMs: number;
  ms: number;
}

export interface RedlightPlan {
  /** Back to back from 0 to the end of the round. The first is always a long green. */
  phases: LightPhase[];
  /** How long after red starts that moving still gets away with it, to allow for reactions. */
  graceMs: number;
  /** Top running speed, in metres a second. */
  speed: number;
  /** How long a runner takes to get up to speed from standing still. */
  rampMs: number;
}

/** From when the first finger went down to when the last one came up, from the start of the round. */
export interface Hold {
  from: number;
  /** Infinity while still held. */
  to: number;
}

export interface RunOutcome {
  /** How far the runner got, up to GOAL_M. */
  metres: number;
  /** When they were caught moving on red, or null. */
  caughtMs: number | null;
  /** When they crossed the finish line, or null. */
  finishMs: number | null;
}

/** The finish line. Reaching it ends the round early with full marks. */
export const GOAL_M = 100;
/**
 * How far a perfect run gets, letting go the instant the light turns red. Riding the grace after
 * each red is what gets a daring player over the line.
 */
export const PERFECT_M = 92;
const RAMP_MS = 280;
/** Speeds stay in this range whatever the timeline, so running always feels about the same. */
const SLOWEST = 9;
const FASTEST = 20;
/** How far the head turns in a fake-out before it turns back, from 0 (away) to 1 (facing). */
export const FAKE_TURN = 0.6;
const MOST_FAKES = 2;
/** After red, the head turns its back again this quickly as green starts. */
const TURN_BACK_MS = 260;

const between = (random: () => number, lo: number, hi: number) =>
  Math.round(lo + random() * (hi - lo));

/** The grace after red: 0.4s at level 0, down to 0.2s once hard. */
export function graceFor(level: number): number {
  return Math.max(200, 400 - 40 * level);
}

/**
 * How long the head takes to turn round before red counts: a second at level 0, shorter every
 * level. Once hard, a third of the time it whips round with barely any warning.
 */
function warnFor(random: () => number, level: number): number {
  if (isHard(level)) return random() < 0.35 ? between(random, 130, 180) : between(random, 260, 420);
  const base = Math.max(320, 1000 - 160 * level);
  return between(random, base * 0.9, base * 1.1);
}

/** Greens shrink as the level rises. Once hard, some are very short, so the rhythm can't be counted. */
function greenFor(random: () => number, level: number, first: boolean): number {
  if (first) return between(random, 1500, 2200);
  if (isHard(level)) return random() < 0.4 ? between(random, 400, 800) : between(random, 900, 1900);
  return between(random, 1500 - 100 * level, 2800 - 200 * level);
}

/** Reds are long and steady at first, and quick swaps once hard. */
function redFor(random: () => number, level: number): number {
  if (isHard(level)) return between(random, 500, 1300);
  return between(random, 1200 - 60 * level, 1800 - 60 * level);
}

/** How likely a green is to be broken up by another fake-out. Only when hard. */
function fakeChance(level: number): number {
  return isHard(level) ? Math.min(0.6, 0.35 + 0.05 * (level - HARD_FROM_LEVEL)) : 0;
}

/**
 * A round of red light, green light: a long green to get going, then turns and reds, with greens and
 * warnings getting shorter as the level rises. From HARD_FROM_LEVEL the head fakes players out,
 * greens and reds come in all lengths and some turns come with barely any warning. The speed is set
 * so a perfect run reaches PERFECT_M.
 */
export function redlightPlan(seed: number, level: number): RedlightPlan {
  const random = seededRandom(seed);
  const total = durationMs('redlight', level, seed);
  const phases: LightPhase[] = [];
  let at = 0;
  const add = (kind: LightKind, ms: number) => {
    const length = Math.min(ms, total - at);
    if (length <= 0) return;
    phases.push({ kind, atMs: at, ms: length });
    at += length;
  };
  while (at < total) {
    add('green', greenFor(random, level, phases.length === 0));
    // At most two fake-outs in a row, so a red always comes.
    for (
      let fakes = 0;
      fakes < MOST_FAKES && at < total && random() < fakeChance(level);
      fakes += 1
    ) {
      add('fake', between(random, 350, 650));
      add('green', between(random, 300, 900));
    }
    add('warn', warnFor(random, level));
    add('red', redFor(random, level));
  }
  const plan: RedlightPlan = { phases, graceMs: graceFor(level), speed: 1, rampMs: RAMP_MS };
  const perfect = perfectHolds(plan).reduce(
    (sum, hold) => sum + holdMetres(plan, hold.to - hold.from),
    0
  );
  const speed = Math.min(FASTEST, Math.max(SLOWEST, PERFECT_M / perfect));
  return { ...plan, speed: Math.round(speed * 100) / 100 };
}

/** The holds of a perfect run: every stretch the head isn't facing, let go right as red starts. */
export function perfectHolds(plan: RedlightPlan): Hold[] {
  const holds: Hold[] = [];
  for (const phase of plan.phases) {
    if (phase.kind === 'red') continue;
    const last = holds.at(-1);
    if (last && last.to === phase.atMs) last.to = phase.atMs + phase.ms;
    else holds.push({ from: phase.atMs, to: phase.atMs + phase.ms });
  }
  return holds;
}

/** The phase under way at `ms`, and how far through it is, from 0 to 1. */
export function lightAt(
  plan: RedlightPlan,
  ms: number
): { phase: LightPhase; index: number; progress: number } {
  let index = 0;
  while (index + 1 < plan.phases.length && plan.phases[index + 1].atMs <= ms) index += 1;
  const phase = plan.phases[index];
  const progress = Math.min(1, Math.max(0, (ms - phase.atMs) / phase.ms));
  return { phase, index, progress };
}

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/**
 * How far round the head has turned at `ms`: 0 with its back to the field, 1 facing it. It turns
 * round through a warning, part way and back in a fake-out, and snaps away again as green starts.
 */
export function headTurnAt(plan: RedlightPlan, ms: number): number {
  const { phase, index, progress } = lightAt(plan, ms);
  switch (phase.kind) {
    case 'warn': {
      return easeInOut(progress);
    }
    case 'red': {
      return 1;
    }
    case 'fake': {
      return FAKE_TURN * Math.sin(Math.PI * Math.min(1, progress * 1.15));
    }
    case 'green': {
      const after = plan.phases[index - 1];
      if (after?.kind !== 'red') return 0;
      return 1 - easeInOut(Math.min(1, (ms - phase.atMs) / TURN_BACK_MS));
    }
  }
}

/** How far a runner gets in one hold of `ms`: speeding up over rampMs, then flat out. */
export function holdMetres(plan: RedlightPlan, ms: number): number {
  if (ms <= 0) return 0;
  const seconds = ms / 1000;
  const ramp = plan.rampMs / 1000;
  if (seconds < ramp) return (plan.speed * seconds * seconds) / (2 * ramp);
  return plan.speed * (seconds - ramp / 2);
}

/** How long a hold takes to cover `metres`: holdMetres the other way round. */
function msFor(plan: RedlightPlan, metres: number): number {
  const ramp = plan.rampMs / 1000;
  const rampMetres = (plan.speed * ramp) / 2;
  const seconds =
    metres < rampMetres
      ? Math.sqrt((2 * ramp * metres) / plan.speed)
      : metres / plan.speed + ramp / 2;
  return seconds * 1000;
}

/** How fast a runner is going `heldMs` into a hold, in metres a second. */
export function paceAt(plan: RedlightPlan, heldMs: number): number {
  return plan.speed * Math.min(1, Math.max(0, heldMs / plan.rampMs));
}

/**
 * When a runner holding as in `holds` is first caught: holding on at any moment of a red after its
 * grace. Null when never. A hold let go exactly as the grace runs out gets away with it.
 */
export function caughtAt(plan: RedlightPlan, holds: readonly Hold[]): number | null {
  let caught: number | null = null;
  for (const phase of plan.phases) {
    if (phase.kind !== 'red') continue;
    const deadline = phase.atMs + plan.graceMs;
    const end = phase.atMs + phase.ms;
    for (const hold of holds) {
      const from = Math.max(hold.from, deadline);
      if (from < Math.min(hold.to, end) && (caught === null || from < caught)) caught = from;
    }
  }
  return caught;
}

/**
 * How a run went up to `untilMs`: how far it got, and when it was caught or crossed the line, which
 * ever came first. Time before the round starts doesn't count, so a finger already down at the start
 * runs from then.
 */
export function runOutcome(
  plan: RedlightPlan,
  holds: readonly Hold[],
  untilMs: number
): RunOutcome {
  const sorted = holds
    .map(hold => ({ from: Math.max(0, hold.from), to: Math.min(hold.to, untilMs) }))
    .filter(hold => hold.to > hold.from)
    .sort((a, b) => a.from - b.from);
  const caught = caughtAt(plan, sorted);
  const stop = caught ?? untilMs;
  let metres = 0;
  for (const hold of sorted) {
    const to = Math.min(hold.to, stop);
    if (to <= hold.from) continue;
    const gained = holdMetres(plan, to - hold.from);
    if (metres + gained >= GOAL_M) {
      const finishMs = hold.from + msFor(plan, GOAL_M - metres);
      return { metres: GOAL_M, caughtMs: null, finishMs: Math.min(finishMs, to) };
    }
    metres += gained;
  }
  return { metres, caughtMs: caught, finishMs: null };
}

/** Red Light's score: whole metres reached, or 0 when caught. */
export function redlightScore(outcome: RunOutcome): number {
  if (outcome.caughtMs !== null) return 0;
  return Math.min(GOAL_M, Math.floor(outcome.metres + 1e-9));
}
