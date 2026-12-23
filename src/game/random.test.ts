import { describe, expect, it } from 'vitest';
import { randomHex, randomInt, randomToken, sameSecret } from './random';

describe('random', () => {
  it('makes hex ids of the asked length', () => {
    expect(randomHex(8)).toMatch(/^[\da-f]{16}$/);
    expect(randomHex(8)).not.toBe(randomHex(8));
  });

  it('makes url-safe tokens', () => {
    expect(randomToken(18)).toMatch(/^[\w-]{24}$/);
  });

  it('keeps integers in range, and covers it', () => {
    const seen = new Set<number>();
    for (let index = 0; index < 500; index += 1) {
      const value = randomInt(5);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(5);
      seen.add(value);
    }
    expect(seen.size).toBe(5);
    expect(randomInt(2 ** 31)).toBeLessThan(2 ** 31);
    expect(() => randomInt(0)).toThrow(RangeError);
  });

  it('compares secrets', () => {
    expect(sameSecret('abc', 'abc')).toBe(true);
    expect(sameSecret('abd', 'abc')).toBe(false);
    expect(sameSecret('', 'abc')).toBe(false);
  });
});
