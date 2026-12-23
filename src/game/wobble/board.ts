import type { Dictionary } from './dictionary';

// Classic 16-dice set (4x4) and the 25-dice "big" set (5x5). A 'Q' face is the two-letter "Qu" tile.
const DICE_16 = [
  'AAEEGN',
  'ABBJOO',
  'ACHOPS',
  'AFFKPS',
  'AOOTTW',
  'CIMOTU',
  'DEILRX',
  'DELRVY',
  'DISTTY',
  'EEGHNW',
  'EEINSU',
  'EHRTVW',
  'EIOSST',
  'ELRTTY',
  'HIMNUQ',
  'HLNNRZ',
];
const DICE_25 = [
  'AAAFRS',
  'AAEEEE',
  'AAFIRS',
  'ADENNN',
  'AEEEEM',
  'AEEGMU',
  'AEGMNN',
  'AFIRSY',
  'BJKQXZ',
  'CCNSTW',
  'CEIILT',
  'CEILPT',
  'CEIPST',
  'DDLNOR',
  'DHHLOR',
  'DHHNOT',
  'DHLNOR',
  'EIIITT',
  'EMOTTT',
  'ENSSSU',
  'FIPRSY',
  'GORRVW',
  'HIPRRY',
  'NOOTUW',
  'OOOTTU',
];

export const MIN_SIZE = 3;
export const MAX_SIZE = 10;

export interface Board {
  size: number;
  /** One face per die, row by row. 'QU' is the two-letter Qu tile. */
  tiles: string[];
  /** Every dictionary word on the board, with one path that spells it. */
  words: Map<string, number[]>;
}

function shuffle<T>(items: T[], random: () => number): T[] {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [items[index], items[other]] = [items[other], items[index]];
  }
  return items;
}

/** Small boards use the classic dice; bigger boards pour in as many shuffled big sets as they need. */
export function rollTiles(size: number, random: () => number = Math.random): string[] {
  const count = size * size;
  let dice: string[] = [];
  if (count <= DICE_16.length) {
    dice = shuffle([...DICE_16], random);
  } else {
    while (dice.length < count) dice.push(...shuffle([...DICE_25], random));
    dice = shuffle(dice.slice(0, count), random);
  }
  return dice.slice(0, count).map(die => {
    const face = die[Math.floor(random() * die.length)];
    return face === 'Q' ? 'QU' : face;
  });
}

const neighborCache = new Map<number, number[][]>();

/** For each die on a size x size board, the dice next to it, diagonals included. */
export function neighbors(size: number): number[][] {
  const cached = neighborCache.get(size);
  if (cached) return cached;
  const onBoard = (n: number) => n >= 0 && n < size;
  const offsets = [-1, 0, 1].flatMap(dr => [-1, 0, 1].map(dc => [dr, dc] as const));
  const all = Array.from({ length: size * size }, (_, index) => {
    const row = Math.floor(index / size);
    const col = index % size;
    return offsets
      .filter(([dr, dc]) => (dr !== 0 || dc !== 0) && onBoard(row + dr) && onBoard(col + dc))
      .map(([dr, dc]) => (row + dr) * size + col + dc);
  });
  neighborCache.set(size, all);
  return all;
}

/**
 * Every dictionary word on the board, mapped to one path that spells it. The search walks the
 * dictionary alongside the board, so it stops as soon as no word starts with the letters so far.
 */
export function solve(
  tiles: readonly string[],
  size: number,
  dictionary: Dictionary,
  minLength = 3
): Map<string, number[]> {
  const found = new Map<string, number[]>();
  const next = neighbors(size);
  const lower = tiles.map(tile => tile.toLowerCase());
  const visited = new Uint8Array(tiles.length);
  const path: number[] = [];

  function search(index: number, node: number, prefix: string): void {
    const edge = dictionary.follow(node, lower[index]); // two letters for the Qu tile
    if (edge < 0) return;
    const word = prefix + lower[index];
    visited[index] = 1;
    path.push(index);
    if (dictionary.endsWord(edge) && word.length >= minLength && !found.has(word)) {
      found.set(word, [...path]);
    }
    const child = dictionary.childOf(edge);
    if (child) {
      for (const neighbor of next[index]) {
        if (!visited[neighbor]) search(neighbor, child, word);
      }
    }
    visited[index] = 0;
    path.pop();
  }

  for (let index = 0; index < tiles.length; index += 1) search(index, dictionary.root, '');
  return found;
}

/** Rolls a few candidate boards and keeps the richest, so small boards rarely come up dud. */
export function generateBoard(
  requestedSize: number,
  dictionary: Dictionary,
  minLength = 3,
  random: () => number = Math.random
): Board {
  const size = Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.trunc(requestedSize)));
  const tries = size <= 6 ? 15 : 6;
  let best: Board | undefined;
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const tiles = rollTiles(size, random);
    const words = solve(tiles, size, dictionary, minLength);
    if (!best || words.size > best.words.size) best = { size, tiles, words };
  }
  return best!;
}

/** True for a path of distinct, neighbouring dice that are all on the board. */
export function isValidPath(path: unknown, size: number): path is number[] {
  if (!Array.isArray(path) || path.length === 0 || path.length > size * size) return false;
  const seen = new Set<number>();
  for (const [step, die] of path.entries()) {
    if (!Number.isInteger(die) || die < 0 || die >= size * size || seen.has(die)) return false;
    seen.add(die);
    if (step > 0) {
      const previous = path[step - 1] as number;
      const dr = Math.abs(Math.floor(die / size) - Math.floor(previous / size));
      const dc = Math.abs((die % size) - (previous % size));
      if (dr > 1 || dc > 1) return false;
    }
  }
  return true;
}

export function wordFromPath(tiles: readonly string[], path: readonly number[]): string {
  return path
    .map(index => tiles[index])
    .join('')
    .toLowerCase();
}

/** Classic scoring, stretched so huge-board monsters stay worth chasing. */
export function points(length: number): number {
  if (length <= 4) return 1;
  if (length === 5) return 2;
  if (length === 6) return 3;
  if (length === 7) return 5;
  return 11 + (length - 8) * 4;
}
