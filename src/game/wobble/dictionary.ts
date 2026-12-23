import log from '../../logger';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Words accepted on top of the main word list. Lowercase, letters only. After changing them, run
 * `npm run build:dictionary`.
 */
export const EXTRA_WORDS = [
  'selfie',
  'selfies',
  'emoji',
  'emojis',
  'wifi',
  'zen',
  'zens',
  'retweet',
  'retweets',
  'retweeted',
  'unfollow',
  'unfollows',
  'unfollowed',
  'gifs',
  'bestie',
  'besties',
  'vibing',
  'yeet',
  'snacky',
  'hangry',
  'photobomb',
  'photobombs',
  'photobombed',
  'cringey',
  'adulting',
  'kombucha',
  'matcha',
  'aww',
  'woah',
  'podcaster',
  'podcasters',
];

const WORD = /^[a-z]{2,}$/;
const A = 97; // 'a'

// One Uint32 per edge. Bits 0-4: the letter (a = 0). Bit 5: a word ends on this edge. Bit 6: the
// last edge of its node. Bits 7-31: the first edge of the node it leads to, or 0 for none.
const LETTER = 0x1f;
const WORD_END = 1 << 5;
const LAST = 1 << 6;
const CHILD_SHIFT = 7;
const MAX_EDGES = 2 ** (32 - CHILD_SHIFT);

/** The packed word list, next to this module in src/ and out/. `npm run build:dictionary` writes it. */
export const DICTIONARY_FILE = path.join(__dirname, 'words.dawg');

/**
 * A word list stored as a DAWG: a trie whose identical branches are stored once, so shared
 * endings like "-ings" and "-ed" cost nothing per word. The Wobble list's 275,000 words fit in
 * about 190,000 edges (750 KB), where a Set of strings takes about 30 MB.
 *
 * A node is a run of edges, one per next letter, sorted by letter. edges[0] holds the root node's
 * first edge, so no other node starts at 0 and 0 can mean "no node".
 */
export class Dictionary {
  private constructor(private readonly edges: Uint32Array) {}

  /** Keeps lowercase words of two or more letters, ignoring the rest. */
  static fromWords(words: Iterable<string>): Dictionary {
    const unique = new Set<string>();
    for (const word of words) {
      const lower = word.toLowerCase();
      if (WORD.test(lower)) unique.add(lower);
    }
    const sorted = [...unique].sort((a, b) => Number(a > b) - Number(a < b));
    const edges = [0];
    const nodes = new Map<string, number>();

    // The node after the first `depth` letters of sorted[lo, hi), which all share those letters
    // and are all longer. Its children are built first, so two nodes are identical exactly when
    // their edges are, and an identical node is reused rather than stored again.
    const build = (lo: number, hi: number, depth: number): number => {
      const own: number[] = [];
      for (let index = lo; index < hi; ) {
        const letter = sorted[index].codePointAt(depth)!;
        let end = index + 1;
        while (end < hi && sorted[end].codePointAt(depth) === letter) end += 1;
        // The word that ends here, if any, sorts first among the words through this letter.
        const endsWord = sorted[index].length === depth + 1;
        const child = build(endsWord ? index + 1 : index, end, depth + 1);
        own.push(child * 2 ** CHILD_SHIFT + (endsWord ? WORD_END : 0) + letter - A);
        index = end;
      }
      if (own.length === 0) return 0;
      own[own.length - 1] += LAST;
      const key = own.join(',');
      let node = nodes.get(key);
      if (node === undefined) {
        node = edges.length;
        if (node + own.length > MAX_EDGES) throw new Error('Too many words for the DAWG format');
        edges.push(...own);
        nodes.set(key, node);
      }
      return node;
    };

    edges[0] = build(0, sorted.length, 0);
    return new Dictionary(Uint32Array.from(edges));
  }

  /** Reads a dictionary written by toBytes(). */
  static fromBytes(bytes: Buffer): Dictionary {
    if (bytes.length < 4 || bytes.length % 4 !== 0) throw new Error('Not a DAWG dictionary');
    const edges = new Uint32Array(bytes.length / 4);
    for (let index = 0; index < edges.length; index += 1) {
      edges[index] = bytes.readUInt32LE(index * 4);
    }
    return new Dictionary(edges);
  }

  /** The edges as little-endian Uint32s. */
  toBytes(): Buffer {
    const bytes = Buffer.alloc(this.edges.length * 4);
    for (const [index, edge] of this.edges.entries()) bytes.writeUInt32LE(edge, index * 4);
    return bytes;
  }

  /** The node every word starts from. */
  get root(): number {
    return this.edges[0];
  }

  /**
   * Follows `letters` (lowercase) from `node` and returns the edge for the last one, or -1 when
   * no word continues that way. Pass the root to start a word.
   */
  follow(node: number, letters: string): number {
    let edge = -1;
    let from = node;
    for (let index = 0; index < letters.length; index += 1) {
      if (index > 0) from = this.childOf(edge);
      edge = this.find(from, letters.codePointAt(index)! - A);
      if (edge < 0) return -1;
    }
    return edge;
  }

  /** True when the letters followed to this edge spell a word. */
  endsWord(edge: number): boolean {
    return (this.edges[edge] & WORD_END) !== 0;
  }

  /** The node after this edge, or 0 when no longer word continues through it. */
  childOf(edge: number): number {
    return this.edges[edge] >>> CHILD_SHIFT;
  }

  has(word: string): boolean {
    const edge = this.follow(this.root, word);
    return edge >= 0 && this.endsWord(edge);
  }

  /** The node's edge for `letter` (0-25), or -1. */
  private find(node: number, letter: number): number {
    if (node === 0) return -1;
    for (let edge = node; ; edge += 1) {
      const value = this.edges[edge];
      const found = value & LETTER;
      if (found === letter) return edge;
      if (found > letter || value & LAST) return -1;
    }
  }
}

/**
 * The ~275,000-word Letterpress list plus EXTRA_WORDS, read from DICTIONARY_FILE. It's about 750 KB
 * and loads in a few milliseconds.
 */
export function loadWobbleDictionary(): Dictionary {
  const started = Date.now();
  const bytes = readFileSync(DICTIONARY_FILE);
  const dictionary = Dictionary.fromBytes(bytes);
  log.info({ bytes: bytes.length, ms: Date.now() - started }, 'loaded the Wobble dictionary');
  return dictionary;
}

export interface DictionaryLease {
  readonly dictionary: Dictionary;
  /** Call once the game stops. Calling it again does nothing. */
  readonly release: () => void;
}

let shared: Dictionary | undefined;
let leases = 0;

/**
 * The Wobble dictionary for one game. Games share one copy: it loads when the first Wobble game
 * starts and is dropped when the last one releases it, so the server only holds it while Wobble
 * is being played.
 */
export function leaseWobbleDictionary(): DictionaryLease {
  shared ??= loadWobbleDictionary();
  leases += 1;
  let released = false;
  return {
    dictionary: shared,
    release: () => {
      if (released) return;
      released = true;
      leases -= 1;
      if (leases === 0) {
        shared = undefined;
        log.info('dropped the Wobble dictionary');
      }
    },
  };
}
