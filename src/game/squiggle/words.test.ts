import { describe, expect, it } from 'vitest';
import { Deck } from './deck';
import { isRight } from './guess';
import { MAX_GUESS } from './shared';
import { WORDS } from './words';

describe('WORDS', () => {
  it('has at least 500 words a level', () => {
    for (const level of WORDS) expect(level.length).toBeGreaterThanOrEqual(500);
  });

  it('has no word twice, whatever its level', () => {
    const key = (word: string) =>
      word
        .normalize('NFD')
        .toLowerCase()
        .replace(/^the /, '')
        .replaceAll(/[^a-z0-9]/g, '');
    const from = new Map<string, string>();
    for (const entry of WORDS.flat()) {
      for (const word of entry.split('|')) {
        expect(from.get(key(word)), `${word} is in the list twice`).toBeUndefined();
        from.set(key(word), entry);
      }
    }
  });

  it('can be typed as a guess', () => {
    for (const entry of WORDS.flat()) {
      for (const word of entry.split('|')) {
        expect(word).toMatch(/^[\p{L}\p{N}][\p{L}\p{N} '-]*$/u);
        expect(word.length).toBeLessThanOrEqual(MAX_GUESS);
        expect(isRight(word, entry)).toBe(true);
      }
    }
  });
});

describe('Deck', () => {
  it('deals every word before repeating one, then the oldest first', () => {
    const deck = new Deck([['a', 'b', 'c', 'd', 'e']]);
    const first = deck.deal(0, 3);
    const second = deck.deal(0, 3);
    expect(new Set([...first, ...second.slice(0, 2)]).size).toBe(5);
    expect(second[2]).toBe(first[0]);
  });

  it('skips words from earlier games', () => {
    const deck = new Deck([['a', 'b', 'c', 'd']]);
    deck.remember(0, ['b', 'nope']);
    expect(deck.deal(0, 3).sort()).toEqual(['a', 'c', 'd']);
    expect(deck.deal(0, 1)).toEqual(['b']);
  });
});
