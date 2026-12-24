import type { Tier } from './messages';
import type { Dictionary } from '../wobble/dictionary';
import { randomInt } from '../random';

/**
 * How many words a prompt of each tier fits: easy prompts fit at least `min[0]` words, medium ones
 * at least `min[1]`, hard ones at least `min[2]`, and each fits fewer than the tier before needs.
 * Counted on the Wobble word list, which has every inflection ("cats", "catting"), so the counts
 * run high: a medium prompt such as SCO fits about 1,500 words, a hard one such as THY about 500.
 */
export const TIER_MIN_WORDS: readonly [number, number, number] = [1500, 500, 150];

/** A prompt isn't used again until this many others have come up. */
const RECENT = 40;

const A = 97;
const index2 = (word: string, at: number) =>
  (word.charCodeAt(at) - A) * 26 + word.charCodeAt(at + 1) - A;
const index3 = (word: string, at: number) => index2(word, at) * 26 + word.charCodeAt(at + 2) - A;
const letters = (index: number, length: number) => {
  let out = '';
  for (let at = 0; at < length; at += 1) {
    out = String.fromCodePoint(A + (index % 26)) + out;
    index = Math.floor(index / 26);
  }
  return out;
};

/**
 * The prompts for Fuse, from a dictionary: every two- and three-letter chunk, sorted into tiers by
 * how many words contain it, and the words themselves, to find examples when the bomb goes off.
 *
 * Building one walks the whole dictionary (275,000 words), which takes a few hundred milliseconds,
 * so each dictionary's bank is built once and shared (PromptBank.for).
 */
export class PromptBank {
  private static readonly banks = new WeakMap<Dictionary, PromptBank>();

  /** The bank for a dictionary, built the first time it's asked for. */
  static for(dictionary: Dictionary): PromptBank {
    let bank = PromptBank.banks.get(dictionary);
    if (!bank) {
      bank = new PromptBank(dictionary);
      PromptBank.banks.set(dictionary, bank);
    }
    return bank;
  }

  /** Every word, each followed by a newline, for finding examples with indexOf. */
  private readonly text: string;
  private readonly counts2 = new Int32Array(26 * 26);
  private readonly counts3 = new Int32Array(26 * 26 * 26);
  readonly tiers: readonly [string[], string[], string[]] = [[], [], []];

  constructor(dictionary: Dictionary) {
    const words: string[] = [];
    // The last word each chunk was counted for, so a word with a chunk twice counts once.
    const seen2 = new Int32Array(26 * 26).fill(-1);
    const seen3 = new Int32Array(26 * 26 * 26).fill(-1);
    dictionary.forEachWord(word => {
      const n = words.length;
      words.push(word);
      for (let at = 0; at + 2 <= word.length; at += 1) {
        const i2 = index2(word, at);
        if (seen2[i2] !== n) {
          seen2[i2] = n;
          this.counts2[i2] += 1;
        }
        if (at + 3 <= word.length) {
          const i3 = index3(word, at);
          if (seen3[i3] !== n) {
            seen3[i3] = n;
            this.counts3[i3] += 1;
          }
        }
      }
    });
    this.text = words.join('\n') + '\n';
    const sort = (count: number, chunk: string) => {
      const tier = TIER_MIN_WORDS.findIndex(min => count >= min);
      if (tier >= 0) this.tiers[tier].push(chunk);
    };
    for (const [index, count] of this.counts2.entries()) sort(count, letters(index, 2));
    for (const [index, count] of this.counts3.entries()) sort(count, letters(index, 3));
  }

  /** How many words contain `chunk` (two or three lowercase letters). */
  count(chunk: string): number {
    if (!/^[a-z]{2,3}$/.test(chunk)) return 0;
    return chunk.length === 2 ? this.counts2[index2(chunk, 0)] : this.counts3[index3(chunk, 0)];
  }

  /**
   * A prompt from the tier, avoiding the `recent` ones (most recent last), which it then records.
   */
  pick(tier: Tier, recent: string[], random: (max: number) => number = randomInt): string {
    const pool = this.tiers[tier];
    const avoid = new Set(recent.slice(-RECENT));
    let prompt = pool[random(pool.length)];
    for (let tries = 0; tries < 20 && avoid.has(prompt); tries += 1) {
      prompt = pool[random(pool.length)];
    }
    recent.push(prompt);
    if (recent.length > RECENT) recent.splice(0, recent.length - RECENT);
    return prompt;
  }

  /**
   * Up to `count` words that contain `prompt` and are longer than it, none of them `used`,
   * picked at random from the ones of 4 to 9 letters (or any length, if there are none of those).
   */
  examples(
    prompt: string,
    used: ReadonlySet<string>,
    count = 3,
    random: (max: number) => number = randomInt
  ): string[] {
    if (!/^[a-z]+$/.test(prompt)) return [];
    const nice: string[] = [];
    const any: string[] = [];
    let seen = 0;
    let lastWordStart = -1;
    for (let at = this.text.indexOf(prompt); at >= 0; at = this.text.indexOf(prompt, at + 1)) {
      const start = this.text.lastIndexOf('\n', at) + 1;
      if (start === lastWordStart) continue;
      lastWordStart = start;
      const word = this.text.slice(start, this.text.indexOf('\n', at));
      if (word.length <= prompt.length || used.has(word)) continue;
      if (any.length < 50) any.push(word);
      if (word.length < 4 || word.length > 9) continue;
      // Reservoir sampling: every nice word has the same chance of being kept.
      seen += 1;
      if (nice.length < 200) nice.push(word);
      else {
        const slot = random(seen);
        if (slot < 200) nice[slot] = word;
      }
    }
    const pool = nice.length > 0 ? nice : any;
    const picked: string[] = [];
    while (picked.length < count && pool.length > 0) {
      picked.push(pool.splice(random(pool.length), 1)[0]);
    }
    return picked.sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  }
}
