import { describe, expect, it, vi } from 'vitest';
import { READ_MS, TUTORIAL_IDS, tutorialSteps } from '../../../src/game/gauntlet/tutorials';
import { clockAt, spotOpen, stepAt } from './script';
import { SCRIPTS } from './index';

// Needs a browser as it loads. Scripts can be checked without anything it draws.
vi.mock('../common', () => ({}));

describe('tutorial timing', () => {
  it('runs the game clock along the keyframes, and holds it still where they are level', () => {
    const keys = [
      [0, 100],
      [500, 100],
      [1000, 1100],
    ] as const;
    expect(clockAt(keys, 0)).toBe(100);
    expect(clockAt(keys, 400)).toBe(100);
    expect(clockAt(keys, 750)).toBe(600);
    expect(clockAt(keys, 5000)).toBe(1100);
  });

  it('finds the step that is on, and stays on the last one at the end', () => {
    const steps = [{ ms: 1000 }, { ms: 500 }];
    expect(stepAt(steps, -50)).toEqual({ index: 0, ms: -READ_MS });
    expect(stepAt(steps, READ_MS + 400)).toEqual({ index: 0, ms: 400 });
    expect(stepAt(steps, READ_MS + 1200)).toEqual({ index: 1, ms: 200 - READ_MS });
    expect(stepAt(steps, 9000)).toEqual({ index: 1, ms: 500 });
  });

  it('holds everything still while the words are read', () => {
    const keys = [
      [0, 100],
      [500, 600],
    ] as const;
    expect(clockAt(keys, -READ_MS)).toBe(100);
    expect(spotOpen({ on: () => null, from: 0, tone: 'do' }, -1)).toBe(0);
  });

  it('opens and closes spotlights', () => {
    const spot = { on: () => null, from: 100, until: 1000, tone: 'do' } as const;
    expect(spotOpen(spot, 0)).toBe(0);
    expect(spotOpen(spot, 600)).toBe(1);
    expect(spotOpen(spot, 2000)).toBe(0);
  });
});

/** The rules every tutorial keeps: see README.md beside this. New ones are checked on their own. */
describe.each(TUTORIAL_IDS.map(game => ({ game })))("$game's tutorial", ({ game }) => {
  const steps = tutorialSteps(game);
  const script = SCRIPTS[game]();

  it('is short, in a few steps, each with a few words', () => {
    expect(steps.reduce((total, step) => total + step.ms, 0)).toBeLessThanOrEqual(15_000);
    expect(steps.length).toBeLessThanOrEqual(4);
    for (const { title, text } of steps) {
      expect(title.length).toBeLessThanOrEqual(24);
      expect(text.length).toBeLessThanOrEqual(50);
      expect(`${title} ${text}`).not.toMatch(/!|surviv|the bar/i);
    }
  });

  it('acts out every step, inside its time, on a clock that never jumps', () => {
    expect(Object.keys(script.steps)).toEqual(steps.map(step => step.id));
    let clock: number | undefined;
    for (const { id, ms } of steps) {
      const { clock: keys, hand, spots } = script.steps[id];
      expect(keys[0][0]).toBe(0);
      expect(keys.at(-1)![0]).toBe(ms);
      if (clock !== undefined) expect(keys[0][1]).toBe(clock);
      for (const times of [keys.map(key => key[0]), keys.map(key => key[1])]) {
        expect(times).toEqual([...times].sort((a, b) => a - b));
      }
      clock = keys.at(-1)![1];
      expect(spots.length).toBeGreaterThan(0);
      for (const touch of hand) {
        expect(touch.from).toBeLessThan(touch.down);
        expect(touch.down).toBeLessThan(touch.up);
        expect(touch.up).toBeLessThanOrEqual(ms);
      }
    }
  });

  it('never has one hand in two places', () => {
    for (const { hand } of Object.values(script.steps)) {
      for (const side of ['left', 'right']) {
        const mine = hand.filter(touch => touch.side === side);
        for (const [index, touch] of mine.slice(1).entries()) {
          expect(touch.down).toBeGreaterThan(mine[index].up);
        }
      }
    }
  });
});
