import { describe, expect, it } from 'vitest';
import { MATHS_PROBLEMS, mathsCorrect, mathsPlan, sameProblem, trickyShare } from './maths';
import type { MathsProblem } from './maths';
import { formatScore, formatThreshold, HARD_FROM_LEVEL, MINIGAMES, threshold } from './minigames';

const LEVELS = [0, 1, 2, 3, 4, HARD_FROM_LEVEL, HARD_FROM_LEVEL + 1, HARD_FROM_LEVEL + 2, 15];

function worksOut(problem: MathsProblem): number {
  if (problem.op === '+') return problem.a + problem.b;
  if (problem.op === '−') return problem.a - problem.b;
  return problem.a * problem.b;
}

const borrows = ({ a, b }: MathsProblem) => a % 10 < b % 10;
const sums = (level: number, seeds = 40) =>
  Array.from({ length: seeds }, (_, seed) => mathsPlan(seed, level).problems).flat();

describe('quick maths', () => {
  it('builds the same sums from the same seed, and different ones from another', () => {
    expect(mathsPlan(42, 3)).toEqual(mathsPlan(42, 3));
    expect(mathsPlan(42, 3)).not.toEqual(mathsPlan(43, 3));
    expect(mathsPlan(42, 0).problems).toHaveLength(MATHS_PROBLEMS);
  });

  // Sweeps every level, so slow CI agents need more than the default 5 s.
  it('only sets whole, right answers of 0 or more, never the same sum twice in a row', () => {
    for (const level of LEVELS) {
      for (let seed = 0; seed < 60; seed += 1) {
        const { problems } = mathsPlan(seed, level);
        for (const problem of problems) {
          expect(['+', '−', '×']).toContain(problem.op);
          expect(Number.isInteger(problem.a) && Number.isInteger(problem.b)).toBe(true);
          expect(problem.answer).toBe(worksOut(problem));
          expect(problem.answer).toBeGreaterThanOrEqual(0);
        }
        for (const [index, problem] of problems.slice(1).entries()) {
          expect(sameProblem(problems[index], problem)).toBe(false);
        }
      }
    }
  }, 20_000);

  it('adds and takes away within 10 at level 0', () => {
    const all = sums(0);
    expect(all.some(problem => problem.op === '+')).toBe(true);
    expect(all.some(problem => problem.op === '−')).toBe(true);
    for (const problem of all) {
      expect(problem.op).not.toBe('×');
      expect(Math.max(problem.a, problem.b, problem.answer)).toBeLessThanOrEqual(10);
    }
  });

  it('goes within 20 from level 1, then mixes in the 2, 5 and 10 times tables', () => {
    const one = sums(1);
    expect(one.every(problem => problem.op !== '×')).toBe(true);
    expect(one.some(problem => problem.answer > 10 || problem.a > 10)).toBe(true);
    for (const problem of one)
      expect(Math.max(problem.a, problem.b, problem.answer)).toBeLessThanOrEqual(20);

    const share = (level: number) => {
      const all = sums(level);
      return all.filter(problem => problem.op === '×').length / all.length;
    };
    expect(share(2)).toBeGreaterThan(0.15);
    expect(share(4)).toBeGreaterThan(share(2));
    for (const level of [2, 3, 4]) {
      for (const problem of sums(level).filter(item => item.op === '×')) {
        expect([2, 5, 10].includes(problem.a) || [2, 5, 10].includes(problem.b)).toBe(true);
        expect(Math.min(problem.a, problem.b)).toBeLessThanOrEqual(10);
      }
    }
  });

  it('keeps sums easy when hard, with the odd tricky one, more often as it goes', () => {
    const isTricky = (problem: MathsProblem) =>
      problem.op === '×'
        ? ![2, 5, 10].includes(problem.a) && ![2, 5, 10].includes(problem.b)
        : problem.a > 20;
    const share = (level: number) => {
      const all = sums(level);
      return all.filter(problem => isTricky(problem)).length / all.length;
    };
    expect(share(HARD_FROM_LEVEL - 1)).toBe(0);
    expect(share(HARD_FROM_LEVEL)).toBeGreaterThan(0.05);
    expect(share(HARD_FROM_LEVEL)).toBeLessThan(0.15);
    expect(share(HARD_FROM_LEVEL + 4)).toBeGreaterThan(share(HARD_FROM_LEVEL));
    expect(share(30)).toBeLessThan(0.35);
    expect(trickyShare(HARD_FROM_LEVEL - 1)).toBe(0);
    expect(trickyShare(30)).toBeCloseTo(0.3, 9);
    for (const level of [HARD_FROM_LEVEL, HARD_FROM_LEVEL + 4, 30]) {
      const all = sums(level);
      for (const problem of all.filter(item => !isTricky(item) && item.op !== '×')) {
        expect(Math.max(problem.a, problem.b, problem.answer)).toBeLessThanOrEqual(20);
      }
      // Tricky ones are a takeaway that borrows, or a table from 3 to 9, never past 10.
      const tricky = all.filter(item => isTricky(item));
      expect(tricky.some(problem => problem.op === '+')).toBe(false);
      for (const problem of tricky.filter(item => item.op === '−')) {
        expect(borrows(problem)).toBe(true);
        expect(problem.b).toBeLessThan(10);
      }
      for (const problem of tricky.filter(item => item.op === '×')) {
        expect(Math.max(problem.a, problem.b)).toBeLessThanOrEqual(10);
      }
    }
  });

  it('counts 3 + 4 and 4 + 3 as the same sum, but not 7 − 3 and 3 − 7', () => {
    const sum = (a: number, op: MathsProblem['op'], b: number): MathsProblem => ({
      a,
      b,
      op,
      answer: 0,
    });
    expect(sameProblem(sum(3, '+', 4), sum(4, '+', 3))).toBe(true);
    expect(sameProblem(sum(2, '×', 5), sum(5, '×', 2))).toBe(true);
    expect(sameProblem(sum(7, '−', 3), sum(3, '−', 7))).toBe(false);
    expect(sameProblem(sum(3, '+', 4), sum(3, '×', 4))).toBe(false);
  });

  it('marks typed answers, and scores the number right', () => {
    const problem: MathsProblem = { a: 7, b: 5, op: '+', answer: 12 };
    expect(mathsCorrect(problem, '12')).toBe(true);
    expect(mathsCorrect(problem, '13')).toBe(false);
    expect(mathsCorrect(problem, '')).toBe(false);
    expect(mathsCorrect({ a: 4, b: 4, op: '−', answer: 0 }, '0')).toBe(true);
    expect(MINIGAMES.maths.better).toBe('higher');
    expect(formatScore('maths', 7)).toBe('7 correct');
    expect(formatThreshold('maths', threshold('maths', 0))).toBe('2+ correct');
  });
});
