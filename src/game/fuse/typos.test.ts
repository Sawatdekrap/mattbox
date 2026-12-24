import { describe, expect, it } from 'vitest';
import { fixTypo, neighbours } from './typos';

describe('typos', () => {
  it('knows the keys round each key', () => {
    expect([...neighbours('a')].toSorted().join('')).toBe('qswz');
    expect([...neighbours('g')].toSorted().join('')).toBe('bfhtvy');
    expect([...neighbours('p')].toSorted().join('')).toBe('lo');
  });

  it('fixes one slip onto a neighbouring key', () => {
    const words = new Set(['sing', 'cat']);
    expect(fixTypo('sinf', w => words.has(w))).toBe('sing');
    expect(fixTypo('cst', w => words.has(w))).toBe('cat');
  });

  it('leaves words alone when the fix is a far key, two slips, or a guess between words', () => {
    const words = new Set(['sing', 'cat', 'zat']);
    expect(fixTypo('sinp', w => words.has(w))).toBeNull();
    expect(fixTypo('sunf', w => words.has(w))).toBeNull();
    expect(fixTypo('xat', w => words.has(w))).toBeNull();
  });
});
