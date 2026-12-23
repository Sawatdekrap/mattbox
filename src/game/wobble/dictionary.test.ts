import { describe, expect, it } from 'vitest';
import { Dictionary, EXTRA_WORDS } from './dictionary';
import { DICTIONARY_FILE, leaseWobbleDictionary, loadWobbleDictionary } from './dictionaryFile';
import { readFileSync } from 'node:fs';

describe('loadWobbleDictionary', () => {
  const dictionary = loadWobbleDictionary();

  it('is loose but sane', () => {
    for (const word of ['cats', 'running', 'emails', 'blog', 'qi', 'za', 'quizzes']) {
      expect(dictionary.has(word)).toBe(true);
    }
    for (const word of ['xqzt', 'teh', 'aaaaa']) expect(dictionary.has(word)).toBe(false);
  });

  it('includes the house words', () => {
    for (const word of EXTRA_WORDS) expect(dictionary.has(word)).toBe(true);
  });

  it('matches the word lists it was built from (if not, run `npm run build:dictionary`)', () => {
    const words = require('an-array-of-english-words') as string[];
    const rebuilt = Dictionary.fromWords([...words, ...EXTRA_WORDS]).toBytes();
    expect(Buffer.from(rebuilt).equals(readFileSync(DICTIONARY_FILE))).toBe(true);
  });
});

describe('leaseWobbleDictionary', () => {
  it('shares one copy while any game holds it, and drops it after the last release', () => {
    const first = leaseWobbleDictionary();
    const second = leaseWobbleDictionary();
    expect(second.dictionary).toBe(first.dictionary);

    first.release();
    first.release();
    const third = leaseWobbleDictionary();
    expect(third.dictionary).toBe(first.dictionary);

    second.release();
    third.release();
    const fresh = leaseWobbleDictionary();
    expect(fresh.dictionary).not.toBe(first.dictionary);
    expect(fresh.dictionary.has('cats')).toBe(true);
    fresh.release();
  });
});

describe('dictionary', () => {
  it('keeps lowercase words of two or more letters', () => {
    const dictionary = Dictionary.fromWords(['Dog', 'cat', 'a', "it's", 'cat', 'ox']);
    for (const word of ['cat', 'dog', 'ox']) expect(dictionary.has(word)).toBe(true);
    for (const word of ['a', 'its', "it's", 'Dog', 'ca', 'cats', 'do', 'o', '']) {
      expect(dictionary.has(word)).toBe(false);
    }
  });

  it('finds words that are prefixes of other words', () => {
    const dictionary = Dictionary.fromWords(['in', 'inn', 'inns', 'ins']);
    for (const word of ['in', 'inn', 'inns', 'ins']) expect(dictionary.has(word)).toBe(true);
    expect(dictionary.has('innss')).toBe(false);
  });

  it('stores identical branches once', () => {
    // A trie needs 20 edges. After the first letter these words share everything, so the DAWG
    // needs 10 (t/w, a, l, k, e/i, d, n, g), plus the root's index.
    const dictionary = Dictionary.fromWords(['walking', 'talking', 'walked', 'talked']);
    expect(dictionary.toBytes()).toHaveLength(11 * 4);
  });

  it('walks one letter or several at a time', () => {
    const dictionary = Dictionary.fromWords(['quit', 'quite']);
    const qu = dictionary.follow(dictionary.root, 'qu');
    expect(qu).toBeGreaterThan(0);
    expect(dictionary.endsWord(qu)).toBe(false);
    const quit = dictionary.follow(dictionary.childOf(qu), 'it');
    expect(dictionary.endsWord(quit)).toBe(true);
    const quite = dictionary.follow(dictionary.childOf(quit), 'e');
    expect(dictionary.endsWord(quite)).toBe(true);
    expect(dictionary.childOf(quite)).toBe(0);
    expect(dictionary.follow(dictionary.childOf(quite), 's')).toBe(-1);
    expect(dictionary.follow(dictionary.root, 'qz')).toBe(-1);
  });

  it('round-trips through bytes', () => {
    const words = ['apple', 'apply', 'banana', 'band', 'bandana'];
    const copy = Dictionary.fromBytes(Dictionary.fromWords(words).toBytes());
    for (const word of words) expect(copy.has(word)).toBe(true);
    expect(copy.has('ban')).toBe(false);
  });

  it('is empty without words', () => {
    const dictionary = Dictionary.fromWords([]);
    expect(dictionary.root).toBe(0);
    expect(dictionary.has('cat')).toBe(false);
  });

  it('rejects bytes that are not a dictionary', () => {
    expect(() => Dictionary.fromBytes(Buffer.alloc(0))).toThrow('Not a DAWG dictionary');
    expect(() => Dictionary.fromBytes(Buffer.alloc(6))).toThrow('Not a DAWG dictionary');
  });
});
