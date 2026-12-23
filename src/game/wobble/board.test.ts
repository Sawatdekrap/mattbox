import { describe, expect, it } from 'vitest';
import {
  generateBoard,
  isValidPath,
  MAX_SIZE,
  MIN_SIZE,
  neighbors,
  rollTiles,
  solve,
  wordFromPath,
} from './board';
import { Dictionary } from './dictionary';
import { points } from './shared';
import { loadWobbleDictionary } from './dictionaryFile';

describe('board', () => {
  const dictionary = loadWobbleDictionary();

  it('accepts only adjacent, unique paths on the board', () => {
    expect(isValidPath([0, 1, 5], 4)).toBe(true);
    expect(isValidPath([5, 0], 4)).toBe(true);
    expect(isValidPath([0, 2], 4)).toBe(false);
    expect(isValidPath([0, 1, 0], 4)).toBe(false);
    expect(isValidPath([3, 4], 4)).toBe(false); // end of row 0 to start of row 1
    expect(isValidPath([0, 16], 4)).toBe(false);
    expect(isValidPath([], 4)).toBe(false);
    expect(isValidPath(['0'], 4)).toBe(false);
    expect(isValidPath('0,1', 4)).toBe(false);
  });

  it('spells the Qu tile as two letters', () => {
    expect(wordFromPath(['QU', 'I', 'T', 'E'], [0, 1, 2, 3])).toBe('quite');
  });

  it('lists each die’s neighbours, diagonals included', () => {
    expect(neighbors(3)[0]).toEqual([1, 3, 4]);
    expect(neighbors(3)[4]).toHaveLength(8);
    expect(neighbors(3)).toBe(neighbors(3));
  });

  it('solves boards with real words and valid paths', () => {
    const tiles = [...'CATSDOGEXXXXXXXX'];
    const found = solve(tiles, 4, dictionary, 3);
    for (const word of ['cat', 'cats', 'dog', 'cot']) expect(found.has(word)).toBe(true);
    for (const [word, path] of found) {
      expect(isValidPath(path, 4)).toBe(true);
      expect(wordFromPath(tiles, path)).toBe(word);
      expect(dictionary.has(word)).toBe(true);
    }
  });

  it('spells the Qu tile as two letters while solving', () => {
    const tiles = ['QU', 'I', 'T', 'E'];
    const found = solve(tiles, 2, Dictionary.fromWords(['quit', 'quite', 'quiet', 'tie', 'qi']), 3);
    expect(new Set(found.keys())).toEqual(new Set(['quiet', 'quit', 'quite', 'tie']));
    expect(found.get('quite')).toEqual([0, 1, 2, 3]);
  });

  it('rolls the classic dice for small boards and the big set for larger ones', () => {
    expect(rollTiles(4)).toHaveLength(16);
    expect(rollTiles(7)).toHaveLength(49);
    expect(rollTiles(4, () => 0.99)).toContain('QU');
  });

  it('generates a board with words at every size, clamping out-of-range sizes', () => {
    for (let size = MIN_SIZE; size <= MAX_SIZE; size += 1) {
      const board = generateBoard(size, dictionary, 3);
      expect(board.tiles).toHaveLength(size * size);
      expect(board.words.size).toBeGreaterThan(0);
    }
    expect(generateBoard(99, dictionary).size).toBe(MAX_SIZE);
    expect(generateBoard(1, dictionary).size).toBe(MIN_SIZE);
  });

  it('scores longer words more', () => {
    expect([2, 3, 4, 5, 6, 7, 8, 9, 10].map(length => points(length))).toEqual([
      1, 1, 1, 2, 3, 5, 11, 15, 19,
    ]);
  });
});
