/**
 * Quick Maths: primary-school sums, solved one after another on a keypad for the whole round. The
 * plan is the list of sums, the same on every phone for the same seed and level. Like the rest of
 * Gauntlet's rules, it must stay free of Node and DOM APIs.
 */
import { HARD_FROM_LEVEL, isHard, seededRandom } from './minigames';

/** More sums than anyone could solve in a round, so nobody runs out. */
export const MATHS_PROBLEMS = 80;
/** A wrong answer locks the keypad for this long, which is all it costs. */
export const MATHS_LOCK_MS = 400;
/** Every this many right answers in a row is a combo. */
export const MATHS_COMBO = 5;

export type MathsOp = '+' | '−' | '×';

export interface MathsProblem {
  a: number;
  b: number;
  op: MathsOp;
  /** Always a whole number, 0 or more. */
  answer: number;
}

export interface MathsPlan {
  problems: MathsProblem[];
}

const between = (random: () => number, lo: number, hi: number) =>
  lo + Math.floor(random() * (hi - lo + 1));

const pick = <T>(random: () => number, items: readonly T[]): T =>
  items[Math.floor(random() * items.length)];

const plus = (a: number, b: number): MathsProblem => ({ a, b, op: '+', answer: a + b });
const minus = (a: number, b: number): MathsProblem => ({ a, b, op: '−', answer: a - b });
const times = (a: number, b: number): MathsProblem => ({ a, b, op: '×', answer: a * b });

const EASY_TABLES = [2, 5, 10];
/** The tricky tables up to 10: no 2s, 5s or 10s. */
const MID_TABLES = [3, 4, 6, 7, 8, 9];

/** An addition or subtraction where every number, the answer too, is from 1 to `within`. */
function small(random: () => number, within: number): MathsProblem {
  if (random() < 0.5) {
    const a = between(random, 1, within - 1);
    return plus(a, between(random, 1, within - a));
  }
  const a = between(random, 2, within);
  return minus(a, between(random, 1, a - 1));
}

/** A times-table fact, either way round. */
function tableFact(
  random: () => number,
  tables: readonly number[],
  lo: number,
  hi: number
): MathsProblem {
  const table = pick(random, tables);
  const other = between(random, lo, hi);
  return random() < 0.5 ? times(table, other) : times(other, table);
}

/**
 * A two-digit number take away a single digit that always borrows: the single digit is bigger than
 * the first number's ones, as in 83 − 7.
 */
function borrowing(random: () => number): MathsProblem {
  const onesA = between(random, 0, 8);
  const onesB = between(random, onesA + 1, 9);
  return minus(between(random, 1, 9) * 10 + onesA, onesB);
}

/** A hard level's occasional tricky one: a takeaway that borrows, or a times table past 2, 5 and 10. */
function tricky(random: () => number): MathsProblem {
  return random() < 0.5 ? borrowing(random) : tableFact(random, MID_TABLES, 2, 10);
}

/**
 * How often a hard level throws in a tricky sum: one in ten at first, a little more each level, up
 * to three in ten. The rest stay as easy as level 4's, since the bar is what gets harder.
 */
export function trickyShare(level: number): number {
  return isHard(level) ? Math.min(0.3, 0.1 + 0.04 * (level - HARD_FROM_LEVEL)) : 0;
}

/**
 * How sums are made at this level. Level 0 is adding and taking away within 10. From level 1 they
 * go within 20, and from level 2 mix in the 2, 5 and 10 times tables, a little more each level.
 * Hard levels keep those and now and then throw in a tricky one (see trickyShare).
 */
function maker(level: number): (random: () => number) => MathsProblem {
  if (level <= 0) return random => small(random, 10);
  const timesShare = level >= 2 ? Math.min(0.35, 0.15 + 0.035 * level) : 0;
  const trickiness = trickyShare(level);
  return random => {
    if (random() < trickiness) return tricky(random);
    return random() < timesShare ? tableFact(random, EASY_TABLES, 1, 10) : small(random, 20);
  };
}

/** The same sum, counting 3 + 4 and 4 + 3 (or 2 × 5 and 5 × 2) as the same. */
export function sameProblem(x: MathsProblem, y: MathsProblem): boolean {
  if (x.op !== y.op) return false;
  if (x.a === y.a && x.b === y.b) return true;
  return x.op !== '−' && x.a === y.b && x.b === y.a;
}

/** The round's sums, in order. The same sum never comes up twice in a row. */
export function mathsPlan(seed: number, level: number): MathsPlan {
  const random = seededRandom(seed);
  const make = maker(level);
  const problems: MathsProblem[] = [];
  for (let index = 0; index < MATHS_PROBLEMS; index += 1) {
    const last = problems.at(-1);
    let problem = make(random);
    for (let attempt = 0; attempt < 50 && last && sameProblem(last, problem); attempt += 1) {
      problem = make(random);
    }
    problems.push(problem);
  }
  return { problems };
}

/** Whether what was typed on the keypad is the right answer. Nothing typed is never right. */
export function mathsCorrect(problem: MathsProblem, typed: string): boolean {
  return /^\d+$/.test(typed) && Number(typed) === problem.answer;
}
